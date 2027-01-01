//! État global de l'encodeur
//!
//! ## Architecture de concurrence
//!
//! L'état est découpé en deux couches selon la fréquence d'accès :
//!
//! ### Couche atomique (lock-free)
//! Signaux de contrôle et métriques de progression — lus/écrits des dizaines
//! de fois par seconde depuis le thread d'encodage et le handler de commandes Tauri.
//!
//! | Atomique         | Type         | Auteur           | Lecteurs            |
//! |------------------|--------------|------------------|---------------------|
//! | `CANCEL`         | `AtomicBool` | commande Tauri   | boucle stdout       |
//! | `SKIP`           | `AtomicBool` | commande Tauri   | boucle stdout       |
//! | `PAUSE`          | `AtomicBool` | commande Tauri   | boucle stdout       |
//! | `ENCODING`       | `AtomicBool` | thread encodage  | commandes, UI       |
//! | `CHILD_PID`      | `AtomicU32`  | thread encodage  | pause / kill        |
//! | `PERCENT/SPEED/REMAINING` | `AtomicU64` | boucle stdout | UI poll    |
//! | `FILE_INDEX/TOTAL` | `AtomicUsize` | thread encodage | UI poll          |
//!
//! ### Couche Mutex — `META`
//! Métadonnées stables : mises à jour au maximum une fois par fichier encodé,
//! jamais depuis la boucle chaude. Le lock n'est donc jamais contesté avec le
//! chemin critique.

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicUsize, Ordering};
use std::time::Instant;
use once_cell::sync::Lazy;


// ─── Helpers Windows/Unix – inchangés ────────────────────────────────────────

#[cfg(target_os = "windows")]
fn suspend_process(pid: u32) -> bool {
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_SUSPEND_RESUME};
    use windows::Win32::Foundation::CloseHandle;
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_SUSPEND_RESUME, false, pid) else {
            return false;
        };
        type FnNtSuspend = unsafe extern "system" fn(windows::Win32::Foundation::HANDLE) -> i32;
        let ntdll = windows::Win32::System::LibraryLoader::GetModuleHandleA(
            windows::core::s!("ntdll.dll")
        ).unwrap_or_default();
        let addr = windows::Win32::System::LibraryLoader::GetProcAddress(
            ntdll, windows::core::s!("NtSuspendProcess")
        );
        let result = if let Some(f) = addr {
            let f: FnNtSuspend = std::mem::transmute(f);
            f(handle) >= 0
        } else {
            false
        };
        let _ = CloseHandle(handle);
        result
    }
}

#[cfg(target_os = "windows")]
fn resume_process(pid: u32) -> bool {
    use windows::Win32::System::Threading::{OpenProcess, PROCESS_SUSPEND_RESUME};
    use windows::Win32::Foundation::CloseHandle;
    unsafe {
        let Ok(handle) = OpenProcess(PROCESS_SUSPEND_RESUME, false, pid) else {
            return false;
        };
        type FnNtResume = unsafe extern "system" fn(windows::Win32::Foundation::HANDLE) -> i32;
        let ntdll = windows::Win32::System::LibraryLoader::GetModuleHandleA(
            windows::core::s!("ntdll.dll")
        ).unwrap_or_default();
        let addr = windows::Win32::System::LibraryLoader::GetProcAddress(
            ntdll, windows::core::s!("NtResumeProcess")
        );
        let result = if let Some(f) = addr {
            let f: FnNtResume = std::mem::transmute(f);
            f(handle) >= 0
        } else {
            false
        };
        let _ = CloseHandle(handle);
        result
    }
}

#[cfg(not(target_os = "windows"))]
fn suspend_process(pid: u32) -> bool {
    unsafe { libc::kill(pid as i32, libc::SIGSTOP) == 0 }
}

#[cfg(not(target_os = "windows"))]
fn resume_process(pid: u32) -> bool {
    unsafe { libc::kill(pid as i32, libc::SIGCONT) == 0 }
}

// ─── Valeur sentinelle pour « aucun process » ─────────────────────────────────
//
// On ne peut pas stocker un `Option<u32>` dans un AtomicU32. On réserve la
// valeur u32::MAX (4 294 967 295) comme sentinelle « pas de PID ». Un vrai
// PID ne peut pas valoir u32::MAX sur Windows (max DWORD valide ≈ 0xFFFC) ni
// sur Linux (max pid_t ≈ 4 194 304).
const NO_PID: u32 = u32::MAX;

// ─── Signaux de contrôle ─────────────────────────────────────────────────────

