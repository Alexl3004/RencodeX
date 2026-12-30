//! État de la machine pendant un lot (carte « Machine » de « Lot en cours ») : températures, charges, mémoires.
//!
//! Sources, toutes lisibles SANS droits administrateur et sans lancer de programme :
//!   - carte graphique NVIDIA : NVML (`nvml.dll`, installée avec le pilote) ;
//!   - température du processeur : pilote graphique AMD (`atiadlxx.dll`), qui expose le capteur du processeur sur les
//!     puces à graphique intégré. Windows seul ne donne pas cette valeur ; sur Intel il faudrait un pilote système ;
//!   - charge du processeur et mémoire : Windows.
//!
//! Chaque valeur est indépendante : une source absente ou en erreur donne `None` (« indisponible » à l'écran) sans
//! toucher aux autres. Les bibliothèques ne sont cherchées que dans System32 (jamais dans le dossier de l'app).
//! La session des pilotes est ouverte à la première lecture et fermée après `IDLE_RELEASE` sans lecture.

use std::ffi::{c_char, c_int, c_uint, c_void};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard, OnceLock};
use std::time::{Duration, Instant};

use serde::Serialize;
use windows::core::{PCSTR, PCWSTR};
use windows::Win32::Foundation::{FILETIME, HMODULE};
use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryExW, LOAD_LIBRARY_SEARCH_SYSTEM32};
use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
use windows::Win32::System::Threading::GetSystemTimes;

/// Sans lecture pendant ce délai (vue fermée, lot fini), la session des pilotes est rendue.
pub const IDLE_RELEASE: Duration = Duration::from_secs(10);
/// Écart entre les deux premiers relevés de charge du processeur (une charge se calcule entre deux instants).
const FIRST_CPU_GAP: Duration = Duration::from_millis(200);
/// Âge maximal d'un relevé repris par `read`.
const SHARED_AGE: Duration = Duration::from_secs(1);

/// Un relevé. `None` = valeur illisible sur cette machine.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct MachineSample {
    pub cpu_temp_c: Option<u32>,
    pub cpu_load_pct: Option<u32>,
    pub gpu_temp_c: Option<u32>,
    pub gpu_load_pct: Option<u32>,
    /// Encodeur matériel (NVENC).
    pub encoder_load_pct: Option<u32>,
    pub ram_used_mb: Option<u64>,
    pub ram_total_mb: Option<u64>,
    pub vram_used_mb: Option<u64>,
    pub vram_total_mb: Option<u64>,
}

// ─── Calculs purs ────────────────────────────────────────────────────────────

/// Température plausible, sinon `None` : un capteur absent répond souvent 0.
pub fn plausible_temp(value: i64) -> Option<u32> {
    (1..=125).contains(&value).then_some(value as u32)
}

/// Compteurs de temps du processeur (unités de 100 ns, cumulés). `kernel` comprend `idle`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CpuTimes {
    pub idle: u64,
    pub kernel: u64,
    pub user: u64,
}

/// Charge en % entre deux relevés ; `None` si le temps n'a pas avancé.
pub fn cpu_load(before: CpuTimes, after: CpuTimes) -> Option<u32> {
    let total = (after.kernel.checked_sub(before.kernel)?).checked_add(after.user.checked_sub(before.user)?)?;
    let idle = after.idle.checked_sub(before.idle)?;
    if total == 0 {
        return None;
    }
    let busy = total.saturating_sub(idle);
    Some(((busy as f64 / total as f64) * 100.0).round() as u32)
}

const fn to_mb(bytes: u64) -> u64 {
    bytes / (1024 * 1024)
}

// ─── Windows ─────────────────────────────────────────────────────────────────

fn read_cpu_times() -> Option<CpuTimes> {
    let (mut idle, mut kernel, mut user) = (FILETIME::default(), FILETIME::default(), FILETIME::default());
    // SAFETY : trois pointeurs valides vers des structures locales.
    unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)) }.ok()?;
    let v = |t: FILETIME| (u64::from(t.dwHighDateTime) << 32) | u64::from(t.dwLowDateTime);
    Some(CpuTimes { idle: v(idle), kernel: v(kernel), user: v(user) })
}

