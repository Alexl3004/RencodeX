// ─────────────────────────────────────────────────────────────────────────────
// appearance.rs — couleur d'accent de Windows, pour l'option « Utiliser la couleur d'accent de Windows »
// (Paramètres › Apparence › Thème). Lecture seule : rien n'est écrit dans le système.
//
// `UISettings::GetColorValue(Accent)` renvoie l'accent choisi dans Paramètres Windows › Personnalisation › Couleurs.
// L'activation WinRT exige un thread dont le COM est initialisé : les workers tokio ne le sont pas, on lit donc
// sur un thread du pool « blocking » après un `RoInitialize` (sans effet s'il est déjà fait).
// ─────────────────────────────────────────────────────────────────────────────

/// Accent système au format `#rrggbb`, ou `None` (hors Windows, ou lecture impossible : l'appelant garde alors l'accent du thème).
#[tauri::command]
pub async fn get_system_accent() -> Option<String> {
    tokio::task::spawn_blocking(read_accent).await.ok().flatten()
}

#[cfg(target_os = "windows")]
fn read_accent() -> Option<String> {
    use windows::UI::ViewManagement::{UIColorType, UISettings};
    use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};

    // S_FALSE (déjà initialisé) ou RPC_E_CHANGED_MODE : sans importance, la lecture est tentée quand même.
    unsafe {
        let _ = RoInitialize(RO_INIT_MULTITHREADED);
    }
    let c = UISettings::new().ok()?.GetColorValue(UIColorType::Accent).ok()?;
    Some(format!("#{:02x}{:02x}{:02x}", c.R, c.G, c.B))
}

#[cfg(not(target_os = "windows"))]
fn read_accent() -> Option<String> {
    None
}
