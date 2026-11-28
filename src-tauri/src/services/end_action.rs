//! Action de fin de file : mise en veille, veille prolongée ou arrêt du PC une fois le lot terminé.
//!
//! - Le choix vaut pour **le lot en cours** : il revient à « Rien » dès la fin du lot, déclenché ou non.
//! - L'action ne se déclenche pas si l'utilisateur a annulé le lot.
//! - Un compte à rebours de [`COUNTDOWN_SECS`] précède l'action ; il s'annule depuis l'app ou Discord.
//!
//! Événements émis vers le front : `end-action-changed` (choix), `end-action-countdown` (début du compte à rebours),
//! `end-action-finished` (fin : annulé ou exécuté).

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;
use tokio_util::sync::CancellationToken;

/// Durée du compte à rebours avant l'action.
pub const COUNTDOWN_SECS: u64 = 60;

#[derive(serde::Serialize, serde::Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EndAction {
    #[default]
    None,
    Sleep,
    Hibernate,
    Shutdown,
}

impl EndAction {
    pub fn parse(s: &str) -> Option<Self> {
        Some(match s {
            "none" => Self::None,
            "sleep" => Self::Sleep,
            "hibernate" => Self::Hibernate,
            "shutdown" => Self::Shutdown,
            _ => return None,
        })
    }

    pub fn id(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Sleep => "sleep",
            Self::Hibernate => "hibernate",
            Self::Shutdown => "shutdown",
        }
    }

    /// Libellé du choix (« Mise en veille »).
    pub fn label(self) -> &'static str {
        match self {
            Self::None => "Rien",
            Self::Sleep => "Mise en veille",
            Self::Hibernate => "Veille prolongée",
            Self::Shutdown => "Arrêt du PC",
        }
    }
}

/// Compte à rebours en cours (une seule à la fois).
#[derive(Clone, Debug)]
pub struct Countdown {
    pub id: u64,
    pub action: EndAction,
    pub deadline: Instant,
    /// Heure Unix de l'action (horodatage Discord).
    pub deadline_unix: i64,
    token: CancellationToken,
}

impl Countdown {
    pub fn remaining_secs(&self) -> u64 {
        self.deadline.saturating_duration_since(Instant::now()).as_secs()
    }
}

/// Issue d'un compte à rebours terminé.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Finished {
    /// Annulé ; `by` : « l'application », « Discord (pseudo) »…
    Cancelled { by: String },
    Executed,
    Failed(String),
}

struct State {
    choice: EndAction,
    countdown: Option<Countdown>,
    /// Dernières issues (id → issue), pour que le bot mette à jour son message.
    finished: Vec<(u64, Finished)>,
}

static STATE: Mutex<State> = Mutex::new(State { choice: EndAction::None, countdown: None, finished: Vec::new() });
static NEXT_ID: AtomicU64 = AtomicU64::new(1);

fn state() -> std::sync::MutexGuard<'static, State> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

pub fn choice() -> EndAction {
    state().choice
}

pub fn countdown() -> Option<Countdown> {
    state().countdown.clone()
}

/// Issue du compte à rebours `id`, s'il est terminé.
pub fn finished(id: u64) -> Option<Finished> {
    state().finished.iter().find(|(i, _)| *i == id).map(|(_, f)| f.clone())
}

fn emit_changed(app: &AppHandle, action: EndAction) {
    let _ = app.emit("end-action-changed", serde_json::json!({ "action": action.id(), "label": action.label() }));
}

/// Choisit l'action du lot en cours. La veille prolongée est refusée si Windows ne la propose pas.
pub fn set_choice(app: &AppHandle, action: EndAction) -> Result<(), String> {
    if action == EndAction::Hibernate && !hibernate_available() {
        return Err("La veille prolongée n'est pas activée sur ce PC.".into());
    }
    state().choice = action;
    emit_changed(app, action);
    Ok(())
}

/// `true` si l'action doit être déclenchée à la fin du lot.
pub fn should_run(action: EndAction, cancelled_by_user: bool) -> bool {
    action != EndAction::None && !cancelled_by_user
}

