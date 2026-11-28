//! Commandes Tauri de l'action de fin de file (voir `services::end_action`).

use crate::services::end_action::{self, EndAction};
use tauri::AppHandle;

#[derive(serde::Serialize)]
pub struct CountdownInfo {
    pub id: u64,
    pub action: EndAction,
    pub label: &'static str,
    pub remaining_secs: u64,
}

#[derive(serde::Serialize)]
pub struct EndActionInfo {
    pub action: EndAction,
    pub label: &'static str,
    pub hibernate_available: bool,
    pub countdown: Option<CountdownInfo>,
}

/// État complet : choix du lot, veille prolongée disponible, compte à rebours en cours.
#[tauri::command]
pub fn get_end_action() -> EndActionInfo {
    let action = end_action::choice();
    EndActionInfo {
        action,
        label: action.label(),
        hibernate_available: end_action::hibernate_available(),
        countdown: end_action::countdown().map(|c| CountdownInfo {
            id: c.id,
            action: c.action,
            label: c.action.label(),
            remaining_secs: c.remaining_secs(),
        }),
    }
}

#[tauri::command]
pub fn set_end_action(app: AppHandle, action: String) -> Result<(), String> {
    let action = EndAction::parse(&action).ok_or_else(|| format!("Action inconnue : « {action} »"))?;
    end_action::set_choice(&app, action)
}

/// Annule le compte à rebours depuis l'application. `false` s'il n'y en avait pas.
#[tauri::command]
pub fn cancel_end_action(app: AppHandle) -> bool {
    end_action::cancel_countdown(&app, "l'application")
}

/// Exécute l'action sans attendre la fin du compte à rebours.
#[tauri::command]
pub fn run_end_action_now(app: AppHandle) -> bool {
    end_action::run_now(&app)
}