/// `true` dès qu'une annulation a été demandée.
/// Ordering : `Release` à l'écriture (commande Tauri), `Relaxed` en lecture
/// (boucle stdout). Un faux-négatif ponctuel ne fait traiter qu'une ligne
/// supplémentaire — acceptable ; on évite un `SeqCst` inutile sur le chemin
/// chaud.
pub static CANCEL: AtomicBool = AtomicBool::new(false);

/// `true` quand le fichier courant a été volontairement ignoré via `!skip`.
/// Distinct de `CANCEL` : la boucle `for` continue vers le fichier suivant,
/// le statut émis est `"skipped"` (ni erreur, ni annulation globale), et
/// aucune notification d'erreur Discord n'est envoyée.
/// Reset à `false` au début de chaque fichier par `media/mod.rs`.
/// Ordering : `Release` à l'écriture, `Relaxed` en lecture (même raisonnement que `CANCEL`).
pub static SKIP: AtomicBool = AtomicBool::new(false);

/// `true` quand l'encodage est suspendu.
/// Même politique d'ordering que `CANCEL`.
pub static PAUSE: AtomicBool = AtomicBool::new(false);

/// `true` quand un encodage est actif.
/// `Release` à l'écriture pour que les lecteurs voient l'état initial cohérent.
pub static ENCODING: AtomicBool = AtomicBool::new(false);

/// PID du process FFmpeg en cours. Vaut `NO_PID` (u32::MAX) si absent.
/// `Release` à l'écriture (après spawn), `Acquire` à la lecture (avant kill/
/// suspend) pour garantir le happens-before entre spawn et signal.
pub static CHILD_PID: AtomicU32 = AtomicU32::new(NO_PID);

// ─── Métriques de progression ─────────────────────────────────────────────────

/// Progression en % (0.0 – 100.0) encodée en bits IEEE 754.
pub static PERCENT: AtomicU64 = AtomicU64::new(0);
/// Vitesse d'encodage (multiple de 1×) encodée en bits IEEE 754.
pub static SPEED: AtomicU64 = AtomicU64::new(0);
/// Temps restant estimé en secondes, encodé en bits IEEE 754.
pub static REMAINING: AtomicU64 = AtomicU64::new(0);
/// Index (base 0) du fichier en cours dans la file.
pub static FILE_INDEX: AtomicUsize = AtomicUsize::new(0);
/// Nombre total de fichiers dans la file.
pub static FILE_TOTAL: AtomicUsize = AtomicUsize::new(0);
/// Taille cumulée (Mo) des sources des fichiers déjà encodés avec succès, encodée en bits IEEE 754.
pub static DONE_ORIGINAL_MB: AtomicU64 = AtomicU64::new(0);
/// Taille cumulée (Mo) des sorties des fichiers déjà encodés avec succès, encodée en bits IEEE 754.
pub static DONE_ENCODED_MB: AtomicU64 = AtomicU64::new(0);

/// Ajoute un fichier réussi aux totaux cumulés de la session (une seule écriture par fichier).
pub fn add_done_sizes(original_mb: f64, encoded_mb: f64) {
    store_f64(&DONE_ORIGINAL_MB, load_f64(&DONE_ORIGINAL_MB) + original_mb);
    store_f64(&DONE_ENCODED_MB, load_f64(&DONE_ENCODED_MB) + encoded_mb);
}

// ─── État du bot Discord ──────────────────────────────────────────────────────

/// `true` dès qu'une annulation d'extraction de sous-titres a été demandée.
/// Positionné par la commande `cancel_subtitle_extraction`, remis à `false`
/// en début de chaque extraction batch par `reset_subtitle_extraction`.
/// Vérifié avant chaque `invoke("extract_subtitles")` dans la boucle JS, et
/// côté Rust avant de lancer FFmpeg pour un kill immédiat.
pub static CANCEL_EXTRACTION: AtomicBool = AtomicBool::new(false);

/// `true` quand le process FFmpeg d'extraction est suspendu (pause).
/// Écrit par `pause_extraction_process` / `resume_extraction_process`,
/// remis à `false` par l'annulation, le skip et `reset_extraction_state`.
pub static EXTRACTION_PAUSE: AtomicBool = AtomicBool::new(false);

/// `true` quand le fichier d'extraction courant a été volontairement ignoré
/// (bouton « Suivant »). Distinct de `CANCEL_EXTRACTION` : la boucle continue
/// vers le fichier suivant. Remis à `false` en tête de chaque fichier.
pub static EXTRACTION_SKIP: AtomicBool = AtomicBool::new(false);

/// `true` quand le bot Discord est authentifié et prêt.
/// Écrit depuis le handler `ready` du bot, lu par la commande `get_bot_status`.
pub static BOT_CONNECTED: AtomicBool = AtomicBool::new(false);

