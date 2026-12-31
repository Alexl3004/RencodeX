//! Action sur le fichier SOURCE une fois la sortie vérifiée OK (Windows-only, comme le reste).
//!
//! Trois actions, choisies dans Encodage › Vérification :
//!   - `keep`  : rien (défaut = comportement historique, la source n'est pas touchée) ;
//!   - `move`  : la source est déplacée vers un dossier configurable (défaut `_originals`) ;
//!   - `trash` : la source part à la corbeille Windows (pas de suppression définitive voulue).
//!
//! Règle de sûreté centrale : l'action n'a lieu QUE si la vérification est activée ET que son
//! rapport est `Ok`. Vérification désactivée, absente, en avertissement ou en échec → la source
//! reste en place. On ne détruit jamais l'original sur la foi d'un fichier qu'on n'a pas contrôlé.
//! Garde-fous supplémentaires : source et sortie identiques, sortie absente ou vide → rien.
//!
//! Ce module sépare :
//!   - la DÉCISION (`plan`) : fonction pure, testable sans disque ;
//!   - l'EXÉCUTION (`run`) : touche au disque, mais la corbeille est injectée (`trasher`) pour que
//!     les tests n'envoient rien à la vraie corbeille de la machine.
//!
//! Un échec (fichier verrouillé, droits, disque plein…) ne fait jamais échouer l'encodage : la
//! sortie est déjà bonne, la source reste intacte et l'utilisateur est prévenu.

use std::io;
use std::path::{Path, PathBuf};

use crate::models::{SourceActionResult, VerifyStatus};

/// Dossier de déplacement par défaut (relatif : créé à côté de la source).
pub const DEFAULT_MOVE_DIR: &str = "_originals";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SourceAction {
    Keep,
    Move,
    Trash,
}

impl SourceAction {
    /// Valeur inconnue ou vide → `Keep` : un job ancien / corrompu garde le comportement historique.
    pub fn parse(raw: &str) -> Self {
        match raw {
            "move" => Self::Move,
            "trash" => Self::Trash,
            _ => Self::Keep,
        }
    }

    /// Identifiant exposé au front (`SourceActionResult::action`).
    pub fn id(self) -> &'static str {
        match self {
            Self::Keep => "keep",
            Self::Move => "move",
            Self::Trash => "trash",
        }
    }
}

/// Décision prise pour un fichier.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Plan {
    /// Rien à faire, rien à dire (action `keep`, ou vérification désactivée : l'interface le
    /// signale déjà dans les réglages, inutile de le répéter à chaque fichier).
    Nothing,
    /// Action configurée mais NON exécutée : la source reste en place. `String` = la raison.
    Kept(SourceAction, String),
    /// Toutes les conditions sont réunies : exécuter l'action.
    Run(SourceAction),
}

/// Décide quoi faire de la source. Fonction pure.
///
/// * `verify` : statut du rapport (`None` = pas de rapport : tâche avortée…) ;
/// * `same_file` : source et sortie désignent le même fichier ;
/// * `output_has_data` : la sortie existe, est un fichier et n'est pas vide.
pub fn plan(
    action: &str,
    verify_enabled: bool,
    verify: Option<VerifyStatus>,
    same_file: bool,
    output_has_data: bool,
) -> Plan {
    let action = SourceAction::parse(action);
    if action == SourceAction::Keep || !verify_enabled {
        return Plan::Nothing;
    }
    match verify {
        None => return Plan::Kept(action, "la vérification n'a pas pu être menée".into()),
        Some(VerifyStatus::Ok) => {}
        Some(VerifyStatus::Warning) => {
            return Plan::Kept(action, "la vérification est en avertissement".into())
        }
        Some(VerifyStatus::Failed) => {
            return Plan::Kept(action, "la vérification a échoué".into())
        }
    }
    if same_file {
        return Plan::Kept(action, "la source et la sortie sont le même fichier".into());
    }
    if !output_has_data {
        return Plan::Kept(action, "la sortie est introuvable ou vide".into());
    }
    Plan::Run(action)
}

