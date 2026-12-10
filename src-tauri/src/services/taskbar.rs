// ─────────────────────────────────────────────────────────────────────────────
// taskbar.rs — boutons de miniature de la barre des tâches Windows (Thumbnail Toolbar), à la manière
// des lecteurs de musique : au survol de l'icône de l'app, sous l'aperçu, Pause / Reprendre, Passer
// au fichier suivant et Annuler l'encodage.
//
// - Le front décrit l'état voulu (`set_taskbar_controls`) : boutons visibles pendant un encodage,
//   icône Pause ↔ Lecture, « Passer » grisé quand il ne s'applique pas. Il reste l'unique source de
//   vérité : un clic ne pilote PAS FFmpeg ici, il émet `taskbar-action` et le front appelle ses propres
//   fonctions (pause, reprise, saut, annulation), comme pour un clic dans l'interface.
// - Windows n'autorise qu'un seul `ThumbBarAddButtons` par bouton de barre des tâches : les trois boutons
//   sont ajoutés une fois (masqués hors encodage), puis seulement mis à jour. Ils sont réajoutés quand
//   l'Explorateur recrée le bouton (`TaskbarButtonCreated`, ex. redémarrage d'explorer.exe).
// - Les clics arrivent en `WM_COMMAND` (THBN_CLICKED) sur la fenêtre principale : on la sous-classe.
// - Tout ce qui touche `ITaskbarList3` et la sous-classe tourne sur le thread principal (celui de la
//   fenêtre, où COM est déjà initialisé en STA) : l'état y vit dans un `thread_local`.
// - Icônes dessinées ici (pas de fichiers), claires ou sombres selon le thème de la barre des tâches,
//   redessinées quand ce thème change.
// ─────────────────────────────────────────────────────────────────────────────

use serde::Deserialize;

/// État des boutons décrit par le front.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Controls {
    /// Boutons affichés (un encodage est en cours).
    pub visible: bool,
    /// Encodage en pause : le premier bouton devient « Reprendre ».
    pub paused: bool,
    /// « Passer au fichier suivant » disponible (pas en pause, et un fichier suivant existe).
    pub can_skip: bool,
}

/// Pictogramme d'un bouton.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Glyph {
    Pause,
    Play,
    Next,
    Stop,
}

/// Description d'un bouton, indépendante de l'API Windows.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ButtonSpec {
    pub id: u32,
    pub glyph: Glyph,
    pub tip: &'static str,
    pub enabled: bool,
    pub hidden: bool,
}

pub const ID_PLAY_PAUSE: u32 = 1;
pub const ID_SKIP: u32 = 2;
pub const ID_CANCEL: u32 = 3;

/// Les trois boutons, dans l'ordre d'affichage.
pub fn button_specs(c: Controls) -> [ButtonSpec; 3] {
    let hidden = !c.visible;
    [
        ButtonSpec {
            id: ID_PLAY_PAUSE,
            glyph: if c.paused { Glyph::Play } else { Glyph::Pause },
            tip: if c.paused { "Reprendre l'encodage" } else { "Mettre en pause" },
            enabled: true,
            hidden,
        },
        ButtonSpec { id: ID_SKIP, glyph: Glyph::Next, tip: "Passer au fichier suivant", enabled: c.can_skip, hidden },
        ButtonSpec { id: ID_CANCEL, glyph: Glyph::Stop, tip: "Annuler l'encodage", enabled: true, hidden },
    ]
}

/// Action envoyée au front pour un clic sur le bouton `id`, selon l'état courant.
pub fn action_for(id: u32, c: Controls) -> Option<&'static str> {
    match id {
        ID_PLAY_PAUSE => Some(if c.paused { "resume" } else { "pause" }),
        ID_SKIP if c.can_skip => Some("skip"),
        ID_CANCEL => Some("cancel"),
        _ => None,
    }
}