/// (utilisée, totale) en Mo.
pub(crate) fn read_ram() -> Option<(u64, u64)> {
    let mut m = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
    // SAFETY : `dwLength` est renseigné, comme l'API le demande.
    unsafe { GlobalMemoryStatusEx(&mut m) }.ok()?;
    Some((to_mb(m.ullTotalPhys.saturating_sub(m.ullAvailPhys)), to_mb(m.ullTotalPhys)))
}

/// Charge une bibliothèque de pilote depuis System32 uniquement. Jamais déchargée : les pilotes gardent des threads.
fn load_system_library(name: &str) -> Option<HMODULE> {
    let wide: Vec<u16> = name.encode_utf16().chain(std::iter::once(0)).collect();
    // SAFETY : `wide` est terminé par un zéro et vit pendant l'appel.
    unsafe { LoadLibraryExW(PCWSTR(wide.as_ptr()), None, LOAD_LIBRARY_SEARCH_SYSTEM32) }.ok()
}

/// Adresse d'une fonction exportée, convertie vers son type. `None` si le pilote ne l'a pas.
macro_rules! export {
    ($lib:expr, $name:literal, $ty:ty) => {{
        // SAFETY : nom terminé par un zéro ; le type est celui de l'en-tête public du pilote.
        let addr = unsafe { GetProcAddress($lib, PCSTR(concat!($name, "\0").as_ptr())) }?;
        unsafe { std::mem::transmute::<unsafe extern "system" fn() -> isize, $ty>(addr) }
    }};
}

// ─── NVIDIA (NVML) ───────────────────────────────────────────────────────────

type NvmlDevice = *mut c_void;

#[repr(C)]
#[derive(Default)]
struct NvmlUtilization {
    gpu: c_uint,
    memory: c_uint,
}

#[repr(C)]
#[derive(Default)]
struct NvmlMemory {
    total: u64,
    free: u64,
    used: u64,
}

struct NvmlApi {
    init: unsafe extern "system" fn() -> c_int,
    shutdown: unsafe extern "system" fn() -> c_int,
    device: unsafe extern "system" fn(c_uint, *mut NvmlDevice) -> c_int,
    temperature: unsafe extern "system" fn(NvmlDevice, c_int, *mut c_uint) -> c_int,
    utilization: unsafe extern "system" fn(NvmlDevice, *mut NvmlUtilization) -> c_int,
    encoder: unsafe extern "system" fn(NvmlDevice, *mut c_uint, *mut c_uint) -> c_int,
    memory: unsafe extern "system" fn(NvmlDevice, *mut NvmlMemory) -> c_int,
}

fn nvml_api() -> Option<&'static NvmlApi> {
    static API: OnceLock<Option<NvmlApi>> = OnceLock::new();
    API.get_or_init(|| {
        let lib = load_system_library("nvml.dll")?;
        Some(NvmlApi {
            init: export!(lib, "nvmlInit_v2", unsafe extern "system" fn() -> c_int),
            shutdown: export!(lib, "nvmlShutdown", unsafe extern "system" fn() -> c_int),
            device: export!(lib, "nvmlDeviceGetHandleByIndex_v2", unsafe extern "system" fn(c_uint, *mut NvmlDevice) -> c_int),
            temperature: export!(lib, "nvmlDeviceGetTemperature", unsafe extern "system" fn(NvmlDevice, c_int, *mut c_uint) -> c_int),
            utilization: export!(lib, "nvmlDeviceGetUtilizationRates", unsafe extern "system" fn(NvmlDevice, *mut NvmlUtilization) -> c_int),
            encoder: export!(lib, "nvmlDeviceGetEncoderUtilization", unsafe extern "system" fn(NvmlDevice, *mut c_uint, *mut c_uint) -> c_int),
            memory: export!(lib, "nvmlDeviceGetMemoryInfo", unsafe extern "system" fn(NvmlDevice, *mut NvmlMemory) -> c_int),
        })
    })
    .as_ref()
}

/// Session NVML sur la première carte (celle que NVENC utilise par défaut).
struct Nvidia {
    api: &'static NvmlApi,
    device: NvmlDevice,
}