/// Neutralise une décision `Run` quand l'utilisateur a annulé / ignoré le fichier PENDANT les
/// contrôles qui suivent l'encodage (VMAF/SSIM, volume audio…). Un contrôle interrompu n'a pas
/// abouti : le rapport (`Ok` par défaut, faute de critère) ne prouve rien, la source reste donc
/// en place. Les autres décisions (`Nothing`, `Kept`) passent inchangées. Fonction pure.
pub fn hold_if_interrupted(plan: Plan, interrupted: bool) -> Plan {
    match plan {
        Plan::Run(action) if interrupted => Plan::Kept(
            action,
            "l'encodage a été annulé ou ignoré pendant les contrôles".into(),
        ),
        other => other,
    }
}

/// Résultat « non exécutée » : la source reste en place.
pub fn kept(action: SourceAction, name: &str, reason: &str) -> SourceActionResult {
    SourceActionResult {
        action: action.id().into(),
        outcome: "kept".into(),
        target: None,
        message: format!("{name} : source conservée ({reason})."),
    }
}

/// Résultat « tentée mais impossible » : la source reste en place.
pub fn failed(action: SourceAction, name: &str, why: &str) -> SourceActionResult {
    let what = match action {
        SourceAction::Trash => "mise à la corbeille",
        _ => "déplacement",
    };
    SourceActionResult {
        action: action.id().into(),
        outcome: "failed".into(),
        target: None,
        message: format!("{name} : {what} de la source impossible, source conservée ({why})."),
    }
}

/// Dossier de déplacement effectif. Fonction pure.
///
/// Vide → `_originals`. Les guillemets autour sont retirés (« Copier le chemin » de l'Explorateur
/// en ajoute). Chemin relatif → à l'intérieur du dossier de la source ; absolu → tel quel.
pub fn resolve_move_dir(source: &Path, configured: &str) -> PathBuf {
    let raw = configured.trim().trim_matches('"').trim();
    let raw = if raw.is_empty() { DEFAULT_MOVE_DIR } else { raw };
    let p = Path::new(raw);
    if p.is_absolute() {
        p.to_path_buf()
    } else {
        source.parent().unwrap_or_else(|| Path::new("")).join(p)
    }
}

/// `true` si `dir` est le dossier de déplacement configuré, à ne pas rescanner (sinon les originaux
/// déplacés reviennent dans la file, avec un risque de ré-encodage). Fonction pure.
///
/// Même normalisation que `resolve_move_dir` (vide → `_originals`, guillemets retirés).
/// Relatif → tout dossier dont le chemin se termine par ce nom (le dossier est créé à côté de
/// chaque source) ; absolu → ce dossier exactement. Comparaison insensible à la casse (Windows).
/// Un relatif qui remonte (`..`) ne peut pas être reconnu par son nom : jamais exclu.
pub fn is_move_dir(dir: &Path, configured: &str) -> bool {
    use std::path::Component;
    fn comps(p: &Path) -> Vec<String> {
        p.components()
            .filter(|c| !matches!(c, Component::CurDir))
            .map(|c| c.as_os_str().to_string_lossy().to_lowercase())
            .collect()
    }
    let raw = configured.trim().trim_matches('"').trim();
    let raw = if raw.is_empty() { DEFAULT_MOVE_DIR } else { raw };
    let cfg = Path::new(raw);
    if cfg.components().any(|c| matches!(c, Component::ParentDir)) && !cfg.is_absolute() {
        return false;
    }
    let (have, want) = (comps(dir), comps(cfg));
    if want.is_empty() {
        return false;
    }
    if cfg.is_absolute() {
        have == want
    } else {
        have.ends_with(&want)
    }
}

/// Exécute l'action. Ne panique jamais ; toute erreur devient un `SourceActionResult` « failed ».
///
/// `trasher` : envoie un fichier à la corbeille (`system_trash` en production, un faux en test).
pub fn run(
    action: SourceAction,
    source: &Path,
    configured_move_dir: &str,
    name: &str,
    trasher: &dyn Fn(&Path) -> Result<(), String>,
) -> SourceActionResult {
    if !source.is_file() {
        return failed(action, name, "fichier source introuvable");
    }
    match action {
        SourceAction::Keep => kept(action, name, "aucune action demandée"),
        SourceAction::Trash => match trasher(source) {
            Ok(()) => SourceActionResult {
                action: action.id().into(),
                outcome: "trashed".into(),
                target: None,
                message: format!("{name} : source mise à la corbeille."),
            },
            Err(e) => failed(action, name, &e),
        },
        SourceAction::Move => {
            let dir = resolve_move_dir(source, configured_move_dir);
            match move_into(source, &dir) {
                Ok(target) => SourceActionResult {
                    action: action.id().into(),
                    outcome: "moved".into(),
                    message: format!("{name} : source déplacée vers {}.", dir.display()),
                    target: Some(target.to_string_lossy().into_owned()),
                },
                Err(e) => failed(action, name, &e),
            }
        }
    }
}

