//! Matériel et système de la machine (Paramètres › Matériel) : ce qui ne change pas pendant que l'app tourne, plus
//! l'espace des disques. Les températures et les charges sont dans `machine_sensors`.
//!
//! Tout se lit SANS droits administrateur et sans lancer de programme : Windows (registre, API système, DXGI) et, pour
//! la carte NVIDIA, son pilote (NVML). Chaque valeur est indépendante : illisible = `None` (« indisponible » à l'écran).

use std::os::windows::ffi::OsStringExt;

use serde::Serialize;
use windows::core::{HSTRING, PCWSTR};
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, IDXGIAdapter1, IDXGIDevice, IDXGIFactory1, DXGI_ADAPTER_FLAG_SOFTWARE,
};
use windows::Win32::Storage::FileSystem::{GetDriveTypeW, GetLogicalDrives, GetVolumeInformationW};
use windows::Win32::System::Registry::{
    RegGetValueW, HKEY_LOCAL_MACHINE, REG_VALUE_TYPE, RRF_RT_REG_DWORD, RRF_RT_REG_SZ,
};
use windows::Win32::System::SystemInformation::{
    GetLogicalProcessorInformationEx, GetPhysicallyInstalledSystemMemory, RelationProcessorCore,
    SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX,
};

use super::machine_sensors::{nvidia_info, read_ram, NvidiaInfo};

const VENDOR_NVIDIA: u32 = 0x10DE;
const DRIVE_REMOVABLE: u32 = 2;
const DRIVE_FIXED: u32 = 3;
/// Premier build de Windows 11 : le registre y annonce toujours « Windows 10 ».
const WINDOWS_11_BUILD: u32 = 22000;

