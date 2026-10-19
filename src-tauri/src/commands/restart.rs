// ─────────────────────────────────────────────────────────────────────────────
// restart.rs — redémarrage fiable de l'application (import / réinitialisation).
//
// `relaunch()` du plugin process lance le nouveau processus puis quitte
// aussitôt l'ancien, qui tient encore la base SQLite et le dossier WebView2.
// Le nouveau processus pouvait alors échouer silencieusement au démarrage
// (panic dans `db::init`, exécutable en `windows_subsystem = "windows"`).
//
// Ici : on sauvegarde l'état de la fenêtre, on ferme proprement la base, puis
// on lance un script détaché qui relance l'exe après ~2 s, et on quitte.
// ─────────────────────────────────────────────────────────────────────────────

#[tauri::command]
pub async fn restart_app(app: tauri::AppHandle) -> Result<(), String> {
    {
        use tauri_plugin_window_state::{AppHandleExt, StateFlags};
        let _ = app.save_window_state(StateFlags::all() & !StateFlags::VISIBLE & !StateFlags::DECORATIONS);
    }

    crate::db::close().await;

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const DETACHED_PROCESS: u32 = 0x0000_0008;

        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        std::process::Command::new("cmd")
            .raw_arg(format!(
                "/C ping -n 3 127.0.0.1 >nul & start \"\" \"{}\"",
                exe.display()
            ))
            .creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS)
            .spawn()
            .map_err(|e| format!("Impossible de planifier le redémarrage : {e}"))?;
        app.exit(0);
        Ok(())
    }

    #[cfg(not(target_os = "windows"))]
    {
        app.restart();
    }
}