/// Déplace `source` dans `dir` (créé au besoin) sans JAMAIS écraser : si un fichier du même nom
/// y est déjà, un numéro est ajouté (`Film (1).mkv`). Renvoie le chemin final.
pub fn move_into(source: &Path, dir: &Path) -> Result<PathBuf, String> {
    let file_name = source
        .file_name()
        .ok_or_else(|| "nom de fichier source invalide".to_string())?;
    std::fs::create_dir_all(dir)
        .map_err(|e| format!("dossier « {} » inaccessible : {e}", dir.display()))?;

    let mut target = dir.join(file_name);
    if target.exists() {
        // `numbered_output_path` : même convention de numérotation que les collisions de sortie.
        let t = target
            .to_str()
            .ok_or_else(|| "chemin de destination non représentable".to_string())?;
        let free = crate::services::media::numbered_output_path(t, |p| Path::new(p).exists())
            .ok_or_else(|| "aucun nom libre dans le dossier de destination".to_string())?;
        target = PathBuf::from(free);
    }
    // Sous Windows `rename` écrase silencieusement une destination existante : on vient de
    // s'assurer qu'elle n'existe pas, ce test ne sert donc qu'à ne pas l'oublier un jour.
    debug_assert!(!target.exists());

    match std::fs::rename(source, &target) {
        Ok(()) => Ok(target),
        // Autre volume : rename impossible, on copie puis on supprime la source.
        Err(e) if is_cross_device(&e) => {
            copy_then_remove(source, &target)?;
            Ok(target)
        }
        Err(e) => Err(e.to_string()),
    }
}

/// `rename` refusé parce que source et destination sont sur des volumes différents.
fn is_cross_device(e: &io::Error) -> bool {
    #[cfg(windows)]
    {
        e.raw_os_error() == Some(17) // ERROR_NOT_SAME_DEVICE
    }
    #[cfg(not(windows))]
    {
        e.raw_os_error() == Some(18) // EXDEV
    }
}

/// Copie, contrôle la taille, puis supprime la source. À la moindre erreur la copie partielle est
/// retirée et la source reste intacte : on ne se retrouve jamais sans original NI copie complète.
pub fn copy_then_remove(source: &Path, target: &Path) -> Result<(), String> {
    let cleanup = |msg: String| {
        let _ = std::fs::remove_file(target);
        msg
    };
    let expected = std::fs::metadata(source).map_err(|e| e.to_string())?.len();
    std::fs::copy(source, target).map_err(|e| cleanup(format!("copie impossible : {e}")))?;
    let copied = std::fs::metadata(target).map(|m| m.len()).unwrap_or(0);
    if copied != expected {
        return Err(cleanup(format!(
            "copie incomplète ({copied} octets sur {expected})"
        )));
    }
    std::fs::remove_file(source)
        .map_err(|e| cleanup(format!("copie faite mais source non supprimable : {e}")))
}

/// Applique l'action sur la source APRÈS COUP, depuis le rapport de vérification (l'encodage
/// est déjà fini : rien n'est relancé).
///
/// Mêmes garde-fous qu'en fin d'encodage, parce que la décision passe par `plan` : rapport `Ok`
/// obligatoire, source ≠ sortie, sortie présente et non vide. Seules `move` et `trash` sont
/// acceptées (`keep` n'a rien à faire après coup : erreur).
///
/// * `Err(..)`  : demande invalide, rien n'a été tenté ;
/// * `Ok(kept)` : garde-fou refusé (rapport pas OK, sortie manquante…), source intacte ;
/// * `Ok(..)`   : action exécutée (`moved` / `trashed`) ou tentée et impossible (`failed`).
pub fn apply_later(
    action: &str,
    verify: Option<VerifyStatus>,
    source: &Path,
    output: &Path,
    configured_move_dir: &str,
    trasher: &dyn Fn(&Path) -> Result<(), String>,
) -> Result<SourceActionResult, String> {
    let name = source
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| source.to_string_lossy().into_owned());
    let same_file = crate::services::media::same_path(
        &source.to_string_lossy(),
        &output.to_string_lossy(),
    );
    let output_has_data = std::fs::metadata(output)
        .map(|m| m.is_file() && m.len() > 0)
        .unwrap_or(false);
    match plan(action, true, verify, same_file, output_has_data) {
        Plan::Nothing => Err("aucune action à appliquer (choisir « move » ou « trash »)".into()),
        Plan::Kept(a, reason) => Ok(kept(a, &name, &reason)),
        Plan::Run(a) => Ok(run(a, source, configured_move_dir, &name, trasher)),
    }
}