#[derive(Serialize, Debug, Clone, Default)]
pub struct HardwareInfo {
    pub cpu_name: Option<String>,
    pub cpu_cores: Option<u32>,
    pub cpu_threads: Option<u32>,
    /// Vide = aucune carte lisible.
    pub gpus: Vec<GpuInfo>,
    /// Nom de la carte dont `machine_sensors` donne la température et la charge ; `None` sans carte NVIDIA lisible.
    pub measured_gpu: Option<String>,
    /// Mémoire installée (barrettes) et mémoire que Windows peut utiliser (le reste est réservé au matériel).
    pub ram_installed_mb: Option<u64>,
    pub ram_usable_mb: Option<u64>,
    /// Disques locaux (fixes et amovibles) ; les lecteurs réseau, qui peuvent bloquer la lecture, sont exclus.
    pub volumes: Vec<VolumeInfo>,
    pub os_name: Option<String>,
    /// « 25H2 ».
    pub os_version: Option<String>,
    /// « 26200.1234 ».
    pub os_build: Option<String>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct GpuInfo {
    pub name: String,
    pub nvidia: bool,
    /// Mémoire vidéo dédiée.
    pub vram_mb: Option<u64>,
    pub driver: Option<String>,
}

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct VolumeInfo {
    /// « C: ».
    pub name: String,
    pub label: Option<String>,
    pub free_bytes: Option<u64>,
    pub total_bytes: Option<u64>,
}

/// Relevé complet. Ne renvoie jamais d'erreur ; appel bloquant (quelques dizaines de millisecondes).
pub fn read() -> HardwareInfo {
    let (cores, threads) = cpu_topology().unzip();
    let build = reg_string(OS_KEY, "CurrentBuildNumber");
    let nvidia = nvidia_info();
    HardwareInfo {
        cpu_name: reg_string(r"HARDWARE\DESCRIPTION\System\CentralProcessor\0", "ProcessorNameString")
            .and_then(|s| clean_cpu_name(&s)),
        cpu_cores: cores,
        cpu_threads: threads,
        measured_gpu: nvidia.as_ref().and_then(|n| n.measured.as_deref()).map(clean_gpu_name),
        gpus: read_gpus(nvidia),
        ram_installed_mb: installed_ram_mb(),
        ram_usable_mb: read_ram().map(|(_, total)| total),
        volumes: read_volumes(),
        os_name: reg_string(OS_KEY, "ProductName")
            .map(|p| os_name(&p, build.as_deref().and_then(|b| b.parse().ok()).unwrap_or(0))),
        os_version: reg_string(OS_KEY, "DisplayVersion"),
        os_build: build.map(|b| match reg_dword(OS_KEY, "UBR") {
            Some(ubr) => format!("{b}.{ubr}"),
            None => b,
        }),
    }
}

// ─── Mise en forme (pur) ─────────────────────────────────────────────────────

fn squeeze(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// « Intel(R) Core(TM) i7-9700K CPU @ 3.60GHz » → « Intel Core i7-9700K » ;
/// « AMD Ryzen 5 4600H with Radeon Graphics » → « AMD Ryzen 5 4600H ». Vide → `None`.
pub fn clean_cpu_name(raw: &str) -> Option<String> {
    let s = squeeze(&raw.replace("(R)", "").replace("(TM)", "").replace("(tm)", ""));
    let s = s.split(" @ ").next().unwrap_or(&s);
    let s = s.split(" with Radeon").next().unwrap_or(s);
    let s = s.strip_suffix(" CPU").unwrap_or(s);
    // « AMD Ryzen 7 5800X 8-Core Processor » : le nombre de cœurs est affiché à part.
    let s = match s.strip_suffix(" Processor").and_then(|x| x.rsplit_once(' ')) {
        Some((head, last)) if last.ends_with("-Core") => head,
        _ => s,
    };
    (!s.is_empty()).then(|| s.to_string())
}

pub fn clean_gpu_name(raw: &str) -> String {
    squeeze(&raw.replace("(R)", "").replace("(TM)", "").replace("(tm)", ""))
}

/// Nom du registre (toujours en anglais, et « Windows 10 » même sous Windows 11) → nom affiché par Windows en français.
pub fn os_name(product: &str, build: u32) -> String {
    let mut s = squeeze(product);
    if build >= WINDOWS_11_BUILD {
        s = s.replacen("Windows 10", "Windows 11", 1);
    }
    for (en, fr) in [(" Home", " Famille"), (" Pro", " Professionnel"), (" Enterprise", " Entreprise"), (" Education", " Éducation")] {
        // En fin de nom seulement : « Pro for Workstations », « Pro Education »… restent tels quels.
        if let Some(head) = s.strip_suffix(en) {
            return format!("{head}{fr}");
        }
    }
    s
}

/// Version d'un pilote d'affichage (« 32.0.16.1692 »), quatre nombres de 16 bits.
pub fn driver_version(v: i64) -> Option<String> {
    let v = v as u64;
    (v != 0).then(|| format!("{}.{}.{}.{}", v >> 48, (v >> 32) & 0xFFFF, (v >> 16) & 0xFFFF, v & 0xFFFF))
}

/// Les valeurs du pilote NVIDIA (version commerciale, mémoire exacte) remplacent celles de Windows pour ses cartes ;
/// une carte que Windows n'a pas listée est ajoutée. Les cartes NVIDIA passent en tête : ce sont elles qui encodent.
pub fn merge_nvidia(mut gpus: Vec<GpuInfo>, nv: Option<NvidiaInfo>) -> Vec<GpuInfo> {
    if let Some(nv) = nv {
        let mut left = nv.cards;
        for g in gpus.iter_mut().filter(|g| g.nvidia) {
            if nv.driver.is_some() {
                g.driver.clone_from(&nv.driver);
            }
            let same = |c: &(String, Option<u64>)| g.name.eq_ignore_ascii_case(&c.0) || g.name.ends_with(&c.0);
            if let Some(i) = left.iter().position(same) {
                let (_, vram) = left.remove(i);
                g.vram_mb = vram.or(g.vram_mb);
            }
        }
        if !gpus.iter().any(|g| g.nvidia) {
            gpus.extend(left.into_iter().map(|(name, vram_mb)| GpuInfo { name, nvidia: true, vram_mb, driver: nv.driver.clone() }));
        }
    }
    gpus.sort_by_key(|g| !g.nvidia);
    gpus
}

// ─── Registre ────────────────────────────────────────────────────────────────

const OS_KEY: &str = r"SOFTWARE\Microsoft\Windows NT\CurrentVersion";

/// Texte sous HKLM ; absent, vide ou d'un autre type → `None`.
fn reg_string(key: &str, name: &str) -> Option<String> {
    let mut buf = [0u16; 256];
    let mut len = std::mem::size_of_val(&buf) as u32;
    let mut kind = REG_VALUE_TYPE::default();
    // SAFETY : `len` est la taille du tampon en octets ; l'API termine toujours le texte par un zéro.
    let err = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            &HSTRING::from(key),
            &HSTRING::from(name),
            RRF_RT_REG_SZ,
            Some(&mut kind),
            Some(buf.as_mut_ptr().cast()),
            Some(&mut len),
        )
    };
    err.is_ok().then(|| from_wide(&buf)).flatten()
}

fn reg_dword(key: &str, name: &str) -> Option<u32> {
    let mut data = 0u32;
    let mut len = std::mem::size_of::<u32>() as u32;
    // SAFETY : tampon de quatre octets, annoncé comme tel.
    let err = unsafe {
        RegGetValueW(
            HKEY_LOCAL_MACHINE,
            &HSTRING::from(key),
            &HSTRING::from(name),
            RRF_RT_REG_DWORD,
            None,
            Some((&raw mut data).cast()),
            Some(&mut len),
        )
    };
    err.is_ok().then_some(data)
}

/// Texte large terminé par un zéro ; vide → `None`.
fn from_wide(buf: &[u16]) -> Option<String> {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    let s = std::ffi::OsString::from_wide(&buf[..end]).to_string_lossy().trim().to_string();
    (!s.is_empty()).then_some(s)
}