/// Le point (x, y), en coordonnées unitaires [0, 1] de l'icône, est-il dans le pictogramme ?
pub fn glyph_contains(glyph: Glyph, x: f32, y: f32) -> bool {
    let rect = |x0: f32, y0: f32, x1: f32, y1: f32| x >= x0 && x <= x1 && y >= y0 && y <= y1;
    // Triangle pointant vers la droite : base verticale en x = bx (de y0 à y1), pointe en (tx, milieu).
    let tri = |bx: f32, y0: f32, y1: f32, tx: f32| {
        if x < bx || x > tx {
            return false;
        }
        let half = (y1 - y0) / 2.0 * (1.0 - (x - bx) / (tx - bx));
        let mid = (y0 + y1) / 2.0;
        (y - mid).abs() <= half
    };
    match glyph {
        Glyph::Pause => rect(0.24, 0.18, 0.41, 0.82) || rect(0.59, 0.18, 0.76, 0.82),
        Glyph::Play => tri(0.28, 0.16, 0.84, 0.84),
        Glyph::Next => tri(0.18, 0.18, 0.82, 0.66) || rect(0.68, 0.18, 0.82, 0.82),
        Glyph::Stop => {
            // Carré aux coins arrondis.
            const A: f32 = 0.22;
            const B: f32 = 0.78;
            const R: f32 = 0.08;
            if !rect(A, A, B, B) {
                return false;
            }
            let cx = x.clamp(A + R, B - R);
            let cy = y.clamp(A + R, B - R);
            (x - cx).powi(2) + (y - cy).powi(2) <= R * R
        }
    }
}

/// Couverture (0–255) de chaque pixel d'une icône carrée de `size` px, lignes de haut en bas.
/// Suréchantillonnage 4×4 pour des bords lissés.
pub fn glyph_coverage(glyph: Glyph, size: usize) -> Vec<u8> {
    const SS: usize = 4;
    let mut out = Vec::with_capacity(size * size);
    for py in 0..size {
        for px in 0..size {
            let mut hits = 0usize;
            for sy in 0..SS {
                for sx in 0..SS {
                    let x = (px as f32 + (sx as f32 + 0.5) / SS as f32) / size as f32;
                    let y = (py as f32 + (sy as f32 + 0.5) / SS as f32) / size as f32;
                    if glyph_contains(glyph, x, y) {
                        hits += 1;
                    }
                }
            }
            out.push((hits * 255 / (SS * SS)) as u8);
        }
    }
    out
}

#[cfg(target_os = "windows")]
pub use win::{install, set_controls};

#[cfg(not(target_os = "windows"))]
pub fn install(_app: &tauri::AppHandle) {}

#[cfg(not(target_os = "windows"))]
pub fn set_controls(_app: &tauri::AppHandle, _c: Controls) {}

