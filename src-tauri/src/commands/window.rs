// ─────────────────────────────────────────────────────────────────────────────
// window.rs — couleur de la barre de titre Windows.
//
// Applique la couleur de fond du thème à la barre de titre native (DWM).
// Fonctionne sous Windows 11 (build 22000+). Sous Windows 10 l'appel est refusé
// par le système : le front l'ignore et garde le mode clair/sombre standard.
// Sur les autres plateformes, la commande ne fait rien.
// ─────────────────────────────────────────────────────────────────────────────

/// Convertit "#rrggbb" en COLORREF Windows (0x00BBGGRR).
#[allow(dead_code)]
fn hex_to_colorref(hex: &str) -> Option<u32> {
    let h = hex.trim().trim_start_matches('#');
    if h.len() != 6 {
        return None;
    }
    let r = u32::from_str_radix(&h[0..2], 16).ok()?;
    let g = u32::from_str_radix(&h[2..4], 16).ok()?;
    let b = u32::from_str_radix(&h[4..6], 16).ok()?;
    Some((b << 16) | (g << 8) | r)
}

#[cfg(target_os = "windows")]
#[link(name = "dwmapi")]
extern "system" {
    fn DwmSetWindowAttribute(
        hwnd: isize,
        attribute: u32,
        value: *const std::ffi::c_void,
        size: u32,
    ) -> i32;
}

/// Colore la barre de titre : `bg` = fond (et bordure), `fg` = texte et boutons.
#[tauri::command]
pub fn set_titlebar_color(
    window: tauri::WebviewWindow,
    bg: String,
    fg: String,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        const DWMWA_BORDER_COLOR: u32 = 34;
        const DWMWA_CAPTION_COLOR: u32 = 35;
        const DWMWA_TEXT_COLOR: u32 = 36;

        let bg = hex_to_colorref(&bg).ok_or("couleur de fond invalide")?;
        let fg = hex_to_colorref(&fg).ok_or("couleur de texte invalide")?;
        let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as isize;

        let set = |attr: u32, color: u32| -> i32 {
            unsafe {
                DwmSetWindowAttribute(
                    hwnd,
                    attr,
                    &color as *const u32 as *const std::ffi::c_void,
                    std::mem::size_of::<u32>() as u32,
                )
            }
        };

        let hr = set(DWMWA_CAPTION_COLOR, bg);
        set(DWMWA_BORDER_COLOR, bg);
        set(DWMWA_TEXT_COLOR, fg);
        if hr != 0 {
            return Err(format!("DwmSetWindowAttribute a échoué (HRESULT {hr:#x})"));
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (window, bg, fg);
    }
    Ok(())
}