/// Nom d'utilisateur Discord du bot (ex: "RenCodeX#1234").
/// Protégé par Mutex car écrit rarement (connexion/déconnexion).
pub static BOT_NAME: Lazy<Mutex<String>> = Lazy::new(|| Mutex::new(String::new()));

// ─── Helpers f64 ↔ AtomicU64 ─────────────────────────────────────────────────
//
// Les métriques de progression sont des valeurs d'affichage : un seul thread
// écrit, plusieurs lisent. `Relaxed` suffit — une lecture légèrement décalée
// n'a aucune conséquence fonctionnelle.

/// Stocke un `f64` dans un `AtomicU64` via sa représentation bits IEEE 754.
#[inline]
pub fn store_f64(atom: &AtomicU64, v: f64) {
    atom.store(v.to_bits(), Ordering::Relaxed);
}

/// Lit un `f64` depuis un `AtomicU64`.
#[inline]
pub fn load_f64(atom: &AtomicU64) -> f64 {
    f64::from_bits(atom.load(Ordering::Relaxed))
}

// ─── Métadonnées stables (Mutex légitimement justifié) ───────────────────────
//
// Ces champs ne sont mis à jour qu'une fois par fichier encodé, jamais depuis
// la boucle chaude stdout → aucune contention avec le chemin critique.

#[derive(Default)]
pub struct EncoderMeta {
    /// Nom du fichier en cours (pour l'affichage UI).
    pub current_file: String,
    /// Chemin de sortie du fichier en cours (pour suppression si annulation).
    pub current_out: Option<String>,
    /// Dossiers créés dans la bibliothèque pour l'écriture directe du fichier en cours (du plus profond au moins
    /// profond) : retirés s'ils restent vides après la suppression différée d'une annulation.
    pub current_prune_dirs: Vec<String>,
    /// Source du fichier en cours d'écriture : l'annulation dit à quel fichier se rapporte le nettoyage.
    pub current_source: Option<String>,
    /// Noms des fichiers dans la file (ordre d'encodage).
    pub queue_names: Vec<String>,
    /// Horodatage du début de la session d'encodage (pour le chronomètre global).
    pub start_time: Option<Instant>,
}


pub static META: Lazy<Mutex<EncoderMeta>> =
    Lazy::new(|| Mutex::new(EncoderMeta::default()));

/// Acquiert le lock sur les métadonnées stables.
/// Récupère le MutexGuard même en cas de poison (thread panique avec le lock).
pub fn lock_meta() -> std::sync::MutexGuard<'static, EncoderMeta> {
    META.lock().unwrap_or_else(|e| e.into_inner())
}

// ─── File d'attente mutable (réordonnancement en cours d'encodage) ───────────
//
// Ne contient QUE les jobs pas encore démarrés. `start_encoding` la peuple une
// fois au tout début du batch puis dépile en tête (`pop_next_job`) à chaque
// nouveau fichier — le job en cours d'encodage n'y figure donc plus. L'UI
// peut réordonner les entrées restantes via `reorder_pending_queue` pendant
// que le fichier courant encode, sans jamais toucher à celui-ci.
pub static PENDING_QUEUE: Lazy<Mutex<Vec<crate::models::EncodeJob>>> =
    Lazy::new(|| Mutex::new(Vec::new()));

/// Remplace le contenu de la file d'attente. Appelé une seule fois, juste
/// avant de dépiler le premier job d'un nouveau batch.
pub fn set_pending_queue(jobs: Vec<crate::models::EncodeJob>) {
    *PENDING_QUEUE.lock().unwrap_or_else(|e| e.into_inner()) = jobs;
}

/// Dépile le prochain job à encoder (FIFO, tête de file).
pub fn pop_next_job() -> Option<crate::models::EncodeJob> {
    let mut q = PENDING_QUEUE.lock().unwrap_or_else(|e| e.into_inner());
    if q.is_empty() { None } else { Some(q.remove(0)) }
}

/// Somme des durées (secondes) des jobs encore en attente — utilisée pour
/// estimer le temps restant total pendant l'encodage du fichier courant.
/// Recalculée à chaque appel plutôt que mise en cache : la file peut avoir
/// été réordonnée (mais pas raccourcie/allongée) entre deux appels.
pub fn pending_durations_sum() -> f64 {
    PENDING_QUEUE.lock().unwrap_or_else(|e| e.into_inner())
        .iter().map(|j| j.duration_secs).sum()
}