#[cfg(target_os = "windows")]
mod win {
    use super::{action_for, button_specs, glyph_coverage, Controls, Glyph};
    use std::cell::RefCell;
    use std::ffi::c_void;
    use std::sync::{Mutex, OnceLock};
    use tauri::{AppHandle, Emitter, Manager};
    use windows::core::w;
    use windows::Win32::Foundation::{BOOL, HANDLE, HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        CreateBitmap, CreateDIBSection, DeleteObject, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HDC,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
    use windows::Win32::UI::Shell::{
        DefSubclassProc, ITaskbarList3, RemoveWindowSubclass, SetWindowSubclass, TaskbarList, THBF_DISABLED,
        THBF_ENABLED, THBF_HIDDEN, THB_FLAGS, THB_ICON, THB_TOOLTIP, THUMBBUTTON,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateIconIndirect, DestroyIcon, GetSystemMetrics, RegisterWindowMessageW, HICON, ICONINFO, SM_CXSMICON,
        WM_COMMAND, WM_NCDESTROY, WM_SETTINGCHANGE,
    };

    /// Notification d'un clic sur un bouton de miniature (HIWORD du wParam de WM_COMMAND).
    const THBN_CLICKED: u32 = 0x1800;
    /// Identifiant de notre sous-classe sur la fenêtre principale.
    const SUBCLASS_ID: usize = 0x5243_5842; // « RCXB »

    static APP: OnceLock<AppHandle> = OnceLock::new();
    /// Dernier état voulu par le front : lu aussi par la procédure de fenêtre (action d'un clic).
    static CONTROLS: Mutex<Controls> = Mutex::new(Controls { visible: false, paused: false, can_skip: false });
    /// Message enregistré « TaskbarButtonCreated » (0 = pas encore enregistré).
    static TASKBAR_CREATED: OnceLock<u32> = OnceLock::new();

    struct Icons {
        light: bool,
        size: i32,
        pause: HICON,
        play: HICON,
        next: HICON,
        stop: HICON,
    }

    impl Icons {
        fn get(&self, g: Glyph) -> HICON {
            match g {
                Glyph::Pause => self.pause,
                Glyph::Play => self.play,
                Glyph::Next => self.next,
                Glyph::Stop => self.stop,
            }
        }
    }

    impl Drop for Icons {
        fn drop(&mut self) {
            for h in [self.pause, self.play, self.next, self.stop] {
                if !h.is_invalid() {
                    let _ = unsafe { DestroyIcon(h) };
                }
            }
        }
    }

    struct Taskbar {
        hwnd: HWND,
        list: Option<ITaskbarList3>,
        /// `ThumbBarAddButtons` a réussi pour le bouton de barre des tâches actuel.
        added: bool,
        icons: Option<Icons>,
    }

    thread_local! {
        static TB: RefCell<Option<Taskbar>> = const { RefCell::new(None) };
    }

    fn controls() -> Controls {
        *CONTROLS.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Installe la sous-classe sur la fenêtre principale. À appeler depuis `setup` (thread principal).
    pub fn install(app: &AppHandle) {
        let _ = APP.set(app.clone());
        let Some(window) = app.get_webview_window("main") else { return };
        // tauri et ce crate n'utilisent pas la même version de `windows` : on repasse par l'adresse.
        let Ok(raw) = window.hwnd() else { return };
        // Cast gardé : même type aujourd'hui, mais il redevient nécessaire si les deux versions divergent.
        #[allow(clippy::unnecessary_cast)]
        let hwnd = HWND(raw.0 as *mut c_void);

        let msg = *TASKBAR_CREATED.get_or_init(|| unsafe { RegisterWindowMessageW(w!("TaskbarButtonCreated")) });
        if msg == 0 {
            return;
        }
        if !unsafe { SetWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID, 0) }.as_bool() {
            eprintln!("[taskbar] sous-classe de la fenêtre impossible : boutons de miniature indisponibles");
            return;
        }
        TB.with(|tb| *tb.borrow_mut() = Some(Taskbar { hwnd, list: None, added: false, icons: None }));
        // La fenêtre est créée cachée : le bouton de barre des tâches n'existe sans doute pas encore,
        // l'ajout se fera à la réception de `TaskbarButtonCreated`. On tente quand même.
        apply();
    }

    /// Enregistre l'état voulu et met les boutons à jour (sur le thread principal).
    pub fn set_controls(app: &AppHandle, c: Controls) {
        {
            let mut cur = CONTROLS.lock().unwrap_or_else(|e| e.into_inner());
            if *cur == c {
                return;
            }
            *cur = c;
        }
        let _ = app.run_on_main_thread(apply);
    }

    /// Applique l'état courant aux boutons. Thread principal uniquement.
    fn apply() {
        TB.with(|cell| {
            // Réentrance possible (un appel inter-processus peut traiter des messages entrants) : on ignore.
            let Ok(mut guard) = cell.try_borrow_mut() else { return };
            let Some(tb) = guard.as_mut() else { return };
            if let Err(e) = apply_to(tb) {
                // Échec attendu tant que le bouton de barre des tâches n'existe pas : silencieux.
                if tb.added {
                    eprintln!("[taskbar] mise à jour des boutons impossible : {e}");
                }
            }
        });
    }

    fn apply_to(tb: &mut Taskbar) -> windows::core::Result<()> {
        if tb.list.is_none() {
            let list: ITaskbarList3 = unsafe { CoCreateInstance(&TaskbarList, None, CLSCTX_INPROC_SERVER)? };
            unsafe { list.HrInit()? };
            tb.list = Some(list);
        }

        let light = taskbar_uses_light_theme();
        let size = unsafe { GetSystemMetrics(SM_CXSMICON) }.clamp(16, 64);
        let stale = tb.icons.as_ref().is_none_or(|i| i.light != light || i.size != size);
        // Les anciennes icônes restent vivantes jusqu'à ce que les boutons pointent sur les nouvelles.
        let previous = if stale { tb.icons.replace(make_icons(light, size)?) } else { None };

        let (Some(list), Some(icons)) = (tb.list.as_ref(), tb.icons.as_ref()) else { return Ok(()) };
        let buttons = button_specs(controls()).map(|s| {
            let mut tip = [0u16; 260];
            for (dst, src) in tip.iter_mut().zip(s.tip.encode_utf16().take(259)) {
                *dst = src;
            }
            let mut flags = if s.enabled { THBF_ENABLED } else { THBF_DISABLED };
            if s.hidden {
                flags |= THBF_HIDDEN;
            }
            THUMBBUTTON {
                dwMask: THB_ICON | THB_TOOLTIP | THB_FLAGS,
                iId: s.id,
                iBitmap: 0,
                hIcon: icons.get(s.glyph),
                szTip: tip,
                dwFlags: flags,
            }
        });

        let res = unsafe {
            if tb.added {
                list.ThumbBarUpdateButtons(tb.hwnd, &buttons)
            } else {
                list.ThumbBarAddButtons(tb.hwnd, &buttons)
            }
        };
        if res.is_ok() {
            tb.added = true;
        }
        drop(previous);
        res
    }

    unsafe extern "system" fn subclass_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _id: usize,
        _data: usize,
    ) -> LRESULT {
        if Some(&msg) == TASKBAR_CREATED.get() {
            // Nouveau bouton de barre des tâches (premier affichage, ou Explorateur redémarré).
            TB.with(|cell| {
                if let Ok(mut g) = cell.try_borrow_mut() {
                    if let Some(tb) = g.as_mut() {
                        tb.added = false;
                    }
                }
            });
            apply();
        } else if msg == WM_COMMAND && ((wparam.0 >> 16) & 0xFFFF) as u32 == THBN_CLICKED {
            let id = (wparam.0 & 0xFFFF) as u32;
            if let (Some(action), Some(app)) = (action_for(id, controls()), APP.get()) {
                let _ = app.emit("taskbar-action", action);
            }
            return LRESULT(0);
        } else if msg == WM_SETTINGCHANGE {
            // Thème clair / sombre de Windows changé : `apply` redessine les icônes si besoin.
            apply();
        } else if msg == WM_NCDESTROY {
            let _ = RemoveWindowSubclass(hwnd, Some(subclass_proc), SUBCLASS_ID);
            TB.with(|cell| {
                if let Ok(mut g) = cell.try_borrow_mut() {
                    *g = None;
                }
            });
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    /// Thème de la barre des tâches (et de ses aperçus) : clair si `SystemUsesLightTheme` = 1.
    fn taskbar_uses_light_theme() -> bool {
        let mut data: u32 = 0; // valeur absente : barre sombre
        let mut len = std::mem::size_of::<u32>() as u32;
        let err = unsafe {
            RegGetValueW(
                HKEY_CURRENT_USER,
                w!(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"),
                w!("SystemUsesLightTheme"),
                RRF_RT_REG_DWORD,
                None,
                Some(&mut data as *mut u32 as *mut c_void),
                Some(&mut len),
            )
        };
        err.is_ok() && data == 1
    }

    fn make_icons(light: bool, size: i32) -> windows::core::Result<Icons> {
        // Pictogramme sombre sur barre claire, clair sur barre sombre (couleurs du texte de la barre des tâches).
        let rgb: (u8, u8, u8) = if light { (0x1C, 0x1C, 0x1C) } else { (0xFF, 0xFF, 0xFF) };
        let mut icons =
            Icons { light, size, pause: HICON::default(), play: HICON::default(), next: HICON::default(), stop: HICON::default() };
        icons.pause = make_icon(Glyph::Pause, size, rgb)?;
        icons.play = make_icon(Glyph::Play, size, rgb)?;
        icons.next = make_icon(Glyph::Next, size, rgb)?;
        icons.stop = make_icon(Glyph::Stop, size, rgb)?;
        Ok(icons)
    }

    fn make_icon(glyph: Glyph, size: i32, (r, g, b): (u8, u8, u8)) -> windows::core::Result<HICON> {
        let coverage = glyph_coverage(glyph, size as usize);
        let info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: size,
                biHeight: -size, // lignes de haut en bas
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        unsafe {
            let mut bits: *mut c_void = std::ptr::null_mut();
            let color = CreateDIBSection(HDC::default(), &info, DIB_RGB_COLORS, &mut bits, HANDLE::default(), 0)?;
            if bits.is_null() {
                let _ = DeleteObject(color);
                return Err(windows::core::Error::from_win32());
            }
            // BGRA non prémultiplié, comme dans un fichier .ico.
            let px = std::slice::from_raw_parts_mut(bits as *mut u32, coverage.len());
            for (dst, &a) in px.iter_mut().zip(coverage.iter()) {
                *dst = (u32::from(a) << 24) | (u32::from(r) << 16) | (u32::from(g) << 8) | u32::from(b);
            }
            // Masque ignoré (couche alpha présente), mais exigé par CreateIconIndirect.
            let mask = CreateBitmap(size, size, 1, 1, None);
            let icon = CreateIconIndirect(&ICONINFO {
                fIcon: BOOL::from(true),
                xHotspot: 0,
                yHotspot: 0,
                hbmMask: mask,
                hbmColor: color,
            });
            let _ = DeleteObject(color);
            let _ = DeleteObject(mask);
            icon
        }
    }
}