/// Corbeille de Windows. Un fichier que la corbeille ne peut pas garder (trop gros pour elle, disque réseau ou amovible,
/// corbeille désactivée) serait supprimé définitivement par le système : dans ce cas on refuse, et il reste en place.
pub fn system_trash(path: &Path) -> Result<(), String> {
    let size = std::fs::metadata(path).map_err(|e| e.to_string())?.len();
    bin_accepts(size, recycle_bin_of(path))?;
    trash::delete(path).map_err(|e| e.to_string())
}

/// Corbeille d'un disque : capacité en octets ; `None` = pas de corbeille, ou désactivée.
fn bin_accepts(size: u64, capacity: Option<u64>) -> Result<(), String> {
    match capacity {
        None => Err("ce disque n'a pas de corbeille, le fichier aurait été supprimé définitivement".into()),
        Some(max) if size >= max => Err("fichier trop gros pour la corbeille, il aurait été supprimé définitivement".into()),
        Some(_) => Ok(()),
    }
}

#[cfg(windows)]
fn recycle_bin_of(path: &Path) -> Option<u64> {
    use std::path::{Component, Prefix};
    use windows::core::{HSTRING, PCWSTR};
    use windows::Win32::Storage::FileSystem::{GetDriveTypeW, GetVolumeNameForVolumeMountPointW};
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
    const DRIVE_FIXED: u32 = 3;

    let letter = match path.components().next()? {
        Component::Prefix(p) => match p.kind() {
            Prefix::Disk(l) | Prefix::VerbatimDisk(l) => char::from(l),
            _ => return None, // partage réseau
        },
        _ => return None,
    };
    let root = format!("{letter}:\\");
    let wide = HSTRING::from(&root);
    let mut name = [0u16; 64];
    // SAFETY : chemin terminé par un zéro ; tampon de sortie plus long que les 50 caractères d'un nom de volume.
    unsafe {
        if GetDriveTypeW(PCWSTR(wide.as_ptr())) != DRIVE_FIXED {
            return None;
        }
        GetVolumeNameForVolumeMountPointW(&wide, &mut name).ok()?;
    }
    let volume = String::from_utf16_lossy(&name);
    let guid = volume.split_once('{')?.1.split_once('}')?.0;
    let key = HSTRING::from(format!(r"Software\Microsoft\Windows\CurrentVersion\Explorer\BitBucket\Volume\{{{guid}}}"));
    let read = |value: &str| {
        let (mut data, mut len) = (0u32, 4u32);
        // SAFETY : tampon de quatre octets, annoncé comme tel.
        let err = unsafe {
            RegGetValueW(HKEY_CURRENT_USER, &key, &HSTRING::from(value), RRF_RT_REG_DWORD, None, Some((&raw mut data).cast()), Some(&mut len))
        };
        err.is_ok().then_some(data)
    };
    if read("NukeOnDelete") == Some(1) {
        return None;
    }
    // Corbeille jamais réglée sur ce disque : Windows réserve au moins 5 % de sa taille.
    read("MaxCapacity").map(|mb| u64::from(mb) * 1024 * 1024).or_else(|| fs4::total_space(&root).ok().map(|t| t / 20))
}

#[cfg(not(windows))]
fn recycle_bin_of(_: &Path) -> Option<u64> {
    Some(u64::MAX)
}

#[cfg(test)]
mod recycle_bin_tests {
    use super::*;

    #[test]
    fn refuse_ce_que_la_corbeille_ne_garderait_pas() {
        assert!(bin_accepts(10, Some(100)).is_ok());
        assert!(bin_accepts(100, Some(100)).is_err());
        assert!(bin_accepts(1, None).is_err());
    }