/// À appeler une fois le lot terminé : remet le choix à « Rien » et lance le compte à rebours si besoin.
pub fn on_batch_end(app: &AppHandle, cancelled_by_user: bool) {
    let action = std::mem::take(&mut state().choice);
    if action != EndAction::None {
        emit_changed(app, EndAction::None);
    }
    if should_run(action, cancelled_by_user) {
        start_countdown(app, action);
    } else if action != EndAction::None {
        eprintln!("[fin de file] {} ignorée : lot annulé.", action.label());
    }
}

fn record_finished(id: u64, outcome: Finished) {
    let mut st = state();
    if st.countdown.as_ref().is_some_and(|c| c.id == id) {
        st.countdown = None;
    }
    st.finished.push((id, outcome));
    // Quelques entrées suffisent : le bot les lit dans les secondes qui suivent.
    let excess = st.finished.len().saturating_sub(8);
    st.finished.drain(..excess);
}

fn emit_finished(app: &AppHandle, id: u64, action: EndAction, outcome: &Finished) {
    let (status, detail) = match outcome {
        Finished::Cancelled { by } => ("cancelled", by.clone()),
        Finished::Executed => ("executed", String::new()),
        Finished::Failed(e) => ("failed", e.clone()),
    };
    let _ = app.emit("end-action-finished", serde_json::json!({
        "id": id, "action": action.id(), "label": action.label(), "status": status, "detail": detail,
    }));
}

fn start_countdown(app: &AppHandle, action: EndAction) {
    let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
    let token = CancellationToken::new();
    let deadline = Instant::now() + Duration::from_secs(COUNTDOWN_SECS);
    let deadline_unix = chrono::Utc::now().timestamp() + COUNTDOWN_SECS as i64;
    {
        let mut st = state();
        if let Some(old) = st.countdown.take() {
            old.token.cancel();
        }
        st.countdown = Some(Countdown { id, action, deadline, deadline_unix, token: token.clone() });
    }
    eprintln!("[fin de file] {} dans {COUNTDOWN_SECS} s.", action.label());
    let _ = app.emit("end-action-countdown", serde_json::json!({
        "id": id, "action": action.id(), "label": action.label(), "secs": COUNTDOWN_SECS,
    }));
    let _ = app.notification()
        .builder()
        .title(format!("⏻ {} dans {COUNTDOWN_SECS} s", action.label()))
        .body("Le lot est terminé. Ouvrez RenCodeX pour annuler.")
        .show();

    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::select! {
            _ = token.cancelled() => {}
            _ = tokio::time::sleep(Duration::from_secs(COUNTDOWN_SECS)) => {
                // Une annulation pile à l'échéance a pu passer entre-temps.
                if state().countdown.as_ref().is_some_and(|c| c.id == id) {
                    execute(&app, id, action).await;
                }
            }
        }
    });
}

/// Délai entre l'annonce « en cours » et l'action : l'app et le bot ont le temps de l'afficher
/// avant que le processus soit suspendu (veille) ou arrêté.
const ANNOUNCE_DELAY: Duration = Duration::from_secs(3);

async fn execute(app: &AppHandle, id: u64, action: EndAction) {
    record_finished(id, Finished::Executed);
    emit_finished(app, id, action, &Finished::Executed);
    eprintln!("[fin de file] Exécution : {}.", action.label());
    tokio::time::sleep(ANNOUNCE_DELAY).await;
    if let Err(e) = perform(action) {
        eprintln!("[fin de file] Échec : {e}");
        let failed = Finished::Failed(e);
        record_finished(id, failed.clone());
        emit_finished(app, id, action, &failed);
    }
}

/// Annule le compte à rebours en cours ; `by` décrit l'origine. `false` s'il n'y en avait pas.
pub fn cancel_countdown(app: &AppHandle, by: &str) -> bool {
    let Some(cd) = state().countdown.take() else { return false };
    cd.token.cancel();
    let outcome = Finished::Cancelled { by: by.to_string() };
    record_finished(cd.id, outcome.clone());
    emit_finished(app, cd.id, cd.action, &outcome);
    eprintln!("[fin de file] {} annulée ({by}).", cd.action.label());
    true
}

