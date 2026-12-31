//! Garde-fou « taille de sortie ≥ taille de la source » (Windows-only, comme le reste).
//!
//! Un réencodage qui produit un fichier aussi gros (ou plus) que la source n'apporte rien :
//! il consomme du disque et dégrade la qualité sans gain. Quatre modes :
//!   - `off`     : rien (défaut d'un job qui ne précise pas de mode) ;
//!   - `warn`    : la sortie est conservée, l'utilisateur est averti ;
//!   - `discard` : la sortie est supprimée. La source n'est JAMAIS modifiée ni supprimée ;
//!   - `keep`    : la vidéo d'origine est copiée sans perte à la place (voir `services::media::keep_video`).
//!
//! Périmètre volontairement étroit — le garde-fou ne s'applique pas quand :
//!   - la vidéo est copiée (`video_mode != "encode"`) : un remux produit un fichier de taille
//!     voisine, parfois plus gros de quelques Ko, et ce n'est pas un échec de compression ;
//!   - une des deux tailles est inconnue (≤ 0 ou non finie) : on ne décide pas sur du vide.
//!
//! Fonctions pures : testables sans FFmpeg ni disque.

use crate::models::SizeGuardHit;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SizeGuardMode {
    Off,
    Warn,
    Discard,
    Keep,
}

impl SizeGuardMode {
    /// Valeur inconnue ou vide → `Off` : un job ancien / corrompu garde le comportement historique.
    pub fn parse(raw: &str) -> Self {
        match raw {
            "warn" => Self::Warn,
            "discard" => Self::Discard,
            "keep" => Self::Keep,
            _ => Self::Off,
        }
    }
}

/// `Some(hit)` si le garde-fou se déclenche pour ce fichier, sinon `None`.
/// `original_mb` / `encoded_mb` : tailles en Mo (1 Mo = 1 048 576 octets), comme `FileResult`.
pub fn evaluate(mode: &str, video_mode: &str, original_mb: f64, encoded_mb: f64) -> Option<SizeGuardHit> {
    let mode = SizeGuardMode::parse(mode);
    if mode == SizeGuardMode::Off || video_mode != "encode" {
        return None;
    }
    let known = |v: f64| v.is_finite() && v > 0.0;
    if !known(original_mb) || !known(encoded_mb) {
        return None;
    }
    if encoded_mb < original_mb {
        return None;
    }
    Some(SizeGuardHit {
        discarded: mode == SizeGuardMode::Discard,
        video_kept: false,
        original_mb,
        encoded_mb,
    })
}

/// Message lisible (français), utilisé pour le journal, les notifications et la raison affichée.
pub fn message(name: &str, hit: &SizeGuardHit) -> String {
    let growth = if hit.original_mb > 0.0 {
        100.0 * (hit.encoded_mb - hit.original_mb) / hit.original_mb
    } else {
        0.0
    };
    let sizes = format!(
        "{:.1} Mo → {:.1} Mo, {}{:.1} %",
        hit.original_mb,
        hit.encoded_mb,
        if growth >= 0.0 { "+" } else { "" },
        growth
    )
    .replace('.', ",");
    if hit.discarded {
        format!("{name} : la sortie n'est pas plus légère que la source ({sizes}). Sortie supprimée, source conservée.")
    } else {
        format!("{name} : la sortie n'est pas plus légère que la source ({sizes}).")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_unknown_values_are_off() {
        assert_eq!(SizeGuardMode::parse("off"), SizeGuardMode::Off);
        assert_eq!(SizeGuardMode::parse("warn"), SizeGuardMode::Warn);
        assert_eq!(SizeGuardMode::parse("discard"), SizeGuardMode::Discard);
        assert_eq!(SizeGuardMode::parse("keep"), SizeGuardMode::Keep);
        assert_eq!(SizeGuardMode::parse(""), SizeGuardMode::Off);
        assert_eq!(SizeGuardMode::parse("DISCARD"), SizeGuardMode::Off);
        assert_eq!(SizeGuardMode::parse("delete"), SizeGuardMode::Off);
    }

    #[test]
    fn off_never_triggers() {
        assert_eq!(evaluate("off", "encode", 100.0, 500.0), None);
        assert_eq!(evaluate("", "encode", 100.0, 500.0), None);
    }

    #[test]
    fn smaller_output_never_triggers() {
        assert_eq!(evaluate("discard", "encode", 100.0, 99.9), None);
        assert_eq!(evaluate("warn", "encode", 100.0, 1.0), None);
    }

    #[test]
    fn equal_size_triggers() {
        // « ≥ » : à taille égale le réencodage n'a rien apporté.
        let hit = evaluate("warn", "encode", 100.0, 100.0).expect("déclenché");
        assert!(!hit.discarded);
    }

    #[test]
    fn larger_output_triggers_with_the_right_action() {
        let w = evaluate("warn", "encode", 100.0, 120.0).unwrap();
        assert!(!w.discarded);
        assert_eq!((w.original_mb, w.encoded_mb), (100.0, 120.0));
        let d = evaluate("discard", "encode", 100.0, 120.0).unwrap();
        assert!(d.discarded);
        // « keep » n'efface rien ; la copie n'est annoncée qu'une fois faite.
        let k = evaluate("keep", "encode", 100.0, 120.0).unwrap();
        assert!(!k.discarded && !k.video_kept);
    }

    #[test]
    fn video_copy_is_never_guarded() {
        assert_eq!(evaluate("discard", "copy", 100.0, 100.5), None);
        assert_eq!(evaluate("discard", "", 100.0, 100.5), None);
    }

    #[test]
    fn unknown_sizes_never_trigger() {
        assert_eq!(evaluate("discard", "encode", 0.0, 50.0), None);
        assert_eq!(evaluate("discard", "encode", 100.0, 0.0), None);
        assert_eq!(evaluate("discard", "encode", f64::NAN, 50.0), None);
        assert_eq!(evaluate("discard", "encode", 100.0, f64::INFINITY), None);
        assert_eq!(evaluate("discard", "encode", -1.0, 50.0), None);
    }

    #[test]
    fn message_mentions_sizes_and_the_action() {
        let w = evaluate("warn", "encode", 100.0, 120.0).unwrap();
        let m = message("Film.mkv", &w);
        assert!(m.contains("100,0 Mo → 120,0 Mo"), "{m}");
        assert!(m.contains("+20,0 %"), "{m}");
        assert!(!m.contains("supprimée"), "{m}");
        let d = evaluate("discard", "encode", 100.0, 120.0).unwrap();
        assert!(message("Film.mkv", &d).contains("Sortie supprimée, source conservée"));
    }
}
