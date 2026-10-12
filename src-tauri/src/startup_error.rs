// ─────────────────────────────────────────────────────────────────────────────
// startup_error.rs — erreur fatale au démarrage, affichée à l'utilisateur.
//
// L'exécutable est en `windows_subsystem = "windows"` : un panic ou un
// `eprintln!` avant la création de la fenêtre est invisible. Ici on écrit le
// message dans `startup-error.log` (dossier de config) et on l'affiche dans une
// boîte de dialogue native, puis on quitte avec le code 1.
// ─────────────────────────────────────────────────────────────────────────────

const TITLE: &str = "RenCodeX — Erreur au démarrage";

fn log_path() -> std::path::PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| std::path::PathBuf::from("."))
        .join("RenCodeX")
        .join("startup-error.log")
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
    show_dialog(&format!("{message}\n\nDétails : {}", log_path().display()));
    std::process::exit(1);
}