/// Exécute tout de suite l'action du compte à rebours en cours. `false` s'il n'y en avait pas.
pub fn run_now(app: &AppHandle) -> bool {
    let Some(cd) = state().countdown.clone() else { return false };
    cd.token.cancel();
    let app = app.clone();
    tauri::async_runtime::spawn(async move { execute(&app, cd.id, cd.action).await });
    true
}

// ── Système ───────────────────────────────────────────────────────────────────

/// `true` si Windows propose la veille prolongée (fichier d'hibernation présent et état S4 disponible).
#[cfg(windows)]
pub fn hibernate_available() -> bool {
    use windows::Win32::System::Power::{GetPwrCapabilities, SYSTEM_POWER_CAPABILITIES};
    let mut caps = SYSTEM_POWER_CAPABILITIES::default();
    // SAFETY : `caps` est une structure valide, possédée, que l'API remplit.
    let ok = unsafe { GetPwrCapabilities(&mut caps) };
    ok.as_bool() && caps.SystemS4.as_bool() && caps.HiberFilePresent.as_bool()
}

#[cfg(not(windows))]
pub fn hibernate_available() -> bool {
    false
}

#[cfg(windows)]
fn perform(action: EndAction) -> Result<(), String> {
    use windows::Win32::Foundation::BOOLEAN;
    use windows::Win32::System::Power::SetSuspendState;
    let suspend = |hibernate: bool| {
        // SAFETY : appel sans pointeur ; renvoie FALSE en cas d'échec.
        let ok = unsafe { SetSuspendState(BOOLEAN(hibernate as u8), BOOLEAN(0), BOOLEAN(0)) };
        if ok.as_bool() { Ok(()) } else { Err(std::io::Error::last_os_error().to_string()) }
    };
    match action {
        EndAction::None => Ok(()),
        EndAction::Sleep => suspend(false),
        EndAction::Hibernate => suspend(true),
        EndAction::Shutdown => {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            let status = std::process::Command::new("shutdown")
                .args(["/s", "/t", "0"])
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map_err(|e| e.to_string())?;
            if status.success() { Ok(()) } else { Err(format!("shutdown a échoué ({status})")) }
        }
    }
}

#[cfg(not(windows))]
fn perform(action: EndAction) -> Result<(), String> {
    match action {
        EndAction::None => Ok(()),
        _ => Err("Action de fin de file disponible sous Windows uniquement.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runs_unless_nothing_chosen_or_cancelled() {
        assert!(should_run(EndAction::Sleep, false));
        assert!(should_run(EndAction::Shutdown, false));
        assert!(!should_run(EndAction::Sleep, true), "lot annulé par l'utilisateur");
        assert!(!should_run(EndAction::None, false));
    }

    #[test]
    fn ids_round_trip() {
        for a in [EndAction::None, EndAction::Sleep, EndAction::Hibernate, EndAction::Shutdown] {
            assert_eq!(EndAction::parse(a.id()), Some(a));
        }
        assert_eq!(EndAction::parse("reboot"), None);
    }

    #[test]
    fn finished_history_is_bounded_and_clears_countdown() {
        {
            let mut st = state();
            st.finished.clear();
            st.countdown = Some(Countdown {
                id: 900, action: EndAction::Sleep, deadline: Instant::now(), deadline_unix: 0,
                token: CancellationToken::new(),
            });
        }
        record_finished(900, Finished::Cancelled { by: "test".into() });
        assert!(countdown().is_none(), "le compte à rebours terminé est retiré");
        assert_eq!(finished(900), Some(Finished::Cancelled { by: "test".into() }));
        for i in 0..20 {
            record_finished(1000 + i, Finished::Executed);
        }
        assert_eq!(state().finished.len(), 8);
        assert_eq!(finished(900), None);
    }
}