impl Nvidia {
    fn open() -> Option<Self> {
        let api = nvml_api()?;
        // SAFETY : signatures de l'en-tête `nvml.h` ; chaque `init` réussi a son `shutdown`.
        unsafe {
            if (api.init)() != 0 {
                return None;
            }
            let mut device = std::ptr::null_mut();
            if (api.device)(0, &mut device) != 0 {
                (api.shutdown)();
                return None;
            }
            Some(Self { api, device })
        }
    }

    /// Remplit les valeurs de la carte ; `false` si plus rien ne répond (pilote mis à jour ou redémarré).
    fn read(&self, out: &mut MachineSample) -> bool {
        const TEMPERATURE_GPU: c_int = 0;
        // SAFETY : `device` vient de cette session, encore ouverte ; les pointeurs visent des variables locales.
        unsafe {
            let mut temp = 0;
            if (self.api.temperature)(self.device, TEMPERATURE_GPU, &mut temp) == 0 {
                out.gpu_temp_c = plausible_temp(i64::from(temp));
            }
            let mut load = NvmlUtilization::default();
            if (self.api.utilization)(self.device, &mut load) == 0 {
                out.gpu_load_pct = Some(load.gpu.min(100));
            }
            let (mut enc, mut period) = (0, 0);
            if (self.api.encoder)(self.device, &mut enc, &mut period) == 0 {
                out.encoder_load_pct = Some(enc.min(100));
            }
            let mut mem = NvmlMemory::default();
            if (self.api.memory)(self.device, &mut mem) == 0 && mem.total > 0 {
                out.vram_used_mb = Some(to_mb(mem.used));
                out.vram_total_mb = Some(to_mb(mem.total));
            }
        }
        out.gpu_temp_c.is_some() || out.gpu_load_pct.is_some() || out.vram_total_mb.is_some()
    }
}

impl Drop for Nvidia {
    fn drop(&mut self) {
        // SAFETY : session ouverte dans `open`.
        unsafe { (self.api.shutdown)() };
    }
}

/// Ce que le pilote NVIDIA dit de ses cartes (Paramètres › Matériel).
#[derive(Debug, Clone)]
pub struct NvidiaInfo {
    /// Version commerciale du pilote (« 616.92 »).
    pub driver: Option<String>,
    /// Nom et mémoire vidéo (Mo) de chaque carte.
    pub cards: Vec<(String, Option<u64>)>,
    /// Nom de la carte mesurée par `MachineSample` : la première du pilote (indice 0).
    pub measured: Option<String>,
}

/// `None` sans pilote NVIDIA. Session à part : NVML compte ses ouvertures, le relevé en cours n'est pas touché.
pub fn nvidia_info() -> Option<NvidiaInfo> {
    let session = Nvidia::open()?;
    let lib = load_system_library("nvml.dll")?;
    let driver_fn = export!(lib, "nvmlSystemGetDriverVersion", unsafe extern "system" fn(*mut c_char, c_uint) -> c_int);
    let count_fn = export!(lib, "nvmlDeviceGetCount_v2", unsafe extern "system" fn(*mut c_uint) -> c_int);
    let name_fn = export!(lib, "nvmlDeviceGetName", unsafe extern "system" fn(NvmlDevice, *mut c_char, c_uint) -> c_int);
    // Texte rendu par NVML, terminé par un zéro dans un tampon assez grand (96 octets au plus d'après `nvml.h`).
    let text = |fill: &dyn Fn(*mut c_char, c_uint) -> c_int| {
        let mut buf = [0u8; 128];
        let ok = fill(buf.as_mut_ptr().cast(), buf.len() as c_uint) == 0;
        let s = std::ffi::CStr::from_bytes_until_nul(&buf).ok()?.to_string_lossy().trim().to_string();
        (ok && !s.is_empty()).then_some(s)
    };
    // SAFETY : signatures de `nvml.h` ; `session` reste ouverte jusqu'à la fin de la fonction.
    unsafe {
        let mut count = 0;
        if count_fn(&mut count) != 0 {
            count = 0;
        }
        let mut cards = Vec::new();
        let mut measured = None;
        for i in 0..count {
            let mut device = std::ptr::null_mut();
            if (session.api.device)(i, &mut device) != 0 {
                continue;
            }
            let Some(name) = text(&|p, n| name_fn(device, p, n)) else { continue };
            if i == 0 {
                measured = Some(name.clone());
            }
            let mut mem = NvmlMemory::default();
            let vram = ((session.api.memory)(device, &mut mem) == 0 && mem.total > 0).then_some(to_mb(mem.total));
            cards.push((name, vram));
        }
        Some(NvidiaInfo { driver: text(&|p, n| driver_fn(p, n)), cards, measured })
    }
}