/// Déplace le job `from_job_id` à la position qu'occupe `to_job_id` dans la
/// file d'attente (drag & drop de lignes "queued" pendant l'encodage).
///
/// Renvoie `false` sans effet si l'un des deux jobs n'est plus dans la file
/// (déjà démarré/terminé entre-temps — race bénigne avec `pop_next_job`) :
/// l'UI interprète `false` comme « le drop n'a pas eu d'effet, resynchronise
/// ton affichage ».
pub fn reorder_pending_queue(from_job_id: &str, to_job_id: &str) -> bool {
    let mut q = PENDING_QUEUE.lock().unwrap_or_else(|e| e.into_inner());
    let from_idx = q.iter().position(|j| j.job_id == from_job_id);
    let to_idx   = q.iter().position(|j| j.job_id == to_job_id);
    let (fi, ti) = match (from_idx, to_idx) {
        (Some(fi), Some(ti)) if fi != ti => (fi, ti),
        _ => return false,
    };
    let job = q.remove(fi);
    q.insert(ti, job);

    // Garde `queue_names` (utilisé par l'affichage `!queue` du bot Discord)
    // synchronisé : on conserve les entrées déjà affichées comme "faites"/
    // "en cours" (tout ce qui précède la file d'attente actuelle) et on
    // remplace la suite par le nouvel ordre.
    let names: Vec<String> = q.iter().map(|j| crate::utils::filename_of(&j.input_path)).collect();
    let mut meta = lock_meta();
    // Les `q.len()` dernières entrées de `queue_names` correspondent à la
    // file d'attente ; tout ce qui précède (déjà fait / en cours) est
    // conservé tel quel.
    let head_count = meta.queue_names.len().saturating_sub(q.len());
    meta.queue_names.truncate(head_count);
    meta.queue_names.extend(names);

    true
}

// ─── Snapshot (lecture cohérente pour les commandes Tauri) ───────────────────

/// Vue instantanée de tout l'état encodeur, utilisable en réponse à une
/// commande `get_encoder_state` sans tenir plusieurs locks simultanément.
#[derive(serde::Serialize, Clone)]
pub struct EncoderSnapshot {
    pub encoding: bool,
    pub cancel: bool,
    pub skip: bool,
    pub pause: bool,
    pub child_pid: Option<u32>,
    pub percent: f64,
    pub speed: f64,
    pub remaining: f64,
    pub file_index: usize,
    pub file_total: usize,
    pub current_file: String,
    pub current_out: Option<String>,
    pub queue_names: Vec<String>,
    /// Secondes écoulées depuis le début de la session (`start_time.elapsed()`).
    /// Vaut 0 si aucun encodage n'est en cours.
    pub elapsed_secs: u64,
    /// Taille cumulée des sources des fichiers déjà encodés avec succès (Mo).
    pub done_original_mb: f64,
    /// Taille cumulée des sorties de ces mêmes fichiers (Mo).
    pub done_encoded_mb: f64,
}

/// Construit un `EncoderSnapshot` en lisant d'abord les atomiques (sans lock),
/// puis en verrouillant brièvement `META` une seule fois.
pub fn snapshot() -> EncoderSnapshot {
    // Lectures atomiques — aucun lock.
    let encoding   = ENCODING.load(Ordering::Acquire);
    let cancel     = CANCEL.load(Ordering::Relaxed);
    let skip       = SKIP.load(Ordering::Relaxed);
    let pause      = PAUSE.load(Ordering::Relaxed);
    let raw_pid    = CHILD_PID.load(Ordering::Acquire);
    let child_pid  = if raw_pid == NO_PID { None } else { Some(raw_pid) };
    let percent    = load_f64(&PERCENT);
    let speed      = load_f64(&SPEED);
    let remaining  = load_f64(&REMAINING);
    let file_index = FILE_INDEX.load(Ordering::Relaxed);
    let file_total = FILE_TOTAL.load(Ordering::Relaxed);

    // Un seul lock court sur les métadonnées stables.
    let meta = lock_meta();
    let elapsed_secs = meta.start_time
        .map(|t: Instant| t.elapsed().as_secs())
        .unwrap_or(0);
    EncoderSnapshot {
        encoding, cancel, skip, pause, child_pid,
        percent, speed, remaining, file_index, file_total,
        current_file: meta.current_file.clone(),
        current_out:  meta.current_out.clone(),
        queue_names:  meta.queue_names.clone(),
        elapsed_secs,
        done_original_mb: load_f64(&DONE_ORIGINAL_MB),
        done_encoded_mb: load_f64(&DONE_ENCODED_MB),
    }
}

// ─── Réinitialisation complète ────────────────────────────────────────────────

