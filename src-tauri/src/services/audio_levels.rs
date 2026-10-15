//! Contrôle du volume audio du fichier produit : piste entièrement muette, écrêtage.
//!
//! # Principe
//! Comme le score de qualité, ce contrôle ne peut pas passer par ffprobe (il faut DÉCODER
//! l'audio) : une exécution FFmpeg par piste, lancée après l'encodage :
//!
//! ```text
//! ffmpeg -hide_banner -nostdin -nostats -i <sortie> -map 0:a:N -vn -sn -dn -af volumedetect -f null -
//! ```
//!
//! `volumedetect` écrit sur stderr `mean_volume: -23.4 dB`, `max_volume: -1.2 dB` et un
//! histogramme dont `histogram_0db: N` (nombre d'échantillons à pleine échelle).
//!
//! # Règles (toutes en `Warning`, jamais `Failed`)
//!   - **muette** : `max_volume` ≤ −90 dB (silence numérique ; `volumedetect` plafonne à −91 dB) ;
//!   - **écrêtage** : au moins `CLIP_SAMPLES_WARN` échantillons à 0 dB.
//!
//! Pourquoi pas `Failed` : le contrôle porte sur la SORTIE seule. Une piste de commentaire
//! muette ou un master volontairement saturé dans la source n'est pas une faute d'encodage.
//! L'avertissement suffit à empêcher `source_action` de déplacer / supprimer la source
//! (voir `services::source_action::plan`), qui est le vrai risque.
//!
//! Désactivé par défaut (`audio_check_enabled`). Décoder tout l'audio d'un film coûte de
//! quelques secondes à quelques dizaines de secondes par piste. Une erreur d'analyse
//! n'échoue jamais l'encodage : la piste est signalée « non analysée ».
//!
//! `build_volumedetect_args`, `parse_volumedetect`, `classify` et `levels_check` sont purs.
//! `analyze_output` est bloquant : l'appeler dans `spawn_blocking`.

use std::path::Path;
use std::process::Command;

use crate::models::{VerifyCheck, VerifyStatus};

/// En dessous de ce pic (dB), la piste est considérée comme muette.
pub const SILENT_MAX_DB: f64 = -90.0;
/// Nombre d'échantillons à pleine échelle (0 dB) à partir duquel on parle d'écrêtage. Un master
/// peut toucher 0 dB quelques fois sans défaut audible ; ce seuil est un compromis, pas une norme.
pub const CLIP_SAMPLES_WARN: u64 = 50;

/// Mesures `volumedetect` d'une piste.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct VolumeStats {
    pub mean_db: Option<f64>,
    pub max_db: Option<f64>,
    /// Échantillons à pleine échelle (`histogram_0db`), 0 si la ligne est absente.
    pub clipped_samples: u64,
}

/// Verdict sur une piste.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Level {
    Ok,
    Silent,
    Clipping,
}

/// Commande de mesure de la piste audio `audio_index` (rang parmi les pistes audio, base 0).
pub fn build_volumedetect_args(output: &str, audio_index: usize) -> Vec<String> {
    vec![
        "-hide_banner".into(),
        "-nostdin".into(),
        "-nostats".into(),
        "-i".into(), output.to_string(),
        "-map".into(), format!("0:a:{audio_index}"),
        "-vn".into(), "-sn".into(), "-dn".into(),
        "-af".into(), "volumedetect".into(),
        "-f".into(), "null".into(),
        "-".into(),
    ]
}

/// Nombre après `key` dans une ligne `... key: -23.4 dB` ; `-inf` accepté.
fn value_after(line: &str, key: &str) -> Option<f64> {
    let rest = line[line.find(key)? + key.len()..].trim_start();
    if rest.starts_with("-inf") {
        return Some(f64::NEG_INFINITY);
    }
    let token: String = rest
        .chars()
        .take_while(|c| c.is_ascii_digit() || matches!(c, '.' | '-' | '+'))
        .collect();
    token.parse::<f64>().ok().filter(|v| !v.is_nan())
}

/// Extrait les mesures de la sortie de FFmpeg. `None` si ni `mean_volume` ni `max_volume`
/// n'apparaissent (aucun échantillon décodé : piste vide, erreur de décodage…).
pub fn parse_volumedetect(text: &str) -> Option<VolumeStats> {
    let mut mean = None;
    let mut max = None;
    let mut clipped = 0_u64;
    for line in text.lines() {
        if line.contains("mean_volume:") {
            mean = value_after(line, "mean_volume:");
        } else if line.contains("max_volume:") {
            max = value_after(line, "max_volume:");
        } else if line.contains("histogram_0db:") {
            if let Some(v) = value_after(line, "histogram_0db:") {
                if v.is_finite() && v >= 0.0 {
                    clipped = v as u64;
                }
            }
        }
    }
    (mean.is_some() || max.is_some()).then_some(VolumeStats { mean_db: mean, max_db: max, clipped_samples: clipped })
}