// ─── AMD (ADL) : température du processeur ───────────────────────────────────

type AdlContext = *mut c_void;
type AdlMalloc = unsafe extern "system" fn(c_int) -> *mut c_void;

/// `AdapterInfo` de `adl_structures.h` (Windows).
#[repr(C)]
#[derive(Clone, Copy)]
struct AdlAdapterInfo {
    size: c_int,
    adapter_index: c_int,
    udid: [c_char; 256],
    bus: c_int,
    device: c_int,
    function: c_int,
    vendor: c_int,
    adapter_name: [c_char; 256],
    display_name: [c_char; 256],
    present: c_int,
    exist: c_int,
    driver_path: [c_char; 256],
    driver_path_ext: [c_char; 256],
    pnp: [c_char; 256],
    os_display_index: c_int,
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct AdlSensor {
    supported: c_int,
    value: c_int,
}

/// `ADLPMLogDataOutput`.
#[repr(C)]
struct AdlSensors {
    size: c_int,
    sensors: [AdlSensor; 256],
}

/// `ADL_PMLOG_TEMPERATURE_CPU`.
const SENSOR_TEMPERATURE_CPU: usize = 32;

struct AdlApi {
    create: unsafe extern "system" fn(AdlMalloc, c_int, *mut AdlContext) -> c_int,
    destroy: unsafe extern "system" fn(AdlContext) -> c_int,
    count: unsafe extern "system" fn(AdlContext, *mut c_int) -> c_int,
    adapters: unsafe extern "system" fn(AdlContext, *mut AdlAdapterInfo, c_int) -> c_int,
    sensors: unsafe extern "system" fn(AdlContext, c_int, *mut AdlSensors) -> c_int,
}

fn adl_api() -> Option<&'static AdlApi> {
    static API: OnceLock<Option<AdlApi>> = OnceLock::new();
    API.get_or_init(|| {
        let lib = load_system_library("atiadlxx.dll")?;
        Some(AdlApi {
            create: export!(lib, "ADL2_Main_Control_Create", unsafe extern "system" fn(AdlMalloc, c_int, *mut AdlContext) -> c_int),
            destroy: export!(lib, "ADL2_Main_Control_Destroy", unsafe extern "system" fn(AdlContext) -> c_int),
            count: export!(lib, "ADL2_Adapter_NumberOfAdapters_Get", unsafe extern "system" fn(AdlContext, *mut c_int) -> c_int),
            adapters: export!(lib, "ADL2_Adapter_AdapterInfo_Get", unsafe extern "system" fn(AdlContext, *mut AdlAdapterInfo, c_int) -> c_int),
            sensors: export!(lib, "ADL2_New_QueryPMLogData_Get", unsafe extern "system" fn(AdlContext, c_int, *mut AdlSensors) -> c_int),
        })
    })
    .as_ref()
}

/// Allocateur demandé par ADL pour les tableaux qu'il rend à l'appelant (aucun avec les fonctions utilisées ici).
unsafe extern "system" fn adl_malloc(size: c_int) -> *mut c_void {
    extern "C" {
        fn malloc(size: usize) -> *mut c_void;
    }
    malloc(usize::try_from(size).unwrap_or(0))
}

struct Amd {
    api: &'static AdlApi,
    context: AdlContext,
    adapters: Vec<c_int>,
}

impl Amd {
    fn open() -> Option<Self> {
        let api = adl_api()?;
        let mut context = std::ptr::null_mut();
        // SAFETY : signatures et structures de l'en-tête public ADL ; le contexte est détruit dans `drop`.
        unsafe {
            if (api.create)(adl_malloc, 1, &mut context) != 0 {
                return None;
            }
            let mut amd = Self { api, context, adapters: Vec::new() };
            let mut n = 0;
            if (api.count)(context, &mut n) != 0 || n <= 0 {
                return None;
            }
            let mut infos: Vec<AdlAdapterInfo> = vec![std::mem::zeroed(); n as usize];
            let bytes = c_int::try_from(std::mem::size_of_val(infos.as_slice())).ok()?;
            if (api.adapters)(context, infos.as_mut_ptr(), bytes) != 0 {
                return None;
            }
            // Une entrée par sortie vidéo : on ne garde qu'un index par carte.
            let mut seen = Vec::new();
            for i in &infos {
                if !seen.contains(&i.bus) {
                    seen.push(i.bus);
                    amd.adapters.push(i.adapter_index);
                }
            }
            Some(amd)
        }
    }