/// Réinitialise tout l'état encodeur à ses valeurs par défaut.
/// À appeler avant de démarrer une nouvelle session d'encodage.
#[allow(dead_code)]
pub fn reset_encoder_state() {
    // Ordre délibéré : on réinitialise ENCODING en dernier pour que les
    // lectures de snapshot voient un état cohérent (pas de ENCODING=true
    // avec des métriques à zéro partiellement écrites).
    CANCEL.store(false, Ordering::Relaxed);
    SKIP.store(false, Ordering::Relaxed);
    PAUSE.store(false, Ordering::Relaxed);
    pause_clock_stop();
    CHILD_PID.store(NO_PID, Ordering::Relaxed);
    store_f64(&PERCENT, 0.0);
    store_f64(&SPEED, 0.0);
    store_f64(&REMAINING, 0.0);
    store_f64(&DONE_ORIGINAL_MB, 0.0);
    store_f64(&DONE_ENCODED_MB, 0.0);
    FILE_INDEX.store(0, Ordering::Relaxed);
    FILE_TOTAL.store(0, Ordering::Relaxed);
    {
        *lock_meta() = EncoderMeta::default();
    }
    // Release en dernier : garantit que tous les stores précédents sont
    // visibles aux threads qui lisent ENCODING avec Acquire.
    ENCODING.store(false, Ordering::Release);
}

// ─── Contrôle du process FFmpeg ──────────────────────────────────────────────

/// Suspend le process FFmpeg en cours.
///
/// Retourne `true` si la suspension a réussi. Ne fait rien si :
/// - aucun encodage n'est actif (`ENCODING` = false),
/// - déjà en pause (`PAUSE` = true),
/// - annulation en cours (`CANCEL` = true).
pub fn pause_ffmpeg_process() -> bool {
    if !ENCODING.load(Ordering::Acquire)
        || PAUSE.load(Ordering::Relaxed)
        || CANCEL.load(Ordering::Relaxed)
    {
        return false;
    }

    let pid = CHILD_PID.load(Ordering::Acquire);
    if pid == NO_PID { return false; }

    let ok = suspend_process(pid);
    if ok {
        // Release : les lectures ultérieures de PAUSE verront true.
        PAUSE.store(true, Ordering::Release);
        pause_clock_start();
    }
    ok
}

// ─── Pause retenue entre deux fichiers ────────────────────────────────────────

/// Délai entre deux essais d'une pause retenue.
const PAUSE_RETRY: std::time::Duration = std::time::Duration::from_millis(100);

/// Numéro de la dernière demande de pause. Une reprise, un nouveau lot ou une autre demande le fait avancer : la
/// demande précédente s'arrête d'elle-même et ne peut pas figer la suite.
static PAUSE_REQUEST: AtomicU64 = AtomicU64::new(0);