/// Verdict d'une piste. Muette prime sur écrêtage (une piste muette n'a rien à écrêter).
pub fn classify(s: &VolumeStats) -> Level {
    if s.max_db.is_some_and(|m| m <= SILENT_MAX_DB) {
        Level::Silent
    } else if s.clipped_samples >= CLIP_SAMPLES_WARN {
        Level::Clipping
    } else {
        Level::Ok
    }
}

/// Mesure d'une piste : stats, ou raison de l'échec de l'analyse.
pub type TrackLevels = Result<VolumeStats, String>;

/// Critère `audio_levels` du rapport. `tracks` : (langue de la piste, mesure), dans l'ordre du
/// fichier. `None` si aucune piste à contrôler. Pur.
pub fn levels_check(tracks: &[(String, TrackLevels)]) -> Option<VerifyCheck> {
    if tracks.is_empty() {
        return None;
    }
    let mut problems: Vec<String> = Vec::new();
    let mut worst_max: Option<f64> = None;
    let mut clipped_total = 0_u64;

    for (i, (lang, res)) in tracks.iter().enumerate() {
        let label = if lang.is_empty() {
            format!("Audio n°{}", i + 1)
        } else {
            format!("Audio n°{} ({lang})", i + 1)
        };
        match res {
            Err(why) => problems.push(format!("{label} : non analysée ({why})")),
            Ok(s) => {
                if let Some(m) = s.max_db {
                    worst_max = Some(worst_max.map_or(m, |w: f64| w.max(m)));
                }
                match classify(s) {
                    Level::Ok => {}
                    Level::Silent => problems.push(format!("{label} : piste entièrement muette")),
                    Level::Clipping => {
                        clipped_total += s.clipped_samples;
                        problems.push(format!(
                            "{label} : écrêtage ({} échantillons à 0 dB)",
                            s.clipped_samples
                        ));
                    }
                }
            }
        }
    }

    let expected = "ni muette, ni écrêtée".to_string();
    if problems.is_empty() {
        let peak = worst_max.map_or("—".to_string(), |m| format!("{m:.1} dB"));
        return Some(VerifyCheck {
            id: "audio_levels".into(),
            status: VerifyStatus::Ok,
            expected,
            actual: format!("pic {peak}"),
            message: format!("{} piste(s) audio audible(s), sans écrêtage", tracks.len()),
        });
    }
    let actual = if clipped_total > 0 {
        format!("{} problème(s), {clipped_total} échantillon(s) écrêté(s)", problems.len())
    } else {
        format!("{} problème(s)", problems.len())
    };
    Some(VerifyCheck {
        id: "audio_levels".into(),
        status: VerifyStatus::Warning,
        expected,
        actual,
        message: problems.join(" ; "),
    })
}

/// Mesure UNE piste. Bloquant.
pub fn analyze_track(ffmpeg: &Path, output: &str, audio_index: usize) -> TrackLevels {
    let mut cmd = Command::new(ffmpeg);
    cmd.args(build_volumedetect_args(output, audio_index));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd
        .output()
        .map_err(|e| format!("lancement de FFmpeg impossible : {e}"))?;
    let log = String::from_utf8_lossy(&out.stderr);
    if !out.status.success() {
        return Err(format!("FFmpeg a échoué ({})", out.status));
    }
    parse_volumedetect(&log).ok_or_else(|| "aucune mesure dans la sortie de FFmpeg".to_string())
}

/// Analyse `count` pistes audio de la sortie ; `langs[i]` étiquette la piste `i` (vide si inconnue).
/// Bloquant : appeler via `spawn_blocking`.
pub fn analyze_output(ffmpeg: &Path, output: &str, count: usize, langs: &[String]) -> Option<VerifyCheck> {
    let tracks: Vec<(String, TrackLevels)> = (0..count)
        .map(|i| (langs.get(i).cloned().unwrap_or_default(), analyze_track(ffmpeg, output, i)))
        .collect();
    levels_check(&tracks)
}

#[cfg(test)]
mod tests {
    use super::*;

    const LOG: &str = "\
Stream mapping:
  Stream #0:1 (opus) -> volumedetect:default (native)
[Parsed_volumedetect_0 @ 0x5581] n_samples: 345600000
[Parsed_volumedetect_0 @ 0x5581] mean_volume: -23.4 dB
[Parsed_volumedetect_0 @ 0x5581] max_volume: -1.2 dB
[Parsed_volumedetect_0 @ 0x5581] histogram_1db: 4
[Parsed_volumedetect_0 @ 0x5581] histogram_2db: 51
";