// ─── Processeur et mémoire ───────────────────────────────────────────────────

/// (cœurs, threads), tous groupes de processeurs compris.
fn cpu_topology() -> Option<(u32, u32)> {
    let mut len = 0u32;
    // SAFETY : premier appel sans tampon, il ne fait que donner la taille nécessaire.
    let _ = unsafe { GetLogicalProcessorInformationEx(RelationProcessorCore, None, &mut len) };
    if len == 0 {
        return None;
    }
    // `u64` : alignement demandé par la structure.
    let mut buf = vec![0u64; (len as usize).div_ceil(8)];
    let base = buf.as_mut_ptr().cast::<u8>();
    // SAFETY : le tampon fait au moins `len` octets.
    unsafe { GetLogicalProcessorInformationEx(RelationProcessorCore, Some(base.cast()), &mut len) }.ok()?;

    let (mut cores, mut threads, mut at) = (0u32, 0u32, 0usize);
    while at < len as usize {
        // SAFETY : Windows a écrit des enregistrements contigus et alignés ; `Size` mène au suivant.
        unsafe {
            let rec = &*base.add(at).cast::<SYSTEM_LOGICAL_PROCESSOR_INFORMATION_EX>();
            if rec.Size == 0 {
                break;
            }
            // Un cœur tient dans un seul groupe : un seul masque.
            threads += rec.Anonymous.Processor.GroupMask[0].Mask.count_ones();
            cores += 1;
            at += rec.Size as usize;
        }
    }
    (cores > 0 && threads >= cores).then_some((cores, threads))
}

fn installed_ram_mb() -> Option<u64> {
    let mut kb = 0u64;
    // SAFETY : pointeur vers une variable locale.
    unsafe { GetPhysicallyInstalledSystemMemory(&mut kb) }.ok()?;
    (kb > 0).then_some(kb / 1024)
}

// ─── Cartes graphiques ───────────────────────────────────────────────────────

fn read_gpus(nvidia: Option<NvidiaInfo>) -> Vec<GpuInfo> {
    let mut found = Vec::new();
    // SAFETY : interfaces COM de DXGI, libérées par leur `Drop` ; l'index hors limites rend une erreur.
    unsafe {
        if let Ok(factory) = CreateDXGIFactory1::<IDXGIFactory1>() {
            let mut i = 0;
            while let Ok(adapter) = factory.EnumAdapters1(i) {
                found.extend(read_adapter(&adapter));
                i += 1;
            }
        }
    }
    merge_nvidia(found, nvidia)
}

unsafe fn read_adapter(adapter: &IDXGIAdapter1) -> Option<GpuInfo> {
    let desc = adapter.GetDesc1().ok()?;
    // « Microsoft Basic Render Driver » : rendu logiciel, pas une carte.
    if desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE.0 as u32 != 0 {
        return None;
    }
    let vram = desc.DedicatedVideoMemory as u64 / (1024 * 1024);
    Some(GpuInfo {
        name: clean_gpu_name(&from_wide(&desc.Description)?),
        nvidia: desc.VendorId == VENDOR_NVIDIA,
        vram_mb: (vram > 0).then_some(vram),
        driver: adapter.CheckInterfaceSupport(&<IDXGIDevice as windows::core::Interface>::IID).ok().and_then(driver_version),
    })
}

// ─── Disques ─────────────────────────────────────────────────────────────────

fn read_volumes() -> Vec<VolumeInfo> {
    // SAFETY : aucun paramètre.
    let mask = unsafe { GetLogicalDrives() };
    (0..26u8).filter(|i| mask & (1 << i) != 0).filter_map(|i| read_volume(char::from(b'A' + i))).collect()
}

fn read_volume(letter: char) -> Option<VolumeInfo> {
    let root = format!("{letter}:\\");
    let wide = HSTRING::from(&root);
    // SAFETY : chemin terminé par un zéro.
    let kind = unsafe { GetDriveTypeW(PCWSTR(wide.as_ptr())) };
    if kind != DRIVE_FIXED && kind != DRIVE_REMOVABLE {
        return None;
    }
    let total_bytes = fs4::total_space(&root).ok().filter(|t| *t > 0);
    // Lecteur de cartes vide : rien à montrer.
    if kind == DRIVE_REMOVABLE && total_bytes.is_none() {
        return None;
    }
    let mut label = [0u16; 64];
    // SAFETY : la taille du tampon est déduite de la tranche.
    let named = unsafe { GetVolumeInformationW(PCWSTR(wide.as_ptr()), Some(&mut label), None, None, None, None) }.is_ok();
    Some(VolumeInfo {
        name: format!("{letter}:"),
        label: named.then(|| from_wide(&label)).flatten(),
        free_bytes: total_bytes.and_then(|_| fs4::available_space(&root).ok()),
        total_bytes,
    })
}