/// Oublie une pause encore en attente.
pub fn drop_pause_request() {
    PAUSE_REQUEST.fetch_add(1, Ordering::AcqRel);
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum PauseAttempt {
    /// FFmpeg vient d'être suspendu.
    Paused,
    /// Aucun processus à suspendre pour l'instant : entre deux fichiers.
    Waiting,
    /// Rien à mettre en pause : pas d'encodage, déjà en pause, annulation, ou demande dépassée.
    Refused,
}

/// Demande de pause qui survit au passage d'un fichier au suivant.
#[derive(Clone, Copy)]
pub struct PauseRequest(u64);

impl PauseRequest {
    pub fn ask() -> Self {
        Self(PAUSE_REQUEST.fetch_add(1, Ordering::AcqRel) + 1)
    }

    fn attempt(self) -> PauseAttempt {
        if PAUSE_REQUEST.load(Ordering::Acquire) != self.0
            || !ENCODING.load(Ordering::Acquire)
            || PAUSE.load(Ordering::Acquire)
            || CANCEL.load(Ordering::Acquire)
        {
            PauseAttempt::Refused
        } else if pause_ffmpeg_process() {
            PauseAttempt::Paused
        } else {
            PauseAttempt::Waiting
        }
    }

    /// Essaie jusqu'à la pause ou au refus ; `Waiting` si `limit` est atteint avant (`None` : sans limite).
    pub async fn wait(self, limit: Option<std::time::Duration>) -> PauseAttempt {
        retry_pause(|| self.attempt(), limit, PAUSE_RETRY).await
    }
}

async fn retry_pause(
    mut attempt: impl FnMut() -> PauseAttempt,
    limit: Option<std::time::Duration>,
    every: std::time::Duration,
) -> PauseAttempt {
    let start = Instant::now();
    loop {
        let result = attempt();
        if result != PauseAttempt::Waiting || limit.is_some_and(|l| start.elapsed() >= l) {
            return result;
        }
        tokio::time::sleep(every).await;
    }
}

/// Temps passé en pause depuis le lancement de l'app : total des pauses finies, et début de celle en cours.
static PAUSED: Mutex<(std::time::Duration, Option<Instant>)> = Mutex::new((std::time::Duration::ZERO, None));

fn pause_clock_start() {
    let mut p = PAUSED.lock().unwrap_or_else(|e| e.into_inner());
    p.1.get_or_insert_with(Instant::now);
}

fn pause_clock_stop() {
    let mut p = PAUSED.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(since) = p.1.take() {
        p.0 += since.elapsed();
    }
}

fn paused_total() -> std::time::Duration {
    let p = PAUSED.lock().unwrap_or_else(|e| e.into_inner());
    p.0 + p.1.map_or(std::time::Duration::ZERO, |since| since.elapsed())
}

/// Chronomètre du travail réel : le temps passé en pause n'est pas compté.
#[derive(Clone, Copy)]
pub struct WorkClock {
    start: Instant,
    paused: std::time::Duration,
}

impl WorkClock {
    pub fn start() -> Self {
        Self { start: Instant::now(), paused: paused_total() }
    }

    pub fn elapsed(&self) -> std::time::Duration {
        self.start.elapsed().saturating_sub(paused_total().saturating_sub(self.paused))
    }
}

/// Reprend le process FFmpeg précédemment suspendu.
///
/// Retourne `true` si la reprise a réussi.
pub fn resume_ffmpeg_process() -> bool {
    drop_pause_request();
    if !ENCODING.load(Ordering::Acquire) || !PAUSE.load(Ordering::Relaxed) {
        return false;
    }

    let pid = CHILD_PID.load(Ordering::Acquire);
    if pid == NO_PID { return false; }

    let ok = resume_process(pid);
    if ok {
        PAUSE.store(false, Ordering::Release);
        pause_clock_stop();
    }
    ok
}

/// Annule l'encodage en cours : marque `CANCEL`, tue le process FFmpeg,
/// et retourne le chemin du fichier de sortie partiel à supprimer.
///
/// Si FFmpeg était en pause (`PAUSE` = true), il est d'abord repris via
/// `NtResumeProcess`/`SIGCONT` pour qu'il relâche son handle sur le fichier
/// de sortie avant le `TerminateProcess`/`SIGKILL`. Sans ce resume, la
/// suppression du fichier partiel peut échouer sur OS lents ou gros fichiers.
///
/// Peut être appelé depuis `on-close-requested` ou la commande `cancel_encoding`.
/// Idempotent : un double appel n'a aucun effet négatif.
pub fn kill_ffmpeg_process() -> Option<String> {
    if !ENCODING.load(Ordering::Acquire) {
        return None;
    }

    // Resume atomique avant le kill : si FFmpeg est suspendu, il faut le
    // réveiller pour qu'il relâche son handle sur le fichier de sortie.
    // On appelle resume_process() directement sur le PID plutôt que via
    // resume_ffmpeg_process() dont le guard !PAUSE bloquerait si PAUSE
    // vient juste d'être remis à false par une race concurrente.
    if PAUSE.load(Ordering::Acquire) {
        let pid = CHILD_PID.load(Ordering::Acquire);
        if pid != NO_PID {
            resume_process(pid); // no-op si le process est déjà mort
        }
        PAUSE.store(false, Ordering::Release);
        pause_clock_stop();
    }

    CANCEL.store(true, Ordering::Release);

    // swap atomique : garantit qu'un double-appel concurrent ne tue pas
    // deux fois (le second verra NO_PID et ne fera rien).
    let pid = CHILD_PID.swap(NO_PID, Ordering::AcqRel);

    if pid != NO_PID {
        #[cfg(target_os = "windows")]
        {
            use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};
            use windows::Win32::Foundation::CloseHandle;
            unsafe {
                if let Ok(handle) = OpenProcess(PROCESS_TERMINATE, false, pid) {
                    let _ = TerminateProcess(handle, 1);
                    let _ = CloseHandle(handle);
                } else {
                    eprintln!("[kill] OpenProcess({pid}) échoué — process déjà terminé ?");
                }
            }
        }

        #[cfg(not(target_os = "windows"))]
        unsafe {
            libc::kill(pid as i32, libc::SIGKILL);
        }
    }

    lock_meta().current_out.clone()
}

/// Libère le chemin de sortie du fichier courant dès que FFmpeg a TERMINÉ avec succès.
///
/// `current_out` sert uniquement à `kill_ffmpeg_process` / `cancel_encoding_and_cleanup` pour
/// supprimer un fichier PARTIEL. Une fois l'encodage réussi, la sortie est complète : les étapes
/// qui suivent (garde de taille, vérification, volume audio, VMAF/SSIM, action sur la source)
/// peuvent durer longtemps, et une annulation pendant cette phase ne doit jamais supprimer le
/// résultat. Idempotent ; ne touche pas aux autres métadonnées (nom du fichier, file d'attente).
pub fn release_current_output() {
    let mut m = lock_meta();
    m.current_out = None;
    m.current_prune_dirs.clear();
    m.current_source = None;
}

