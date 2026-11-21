// taskbar.rs — commande des boutons de miniature de la barre des tâches (voir services/taskbar.rs).

use crate::services::taskbar::{self, Controls};

/// Met à jour Pause / Reprendre, Passer et Annuler sous l'aperçu de l'app dans la barre des tâches.
/// Les clics reviennent au front par l'événement `taskbar-action` ("pause" | "resume" | "skip" | "cancel").
#[tauri::command]
pub fn set_taskbar_controls(app: tauri::AppHandle, controls: Controls) {
    taskbar::set_controls(&app, controls);
}
