//! Empêche la mise en veille du système pendant un encodage.
//!
//! Sous Windows, `SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED)`
//! demande au système de ne pas s'endormir tant que l'état n'est pas effacé.
//! Cet état est **propre au thread appelant** : les tâches tokio migrent d'un
//! thread à l'autre, on ne peut donc pas l'appeler depuis `start_encoding`.
//! Un thread dédié le pose, attend qu'on le libère, puis l'efface (et la fin du
//! thread, ou du processus, l'efface de toute façon : pas de veille bloquée si
//! l'application plante).
//!
//! Seule la veille *système* est bloquée (`ES_SYSTEM_REQUIRED`) : l'écran peut
//! toujours s'éteindre. Une fermeture de capot ou un appui sur le bouton
//! d'alimentation restent des demandes explicites de l'utilisateur que Windows
//! honore malgré tout.
//!
//! ## Utilisation
//! ```ignore
//! let _guard = power::prevent_sleep(); // veille bloquée jusqu'au drop
//! ```
//! Les gardes sont comptés : la veille n'est de nouveau autorisée que lorsque
//! le dernier garde est détruit. Le garde se libère aussi sur `return`, `?` ou
//! panic.

use std::sync::{Arc, Mutex, MutexGuard, OnceLock};

/// Action système sous-jacente. Abstraite pour pouvoir tester le comptage
/// sans toucher à l'API Windows.
pub trait SleepBackend: Send + Sync {
    /// Demande au système de ne plus s'endormir.
    fn engage(&self);
    /// Autorise de nouveau la mise en veille.
    fn release(&self);
}

/// Compte les détenteurs et n'appelle le backend qu'aux transitions 0→1 et 1→0.
pub struct SleepInhibitor {
    backend: Arc<dyn SleepBackend>,
    holders: Mutex<usize>,
}

impl SleepInhibitor {
    pub fn new(backend: Arc<dyn SleepBackend>) -> Arc<Self> {
        Arc::new(Self { backend, holders: Mutex::new(0) })
    }

    /// Bloque la veille jusqu'à la destruction du garde retourné.
    pub fn acquire(self: &Arc<Self>) -> SleepGuard {
        {
            // Le compteur reste verrouillé pendant l'appel au backend : une
            // transition « engage » ne peut pas se croiser avec un « release ».
            let mut n = self.lock();
            if *n == 0 {
                self.backend.engage();
            }
            *n += 1;
        }
        SleepGuard { owner: Arc::clone(self) }
    }

    /// Nombre de gardes actuellement vivants.
    #[allow(dead_code)]
    pub fn holders(&self) -> usize {
        *self.lock()
    }

    fn lock(&self) -> MutexGuard<'_, usize> {
        // Un panic ailleurs ne doit jamais empêcher de relâcher la veille.
        self.holders.lock().unwrap_or_else(|e| e.into_inner())
    }
}

/// Garde RAII : la veille est bloquée tant qu'il existe.
pub struct SleepGuard {
    owner: Arc<SleepInhibitor>,
}

impl Drop for SleepGuard {
    fn drop(&mut self) {
        let mut n = self.owner.lock();
        *n = n.saturating_sub(1);
        if *n == 0 {
            self.owner.backend.release();
        }
    }
}

// ─── Backends ────────────────────────────────────────────────────────────────

#[cfg(target_os = "windows")]
mod win {
    use super::SleepBackend;
    use std::sync::{mpsc, Mutex};
    use std::thread::JoinHandle;
    use windows::Win32::System::Power::{
        SetThreadExecutionState, ES_CONTINUOUS, ES_SYSTEM_REQUIRED,
    };

    struct Running {
        stop: mpsc::Sender<()>,
        thread: JoinHandle<()>,
    }

    #[derive(Default)]
    pub struct WindowsBackend {
        running: Mutex<Option<Running>>,
    }

    impl SleepBackend for WindowsBackend {
        fn engage(&self) {
            let mut slot = self.running.lock().unwrap_or_else(|e| e.into_inner());
            if slot.is_some() {
                return;
            }
            let (stop, wait) = mpsc::channel::<()>();
            let spawned = std::thread::Builder::new()
                .name("sleep-inhibitor".into())
                .spawn(move || {
                    // L'état est lié à CE thread : il vit tant que le thread attend.
                    unsafe {
                        let _ = SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED);
                    }
                    // Retourne (Err) dès que l'émetteur est détruit.
                    let _ = wait.recv();
                    unsafe {
                        let _ = SetThreadExecutionState(ES_CONTINUOUS);
                    }
                });
            match spawned {
                Ok(thread) => *slot = Some(Running { stop, thread }),
                Err(e) => eprintln!("[power] Impossible de bloquer la veille : {e}"),
            }
        }

        fn release(&self) {
            let running = self
                .running
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .take();
            if let Some(r) = running {
                drop(r.stop); // réveille le thread, qui efface l'état puis se termine
                let _ = r.thread.join();
            }
        }
    }
}

/// Hors Windows : aucune action (l'app ne cible que Windows, mais le crate
/// doit compiler partout).
#[cfg(not(target_os = "windows"))]
struct NoopBackend;

#[cfg(not(target_os = "windows"))]
impl SleepBackend for NoopBackend {
    fn engage(&self) {}
    fn release(&self) {}
}

#[cfg(target_os = "windows")]
fn system_backend() -> Arc<dyn SleepBackend> {
    Arc::new(win::WindowsBackend::default())
}

#[cfg(not(target_os = "windows"))]
fn system_backend() -> Arc<dyn SleepBackend> {
    Arc::new(NoopBackend)
}

/// Nouvel inhibiteur branché sur le vrai système (utile aux tests : il
/// n'interfère pas avec l'inhibiteur global de l'application).
#[allow(dead_code)]
pub fn system_inhibitor() -> Arc<SleepInhibitor> {
    SleepInhibitor::new(system_backend())
}

static GLOBAL: OnceLock<Arc<SleepInhibitor>> = OnceLock::new();

/// Bloque la mise en veille du système jusqu'à la destruction du garde.
pub fn prevent_sleep() -> SleepGuard {
    GLOBAL.get_or_init(system_inhibitor).acquire()
}