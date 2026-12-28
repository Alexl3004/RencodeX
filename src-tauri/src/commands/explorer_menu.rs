// explorer_menu.rs — intégration au clic droit de l'Explorateur Windows.
//
// 1. Fichiers reçus au lancement : « Ouvrir avec RenCodeX » lance l'exe avec le chemin en argument. Le premier
//    lancement garde ses chemins dans une file ; les suivants (une instance par fichier sélectionné) sont
//    redirigés vers la fenêtre ouverte par `tauri-plugin-single-instance`, qui ajoute leurs chemins à la même
//    file et prévient le front (`launch-paths-pending`). Le front vide la file (`take_launch_paths`) : rien n'est
//    perdu si l'évènement part avant que le front n'écoute, et rien n'est ajouté deux fois.
// 2. Entrées du menu : clés sous HKCU\Software\Classes (aucun droit administrateur). Activées depuis
//    Paramètres ; le choix est mémorisé par un fichier témoin dans %APPDATA%\RenCodeX, et les clés sont
//    réécrites à chaque lancement (chemin de l'exe à jour après une mise à jour ou un déplacement). La
//    désinstallation NSIS les retire (src-tauri/windows/hooks.nsh).

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};

/// Extensions proposées au clic droit : même liste que `VIDEO_EXTENSIONS` (src/lib/fileTable/videoFormats.ts), vérifié par videoFormats.test.ts.
pub const VIDEO_EXTENSIONS: [&str; 13] = [
    "mp4", "mkv", "avi", "mov", "flv", "m4v", "webm", "ts", "m2ts", "mts", "wmv", "mpg", "mpeg",
];

const VERB: &str = "RenCodeX";
const FILE_LABEL: &str = "Ouvrir avec RenCodeX";
const DIR_LABEL: &str = "Ajouter à RenCodeX";
const FLAG_FILE: &str = "explorer_menu.flag";

static PENDING: Mutex<Vec<String>> = Mutex::new(Vec::new());

// ── Fichiers reçus au lancement ─────────────────────────────────────────────

/// Chemins existants passés en argument (le 1er argument est l'exe ; les options `-x` sont ignorées).
/// Un chemin relatif est résolu depuis `cwd` (dossier de travail de l'instance qui l'a reçu).
pub fn paths_from_args<I: IntoIterator<Item = String>>(args: I, cwd: &Path) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .map(|a| {
            let p = PathBuf::from(&a);
            if p.is_absolute() { p } else { cwd.join(p) }
        })
        .filter(|p| p.exists())
        .map(|p| p.to_string_lossy().into_owned())
        .collect()
}

fn queue(paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    let mut q = PENDING.lock().unwrap_or_else(|e| e.into_inner());
    for p in paths {
        if !q.contains(&p) {
            q.push(p);
        }
    }
}

/// Premier lancement : garde les chemins reçus en argument jusqu'à ce que le front les réclame.
pub fn queue_startup_args() {
    let cwd = std::env::current_dir().unwrap_or_default();
    queue(paths_from_args(std::env::args(), &cwd));
}

/// Lancement suivant (redirigé par l'instance unique) : file d'attente, fenêtre ramenée au premier plan, front prévenu.
pub fn on_second_instance(app: &AppHandle, argv: Vec<String>, cwd: String) {
    queue(paths_from_args(argv, Path::new(&cwd)));
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
    let _ = app.emit("launch-paths-pending", ());
}

/// Vide la file des chemins reçus par le clic droit de l'Explorateur.
#[tauri::command]
pub fn take_launch_paths() -> Vec<String> {
    std::mem::take(&mut *PENDING.lock().unwrap_or_else(|e| e.into_inner()))
}

// ── Entrées du menu de l'Explorateur ────────────────────────────────────────

fn flag_path() -> PathBuf {
    crate::utils::config_dir().join(FLAG_FILE)
}

/// Clés `…\shell\RenCodeX` (une par extension, plus les dossiers) et leur libellé, relatives à HKCU.
fn verb_keys() -> Vec<(String, &'static str)> {
    let mut keys: Vec<(String, &'static str)> = VIDEO_EXTENSIONS
        .iter()
        .map(|ext| (format!(r"Software\Classes\SystemFileAssociations\.{ext}\shell\{VERB}"), FILE_LABEL))
        .collect();
    keys.push((format!(r"Software\Classes\Directory\shell\{VERB}"), DIR_LABEL));
    keys
}

#[cfg(target_os = "windows")]
mod reg {
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::Foundation::ERROR_FILE_NOT_FOUND;
    use windows::Win32::System::Registry::{RegDeleteTreeW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};
    use windows::Win32::UI::Shell::{SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST};

    /// Écrit une valeur texte (crée la clé au besoin). `name` vide = valeur par défaut.
    pub fn set_str(key: &str, name: &str, value: &str) -> Result<(), String> {
        let data: Vec<u16> = value.encode_utf16().chain(std::iter::once(0)).collect();
        let name_h = HSTRING::from(name);
        let name_p = if name.is_empty() { PCWSTR::null() } else { PCWSTR(name_h.as_ptr()) };
        let err = unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                &HSTRING::from(key),
                name_p,
                REG_SZ.0,
                Some(data.as_ptr() as *const _),
                (data.len() * 2) as u32,
            )
        };
        err.ok().map_err(|e| format!("Registre ({key}) : {e}"))
    }

    /// Supprime une clé et ses sous-clés ; absente = déjà fait.
    pub fn delete_tree(key: &str) -> Result<(), String> {
        let err = unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, &HSTRING::from(key)) };
        if err.is_ok() || err == ERROR_FILE_NOT_FOUND {
            Ok(())
        } else {
            Err(format!("Registre ({key}) : {}", err.to_hresult().message()))
        }
    }

    /// Prévient l'Explorateur que les associations ont changé.
    pub fn notify_shell() {
        unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
    }
}