/// Dossiers à retirer s'ils restent vides après l'annulation du fichier en cours (voir `current_prune_dirs`).
pub fn current_prune_dirs() -> Vec<String> {
    lock_meta().current_prune_dirs.clone()
}

/// Source du fichier en cours d'écriture (voir `current_source`).
pub fn current_source() -> Option<String> {
    lock_meta().current_source.clone()
}

/// Demande l'annulation de l'extraction de sous-titres en cours.
///
/// Positionne `CANCEL_EXTRACTION` à `true`. Le process FFmpeg d'extraction
/// en cours sera tué via `kill_subtitle_ffmpeg_process` si un PID est stocké
/// dans `EXTRACTION_PID`. La boucle JS vérifie également ce flag entre chaque
/// appel `invoke("extract_subtitles")`.
pub fn request_cancel_extraction() {
    CANCEL_EXTRACTION.store(true, Ordering::Release);

    // Tuer le process FFmpeg d'extraction en cours s'il existe.
    let pid = EXTRACTION_PID.swap(NO_PID, Ordering::AcqRel);
    if pid == NO_PID {
        EXTRACTION_PAUSE.store(false, Ordering::Release);
        return;
    }

    // Process suspendu : on le réveille d'abord pour qu'il relâche ses handles
    // sur les fichiers `.part` avant d'être tué (même logique que l'encodage).
    if EXTRACTION_PAUSE.swap(false, Ordering::AcqRel) {
        resume_process(pid);
    }

    #[cfg(target_os = "windows")]
    {
        use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};
        use windows::Win32::Foundation::CloseHandle;
        unsafe {
            if let Ok(handle) = OpenProcess(PROCESS_TERMINATE, false, pid) {
                let _ = TerminateProcess(handle, 1);
                let _ = CloseHandle(handle);
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    unsafe {
        libc::kill(pid as i32, libc::SIGKILL);
    }
}

/// Remet `CANCEL_EXTRACTION` et `EXTRACTION_PID` à leur état initial.
/// À appeler au début de chaque nouvelle session d'extraction batch.
pub fn reset_extraction_state() {
    EXTRACTION_PID.store(NO_PID, Ordering::Relaxed);
    CANCEL_EXTRACTION.store(false, Ordering::Relaxed);
    EXTRACTION_PAUSE.store(false, Ordering::Relaxed);
    EXTRACTION_SKIP.store(false, Ordering::Relaxed);
}

/// Suspend le process FFmpeg d'extraction en cours.
///
/// Retourne `true` si la suspension a réussi. Ne fait rien si aucun process
/// n'est actif, s'il est déjà en pause ou si une annulation est demandée.
pub fn pause_extraction_process() -> bool {
    if CANCEL_EXTRACTION.load(Ordering::Acquire)
        || EXTRACTION_PAUSE.load(Ordering::Acquire)
    {
        return false;
    }
    let pid = EXTRACTION_PID.load(Ordering::Acquire);
    if pid == NO_PID {
        return false;
    }
    let ok = suspend_process(pid);
    if ok {
        EXTRACTION_PAUSE.store(true, Ordering::Release);
    }
    ok
}

/// Reprend le process FFmpeg d'extraction suspendu.
pub fn resume_extraction_process() -> bool {
    if !EXTRACTION_PAUSE.load(Ordering::Acquire) {
        return false;
    }
    let pid = EXTRACTION_PID.load(Ordering::Acquire);
    if pid == NO_PID {
        // Le process a disparu entre-temps : plus rien à reprendre.
        EXTRACTION_PAUSE.store(false, Ordering::Release);
        return false;
    }
    let ok = resume_process(pid);
    if ok {
        EXTRACTION_PAUSE.store(false, Ordering::Release);
    }
    ok
}

/// Ignore le fichier d'extraction en cours : tue son process FFmpeg sans
/// annuler le lot (la boucle passe au fichier suivant).
///
/// `EXTRACTION_SKIP` est positionné AVANT le kill pour que `run_ffmpeg`, qui
/// se réveille à la mort du process, le voie à coup sûr.
/// Retourne `true` si un process a bien été visé.
pub fn skip_extraction_process() -> bool {
    if CANCEL_EXTRACTION.load(Ordering::Acquire) {
        return false;
    }
    let pid = EXTRACTION_PID.swap(NO_PID, Ordering::AcqRel);
    if pid == NO_PID {
        return false;
    }
    EXTRACTION_SKIP.store(true, Ordering::Release);

    // Process suspendu : réveil avant le kill, puis la pause est terminée.
    if EXTRACTION_PAUSE.swap(false, Ordering::AcqRel) {
        resume_process(pid);
    }

    #[cfg(target_os = "windows")]
    {
        use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};
        use windows::Win32::Foundation::CloseHandle;
        unsafe {
            if let Ok(handle) = OpenProcess(PROCESS_TERMINATE, false, pid) {
                let _ = TerminateProcess(handle, 1);
                let _ = CloseHandle(handle);
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    unsafe {
        libc::kill(pid as i32, libc::SIGKILL);
    }

    true
}

/// PID du process FFmpeg d'extraction en cours. Vaut `NO_PID` si absent.
/// Écrit par `extract_subtitles` juste après le spawn, relu par
/// `request_cancel_extraction` pour kill immédiat.
pub static EXTRACTION_PID: AtomicU32 = AtomicU32::new(NO_PID);

/// Interrompt uniquement le process FFmpeg du fichier courant
/// Retourne `true` si un process a bien été tué.
pub fn skip_ffmpeg_process() -> bool {
    if !ENCODING.load(Ordering::Acquire) {
        return false;
    }
    // On swap le PID pour éviter un double-kill concurrent.
    let pid = CHILD_PID.swap(NO_PID, Ordering::AcqRel);
    if pid == NO_PID {
        return false;
    }

    #[cfg(target_os = "windows")]
    {
        use windows::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};
        use windows::Win32::Foundation::CloseHandle;
        unsafe {
            if let Ok(handle) = OpenProcess(PROCESS_TERMINATE, false, pid) {
                let _ = TerminateProcess(handle, 1);
                let _ = CloseHandle(handle);
            }
        }
    }

    #[cfg(not(target_os = "windows"))]
    unsafe {
        libc::kill(pid as i32, libc::SIGKILL);
    }

    // Marque le fichier courant comme "ignoré volontairement".
    // Pas de CANCEL.store(true) → la boucle for continue vers le fichier suivant.
    // `media/mod.rs` remet SKIP à false en tête de chaque nouveau fichier.
    //
    // Si l'encodage était en pause, on remet PAUSE à false : le process FFmpeg
    // vient d'être tué, il n'existe plus de process à reprendre. Sans ce reset,
    // le fichier suivant démarrerait avec PAUSE=true (état fantôme), provoquant
    // un affichage UI incohérent et des commandes pause/resume erratiques.
    PAUSE.store(false, Ordering::Release);
    pause_clock_stop();
    SKIP.store(true, Ordering::Release);

    true
}

// ── Singleton de supervision du bot Discord ───────────────────────────────────
// Déplacé depuis main.rs pour être accessible depuis la crate library.

use tokio_util::sync::CancellationToken;
use std::sync::OnceLock;

static BOT_TOKEN: OnceLock<Mutex<Option<CancellationToken>>> = OnceLock::new();

pub fn bot_token_slot() -> &'static Mutex<Option<CancellationToken>> {
    BOT_TOKEN.get_or_init(|| Mutex::new(None))
}

#[cfg(test)]
mod work_clock_tests {
    use super::*;
    use std::{thread::sleep, time::Duration};

    #[test]
    fn a_pause_is_not_counted_even_while_it_lasts() {
        let clock = WorkClock::start();
        sleep(Duration::from_millis(40));
        pause_clock_start();
        sleep(Duration::from_millis(300));
        assert!(clock.elapsed() < Duration::from_millis(200), "{:?}", clock.elapsed());
        pause_clock_stop();
        sleep(Duration::from_millis(20));
        let worked = clock.elapsed();
        assert!(worked >= Duration::from_millis(60) && worked < Duration::from_millis(250), "{worked:?}");
    }

    #[tokio::test]
    async fn a_pause_asked_between_two_files_waits_for_the_next_one() {
        let mut calls = 0;
        let got = retry_pause(
            || { calls += 1; if calls == 4 { PauseAttempt::Paused } else { PauseAttempt::Waiting } },
            None,
            std::time::Duration::from_millis(1),
        ).await;
        assert_eq!((got, calls), (PauseAttempt::Paused, 4));
    }

    #[tokio::test]
    async fn a_refused_pause_is_not_retried() {
        let mut calls = 0;
        let got = retry_pause(|| { calls += 1; PauseAttempt::Refused }, None, std::time::Duration::from_millis(1)).await;
        assert_eq!((got, calls), (PauseAttempt::Refused, 1));
    }

    #[tokio::test]
    async fn the_answer_does_not_wait_past_the_limit() {
        let ms = std::time::Duration::from_millis;
        assert_eq!(retry_pause(|| PauseAttempt::Waiting, Some(ms(5)), ms(1)).await, PauseAttempt::Waiting);
    }

    #[test]
    fn a_newer_request_or_a_resume_drops_the_previous_one() {
        let first = PauseRequest::ask();
        drop_pause_request();
        assert_eq!(first.attempt(), PauseAttempt::Refused);
    }
}
