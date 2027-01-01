// ─────────────────────────────────────────────────────────────────────────────
// startup_error.rs — erreur fatale au démarrage, affichée à l'utilisateur.
//
// L'exécutable est en `windows_subsystem = "windows"` : un panic ou un
// `eprintln!` avant la création de la fenêtre est invisible. Ici on écrit le
// message dans `startup-error.log` (dossier de config) et on l'affiche dans une
// boîte de dialogue native, puis on quitte avec le code 1.
// ─────────────────────────────────────────────────────────────────────────────

const TITLE: &str = "RenCodeX — Erreur au démarrage";

/// L'app ne démarre pas : elle ne peut pas se mettre à jour seule, il faut dire où trouver une version qui marche.
const REPAIR: &str = "Si le problème continue, installez la dernière version par-dessus celle-ci :\n\
    https://github.com/Alexl3004/RencodeX/releases/latest";

fn dialog_text(message: &str, log: &std::path::Path) -> String {
    format!("{message}\n\n{REPAIR}\n\nDétails : {}", log.display())
}

fn log_path() -> std::path::PathBuf {
    crate::utils::config_dir().join("startup-error.log")
}

fn write_log(message: &str) {
    let path = log_path();
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let line = format!("[{}] {}\n", chrono::Local::now().format("%Y-%m-%d %H:%M:%S"), message);
    let _ = std::fs::write(path, line);
}

#[cfg(target_os = "windows")]
fn show_dialog(text: &str) {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};

    let wide = |s: &str| -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() };
    let text = wide(text);
    let title = wide(TITLE);
    unsafe {
        MessageBoxW(
            HWND::default(),
            PCWSTR(text.as_ptr()),
            PCWSTR(title.as_ptr()),
            MB_OK | MB_ICONERROR,
        );
    }
}

#[cfg(not(target_os = "windows"))]
fn show_dialog(text: &str) {
    eprintln!("{TITLE}\n{text}");
}

/// Journalise, affiche la boîte de dialogue puis termine le processus.
pub fn fatal(message: &str) -> ! {
    eprintln!("[startup] {message}");
    write_log(message);
    show_dialog(&dialog_text(message, &log_path()));
    std::process::exit(1);
}

#[cfg(test)]
mod tests {
    #[test]
    fn dialog_says_where_to_get_a_working_version() {
        let text = super::dialog_text("Panne", std::path::Path::new("startup-error.log"));
        assert!(text.starts_with("Panne\n\n"));
        assert!(text.contains("https://github.com/Alexl3004/RencodeX/releases/latest"));
        assert!(text.ends_with("Détails : startup-error.log"));
    }
}