    #[test]
    #[cfg(windows)]
    fn un_partage_reseau_n_a_pas_de_corbeille() {
        assert_eq!(recycle_bin_of(Path::new(r"\\serveur\films\a.mkv")), None);
        assert!(recycle_bin_of(&std::env::temp_dir()).is_some());
    }
}

#[cfg(test)]
mod apply_later_tests {
    use super::*;
    use std::cell::Cell;

    fn scratch(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("rencodex_sa_{tag}_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn no_trash(_: &Path) -> Result<(), String> {
        panic!("la corbeille ne devait pas être appelée")
    }

    #[test]
    fn keep_ou_inconnu_est_refuse() {
        let d = scratch("keep");
        let (src, out) = (d.join("a.mkv"), d.join("b.mkv"));
        std::fs::write(&src, b"src").unwrap();
        std::fs::write(&out, b"out").unwrap();
        for a in ["keep", "delete", ""] {
            let r = apply_later(a, Some(VerifyStatus::Ok), &src, &out, "", &no_trash);
            assert!(r.is_err(), "{a}");
        }
        assert!(src.exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn rapport_pas_ok_garde_la_source() {
        let d = scratch("warn");
        let (src, out) = (d.join("a.mkv"), d.join("b.mkv"));
        std::fs::write(&src, b"src").unwrap();
        std::fs::write(&out, b"out").unwrap();
        for v in [Some(VerifyStatus::Warning), Some(VerifyStatus::Failed), None] {
            let r = apply_later("trash", v, &src, &out, "", &no_trash).unwrap();
            assert_eq!(r.outcome, "kept");
        }
        assert!(src.exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn sortie_absente_ou_vide_garde_la_source() {
        let d = scratch("noout");
        let (src, out) = (d.join("a.mkv"), d.join("b.mkv"));
        std::fs::write(&src, b"src").unwrap();
        let r = apply_later("move", Some(VerifyStatus::Ok), &src, &out, "", &no_trash).unwrap();
        assert_eq!(r.outcome, "kept");
        std::fs::write(&out, b"").unwrap();
        let r = apply_later("move", Some(VerifyStatus::Ok), &src, &out, "", &no_trash).unwrap();
        assert_eq!(r.outcome, "kept");
        assert!(src.exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn source_et_sortie_identiques_gardent_la_source() {
        let d = scratch("same");
        let f = d.join("a.mkv");
        std::fs::write(&f, b"x").unwrap();
        let r = apply_later("trash", Some(VerifyStatus::Ok), &f, &f, "", &no_trash).unwrap();
        assert_eq!(r.outcome, "kept");
        assert!(f.exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn deplacement_apres_coup() {
        let d = scratch("move");
        let (src, out) = (d.join("a.mkv"), d.join("b.mkv"));
        std::fs::write(&src, b"src").unwrap();
        std::fs::write(&out, b"out").unwrap();
        let r = apply_later("move", Some(VerifyStatus::Ok), &src, &out, "_orig", &no_trash).unwrap();
        assert_eq!(r.outcome, "moved");
        assert!(!src.exists());
        assert!(d.join("_orig").join("a.mkv").exists());
        assert!(out.exists(), "la sortie ne bouge jamais");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn corbeille_apres_coup_passe_par_le_trasher_injecte() {
        let d = scratch("trash");
        let (src, out) = (d.join("a.mkv"), d.join("b.mkv"));
        std::fs::write(&src, b"src").unwrap();
        std::fs::write(&out, b"out").unwrap();
        let called = Cell::new(false);
        let fake = |_: &Path| -> Result<(), String> { called.set(true); Ok(()) };
        let r = apply_later("trash", Some(VerifyStatus::Ok), &src, &out, "", &fake).unwrap();
        assert!(called.get());
        assert_eq!(r.outcome, "trashed");
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn source_deja_partie_donne_failed() {
        let d = scratch("gone");
        let (src, out) = (d.join("a.mkv"), d.join("b.mkv"));
        std::fs::write(&out, b"out").unwrap();
        let r = apply_later("trash", Some(VerifyStatus::Ok), &src, &out, "", &no_trash).unwrap();
        assert_eq!(r.outcome, "failed");
        let _ = std::fs::remove_dir_all(&d);
    }
}