    fn stats(mean: f64, max: f64, clipped: u64) -> VolumeStats {
        VolumeStats { mean_db: Some(mean), max_db: Some(max), clipped_samples: clipped }
    }

    #[test]
    fn args_map_the_requested_audio_track() {
        let a = build_volumedetect_args("out.mkv", 2);
        let joined = a.join(" ");
        assert!(joined.contains("-i out.mkv"), "{joined}");
        assert!(joined.contains("-map 0:a:2"), "{joined}");
        assert!(joined.contains("-af volumedetect"), "{joined}");
        assert!(joined.ends_with("-f null -"), "{joined}");
    }

    #[test]
    fn parses_a_normal_track() {
        let s = parse_volumedetect(LOG).expect("mesures");
        assert_eq!((s.mean_db, s.max_db, s.clipped_samples), (Some(-23.4), Some(-1.2), 0));
        assert_eq!(classify(&s), Level::Ok);
    }

    #[test]
    fn parses_clipping_from_histogram_0db() {
        let log = format!("{LOG}[Parsed_volumedetect_0 @ 0x5581] histogram_0db: 1234\n");
        let s = parse_volumedetect(&log).unwrap();
        assert_eq!(s.clipped_samples, 1234);
        assert_eq!(classify(&s), Level::Clipping);
    }

    #[test]
    fn a_few_full_scale_samples_are_not_clipping() {
        let log = format!("{LOG}[Parsed_volumedetect_0 @ 0x5581] histogram_0db: 3\n");
        assert_eq!(classify(&parse_volumedetect(&log).unwrap()), Level::Ok);
        assert_eq!(classify(&stats(-20.0, -0.1, CLIP_SAMPLES_WARN - 1)), Level::Ok);
        assert_eq!(classify(&stats(-20.0, -0.1, CLIP_SAMPLES_WARN)), Level::Clipping);
    }

    #[test]
    fn silence_is_detected_even_with_inf_or_floor_values() {
        let floor = "[Parsed_volumedetect_0 @ 0x1] mean_volume: -91.0 dB\n[Parsed_volumedetect_0 @ 0x1] max_volume: -91.0 dB\n";
        assert_eq!(classify(&parse_volumedetect(floor).unwrap()), Level::Silent);
        let inf = "[Parsed_volumedetect_0 @ 0x1] mean_volume: -inf dB\n[Parsed_volumedetect_0 @ 0x1] max_volume: -inf dB\n";
        let s = parse_volumedetect(inf).unwrap();
        assert_eq!(s.max_db, Some(f64::NEG_INFINITY));
        assert_eq!(classify(&s), Level::Silent);
        // Très faible mais pas muet : un dialogue à −60 dB reste audible.
        assert_eq!(classify(&stats(-70.0, -60.0, 0)), Level::Ok);
    }

    #[test]
    fn silent_takes_precedence_over_clipping() {
        assert_eq!(classify(&stats(-91.0, -91.0, 500)), Level::Silent);
    }

    #[test]
    fn no_measure_means_none() {
        assert!(parse_volumedetect("").is_none());
        assert!(parse_volumedetect("Stream mapping:\nframe=0\n").is_none());
    }

    #[test]
    fn check_ok_when_every_track_is_fine() {
        let c = levels_check(&[("fre".into(), Ok(stats(-23.0, -1.0, 0))), ("eng".into(), Ok(stats(-25.0, -3.0, 0)))]).unwrap();
        assert_eq!((c.id.as_str(), c.status), ("audio_levels", VerifyStatus::Ok));
        assert!(c.actual.contains("-1.0 dB"), "{}", c.actual);
    }

    #[test]
    fn check_warns_on_silent_clipping_and_unanalysed_tracks() {
        let c = levels_check(&[
            ("fre".into(), Ok(stats(-91.0, -91.0, 0))),
            ("eng".into(), Ok(stats(-12.0, 0.0, 900))),
            ("jpn".into(), Err("FFmpeg a échoué".into())),
        ])
        .unwrap();
        assert_eq!(c.status, VerifyStatus::Warning);
        assert!(c.message.contains("Audio n°1 (fre) : piste entièrement muette"), "{}", c.message);
        assert!(c.message.contains("Audio n°2 (eng) : écrêtage (900"), "{}", c.message);
        assert!(c.message.contains("Audio n°3 (jpn) : non analysée"), "{}", c.message);
        assert!(c.actual.contains("900"), "{}", c.actual);
    }

    #[test]
    fn check_is_none_without_tracks() {
        assert!(levels_check(&[]).is_none());
    }
}