    /// Première carte dont le pilote connaît le capteur du processeur.
    fn cpu_temp(&self) -> Option<u32> {
        self.adapters.iter().find_map(|&index| {
            let mut out = AdlSensors { size: 0, sensors: [AdlSensor::default(); 256] };
            // SAFETY : contexte ouvert, structure de sortie de la taille attendue.
            if unsafe { (self.api.sensors)(self.context, index, &mut out) } != 0 {
                return None;
            }
            let s = out.sensors[SENSOR_TEMPERATURE_CPU];
            if s.supported == 0 { None } else { plausible_temp(i64::from(s.value)) }
        })
    }
}

impl Drop for Amd {
    fn drop(&mut self) {
        // SAFETY : contexte créé dans `open`.
        unsafe { (self.api.destroy)(self.context) };
    }
}

// ─── Session ─────────────────────────────────────────────────────────────────

struct Session {
    nvidia: Option<Nvidia>,
    amd: Option<Amd>,
    cpu: Option<CpuTimes>,
    /// Dernier relevé, partagé entre les demandeurs (`read`).
    last: Option<(Instant, MachineSample)>,
}

// SAFETY : les pointeurs (contexte ADL, carte NVML) ne sont liés à aucun thread, et la session n'est lue que sous `SESSION`.
unsafe impl Send for Session {}

static SESSION: Mutex<Option<Session>> = Mutex::new(None);
static READS: AtomicU64 = AtomicU64::new(0);

fn session() -> MutexGuard<'static, Option<Session>> {
    SESSION.lock().unwrap_or_else(|e| e.into_inner())
}

/// Lit toutes les valeurs. Bloquant (quelques ms ; ~200 ms la première fois) : à appeler hors du thread async.
///
/// Un relevé de moins de `SHARED_AGE` est repris tel quel : « Lot en cours » et le récap du lot lisent en même temps, et
/// la charge du processeur porterait sinon sur les quelques ms entre leurs deux lectures.
pub fn read() -> MachineSample {
    READS.fetch_add(1, Ordering::SeqCst);
    let mut guard = session();
    if let Some((at, sample)) = guard.as_ref().and_then(|s| s.last.as_ref()) {
        if at.elapsed() < SHARED_AGE {
            return sample.clone();
        }
    }
    let s = guard.get_or_insert_with(|| {
        let cpu = read_cpu_times();
        let session = Session { nvidia: Nvidia::open(), amd: Amd::open(), cpu, last: None };
        std::thread::sleep(FIRST_CPU_GAP);
        session
    });

    let mut out = MachineSample::default();
    let now = read_cpu_times();
    out.cpu_load_pct = s.cpu.zip(now).and_then(|(before, after)| cpu_load(before, after));
    s.cpu = now;
    if let Some((used, total)) = read_ram() {
        out.ram_used_mb = Some(used);
        out.ram_total_mb = Some(total);
    }
    out.cpu_temp_c = s.amd.as_ref().and_then(Amd::cpu_temp);
    if s.nvidia.is_none() {
        s.nvidia = Nvidia::open();
    }
    if s.nvidia.as_ref().is_some_and(|n| !n.read(&mut out)) {
        s.nvidia = None; // rouverte à la lecture suivante
    }
    s.last = Some((Instant::now(), out.clone()));
    out
}

/// Numéro de la dernière lecture, à rendre à `release_if_idle`.
pub fn last_read() -> u64 {
    READS.load(Ordering::SeqCst)
}

/// Ferme la session des pilotes si rien n'a été lu depuis la lecture `seen`.
pub fn release_if_idle(seen: u64) {
    let mut guard = session();
    if last_read() == seen {
        *guard = None;
    }
}