#[cfg(target_os = "windows")]
fn write_keys() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| format!("Chemin de l'application introuvable : {e}"))?;
    let exe = exe.to_string_lossy();
    let command = format!("\"{exe}\" \"%1\"");
    let icon = format!("\"{exe}\",0");
    for (key, label) in verb_keys() {
        reg::set_str(&key, "", label)?;
        reg::set_str(&key, "Icon", &icon)?;
        // Sans « Player », Windows masque l'entrée au-delà de 15 éléments sélectionnés.
        reg::set_str(&key, "MultiSelectModel", "Player")?;
        reg::set_str(&format!(r"{key}\command"), "", &command)?;
    }
    reg::notify_shell();
    Ok(())
}

#[cfg(target_os = "windows")]
fn delete_keys() -> Result<(), String> {
    for (key, _) in verb_keys() {
        reg::delete_tree(&key)?;
    }
    reg::notify_shell();
    Ok(())
}

#[cfg(not(target_os = "windows"))]
fn write_keys() -> Result<(), String> {
    Err("Disponible sous Windows uniquement".into())
}

#[cfg(not(target_os = "windows"))]
fn delete_keys() -> Result<(), String> {
    Ok(())
}

/// Entrées présentes dans le menu de l'Explorateur (choix mémorisé).
#[tauri::command]
pub fn get_explorer_menu() -> bool {
    flag_path().exists()
}

/// Ajoute ou retire « Ouvrir avec RenCodeX » (vidéos) et « Ajouter à RenCodeX » (dossiers).
#[tauri::command]
pub fn set_explorer_menu(enabled: bool) -> Result<(), String> {
    let flag = flag_path();
    if enabled {
        write_keys()?;
        if let Some(dir) = flag.parent() {
            std::fs::create_dir_all(dir).map_err(|e| format!("Dossier de configuration : {e}"))?;
        }
        std::fs::write(&flag, b"1").map_err(|e| format!("Enregistrement du choix : {e}"))?;
    } else {
        // Choix retiré d'abord : si le registre résiste, les clés ne seront pas réécrites au prochain lancement.
        if flag.exists() {
            std::fs::remove_file(&flag).map_err(|e| format!("Enregistrement du choix : {e}"))?;
        }
        delete_keys()?;
    }
    Ok(())
}

/// Au démarrage : réécrit les clés si l'option est active (chemin de l'exe à jour, clés retirées par un tiers).
pub fn refresh_on_startup() {
    if get_explorer_menu() {
        if let Err(e) = write_keys() {
            eprintln!("[explorer-menu] {e}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ignores_exe_flags_and_missing_paths() {
        let dir = std::env::temp_dir();
        let file = dir.join("rencodex_explorer_menu_test.mkv");
        std::fs::write(&file, b"").unwrap();
        let args = vec![
            "rencodex.exe".to_string(),
            "--flag".to_string(),
            file.to_string_lossy().into_owned(),
            dir.join("absent.mkv").to_string_lossy().into_owned(),
        ];
        let got = paths_from_args(args, &dir);
        std::fs::remove_file(&file).ok();
        assert_eq!(got, vec![file.to_string_lossy().into_owned()]);
    }

    #[test]
    fn resolves_relative_paths_from_cwd() {
        let dir = std::env::temp_dir();
        let file = dir.join("rencodex_explorer_menu_rel.mp4");
        std::fs::write(&file, b"").unwrap();
        let got = paths_from_args(vec!["x.exe".into(), "rencodex_explorer_menu_rel.mp4".into()], &dir);
        std::fs::remove_file(&file).ok();
        assert_eq!(got, vec![file.to_string_lossy().into_owned()]);
    }

    #[test]
    fn one_key_per_extension_plus_folders() {
        let keys = verb_keys();
        assert_eq!(keys.len(), VIDEO_EXTENSIONS.len() + 1);
        assert!(keys.iter().any(|(k, l)| k.ends_with(r"Directory\shell\RenCodeX") && *l == DIR_LABEL));
    }
}
