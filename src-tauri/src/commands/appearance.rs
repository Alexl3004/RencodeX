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

// ─────────────────────────────────────────────────────────────────────────────
// Repli opaque de Mica (audit design §3.8). La fenêtre est transparente (`micaDark`) : sans Mica effectif, le bureau
// se verrait à travers la barre de titre. Mica n'existe qu'à partir de Windows 11 22H2 (build 22621) ; il est aussi
// coupé par l'« Économiseur de batterie » et par Paramètres › Personnalisation › Couleurs › Effets de transparence.
// `prefers-reduced-transparency` n'est pas fiable dans WebView2 : le front pose `data-chrome="opaque"` sur <html>
// d'après ce réglage. Lecture seule ; en cas de doute (API en échec) on ne force PAS l'opacité.
// ─────────────────────────────────────────────────────────────────────────────

/// `true` si la barre de titre doit être opaque (pas de Mica effectif).
#[tauri::command]
pub async fn get_chrome_opaque() -> bool {
    tokio::task::spawn_blocking(chrome_is_opaque).await.unwrap_or(false)
}

#[cfg(target_os = "windows")]
fn chrome_is_opaque() -> bool {
    /// Premier build de Windows 11 où Mica est pris en charge par `micaDark` (22H2).
    const MICA_MIN_BUILD: u32 = 22621;
    windows_build().is_some_and(|b| b < MICA_MIN_BUILD) || battery_saver_on() || transparency_disabled()
}

#[cfg(target_os = "windows")]
fn windows_build() -> Option<u32> {
    use windows::Wdk::System::SystemServices::RtlGetVersion;
    use windows::Win32::System::SystemInformation::OSVERSIONINFOW;

    // `RtlGetVersion` (et non `GetVersionEx`) : pas de mensonge selon le manifeste de l'application.
    let mut info = OSVERSIONINFOW {
        dwOSVersionInfoSize: std::mem::size_of::<OSVERSIONINFOW>() as u32,
        ..Default::default()
    };
    let status = unsafe { RtlGetVersion(&mut info) };
    status.is_ok().then_some(info.dwBuildNumber)
}

#[cfg(target_os = "windows")]
fn battery_saver_on() -> bool {
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};

    let mut st = SYSTEM_POWER_STATUS::default();
    // SystemStatusFlag : 1 = économiseur de batterie actif.
    unsafe { GetSystemPowerStatus(&mut st) }.is_ok() && st.SystemStatusFlag == 1
}

#[cfg(target_os = "windows")]
fn transparency_disabled() -> bool {
    use std::ffi::c_void;
    use windows::core::w;
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};

    let mut data: u32 = 1; // valeur absente = effets activés (défaut de Windows)
    let mut len = std::mem::size_of::<u32>() as u32;
    let err = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"),
            w!("EnableTransparency"),
            RRF_RT_REG_DWORD,
            None,
            Some(&mut data as *mut u32 as *mut c_void),
            Some(&mut len),
        )
    };
    err.is_ok() && data == 0
}

#[cfg(not(target_os = "windows"))]
fn chrome_is_opaque() -> bool {
    false
}

// ─────────────────────────────────────────────────────────────────────────────
// Snap Layouts au survol du bouton Agrandir. La barre de titre est dessinée par le front (decorations: false) et
// la zone client est couverte par la fenêtre de WebView2 : Windows ne reçoit donc jamais le `HTMAXBUTTON` qui
// déclenche le panneau des dispositions au survol (limite connue de WebView2). Repli : le front appelle cette
// commande après un court survol du bouton, et on simule Win+Z — le raccourci Windows qui ouvre ce même panneau.
// Garde-fou : rien n'est envoyé si la fenêtre de l'app n'est pas au premier plan (la frappe irait ailleurs).
// ─────────────────────────────────────────────────────────────────────────────

/// Ouvre le panneau Snap Layouts de Windows 11 pour la fenêtre principale (Win+Z simulé). Sans effet hors Windows.
#[tauri::command]
pub fn show_snap_layouts(window: tauri::WebviewWindow) {
    #[cfg(target_os = "windows")]
    send_win_z(&window);
    #[cfg(not(target_os = "windows"))]
    let _ = window;
}

#[cfg(target_os = "windows")]
fn send_win_z(window: &tauri::WebviewWindow) {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_LWIN,
    };
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

    // Comparaison par adresse : tauri et ce crate n'utilisent pas la même version de `windows` (types HWND distincts).
    let Ok(own) = window.hwnd() else { return };
    let fg = unsafe { GetForegroundWindow() };
    if fg.0 as usize != own.0 as usize {
        return;
    }

    const VK_Z: VIRTUAL_KEY = VIRTUAL_KEY(0x5A);
    let key = |vk: VIRTUAL_KEY, up: bool| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: vk,
                wScan: 0,
                dwFlags: if up { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) },
                time: 0,
                dwExtraInfo: 0,
            },
        },
    };
    let inputs = [key(VK_LWIN, false), key(VK_Z, false), key(VK_Z, true), key(VK_LWIN, true)];
    unsafe {
        SendInput(&inputs, std::mem::size_of::<INPUT>() as i32);
    }
}
