//! Synchronisation audio / vidéo : décalage de départ et durée de chaque piste audio comparés à la vidéo.

use super::*;

/// Décalage de départ audio/vidéo (ms) au-delà duquel on avertit. Ordre de grandeur : la
/// désynchronisation devient perceptible vers +45 ms (son en avance) / −125 ms (son en retard)
/// (ITU-R BT.1359) ; 100 ms laisse la marge d'arrondi des paquets AAC / Opus.
pub(super) const SYNC_OFFSET_WARN_MS: f64 = 100.0;
/// Au-delà, la lecture est franchement désynchronisée : `Failed`.
pub(super) const SYNC_OFFSET_FAIL_MS: f64 = 500.0;
/// Écart de durée piste audio ↔ vidéo : avertissement au-delà de la plus LARGE de ces deux valeurs…
pub(super) const SYNC_DURATION_WARN: (f64, f64) = (1.0, 0.5); // (secondes, % de la durée vidéo)
/// … et échec au-delà de celles-ci (piste tronquée, ou très en retard / en avance).
pub(super) const SYNC_DURATION_FAIL: (f64, f64) = (5.0, 2.0);

pub(super) fn sync_tol(limits: (f64, f64), reference: f64) -> f64 {
    limits.0.max(reference * limits.1 / 100.0)
}

/// Compare chaque piste audio à la vidéo : décalage de `start_time` et écart de durée.
///
/// - Seules les pistes audio sont comparées : les sous-titres sont épars, leur durée n'a pas de sens.
/// - Référence de durée : durée du flux vidéo, à défaut celle du conteneur.
/// - Une valeur absente (`N/A`) n'est pas comparée ; aucune valeur mesurable → pas de critère.
/// - Une piste audio légitimement plus courte (commentaire qui s'arrête avant le générique)
///   donne un avertissement, jamais un échec tant que l'écart reste sous `SYNC_DURATION_FAIL`.
#[cfg(test)]
pub(super) fn av_sync_check(p: &ProbeData) -> Option<VerifyCheck> {
    av_sync_check_with_delays(p, &[])
}

/// Comme `av_sync_check`, mais tient compte des décalages voulus par l'utilisateur
/// (`delays_ms[i]` = décalage de la i-ème piste audio de sortie, 0 si absent) : un son calé à
/// +600 ms doit démarrer 600 ms après la vidéo, ce n'est pas une anomalie.
pub(super) fn av_sync_check_with_delays(p: &ProbeData, delays_ms: &[i64]) -> Option<VerifyCheck> {
    let v = p.video_stream.as_ref()?;
    if p.audio_streams.is_empty() {
        return None;
    }
    let reference = v.duration_secs.or(p.duration_secs).filter(|d| *d > 0.0);
    let (dur_warn, dur_fail) = match reference {
        Some(r) => (sync_tol(SYNC_DURATION_WARN, r), sync_tol(SYNC_DURATION_FAIL, r)),
        None => (SYNC_DURATION_WARN.0, SYNC_DURATION_FAIL.0),
    };

    let mut worst = VerifyStatus::Ok;
    let mut problems: Vec<String> = Vec::new();
    let mut max_offset_ms: Option<f64> = None;
    let mut max_dur_gap: Option<f64> = None;
    let mut measured = false;

    for (i, a) in p.audio_streams.iter().enumerate() {
        let label = if a.language.is_empty() {
            format!("Audio n°{}", i + 1)
        } else {
            format!("Audio n°{} ({})", i + 1, a.language)
        };

        let wanted_ms = delays_ms.get(i).copied().unwrap_or(0) as f64;

        if let (Some(av), Some(vs)) = (a.start_secs, v.start_secs) {
            measured = true;
            // Écart restant une fois le décalage voulu retiré.
            let off_ms = (av - vs) * 1000.0 - wanted_ms;
            if max_offset_ms.map_or(true, |m| off_ms.abs() > m.abs()) {
                max_offset_ms = Some(off_ms);
            }
            let st = if off_ms.abs() > SYNC_OFFSET_FAIL_MS {
                VerifyStatus::Failed
            } else if off_ms.abs() > SYNC_OFFSET_WARN_MS {
                VerifyStatus::Warning
            } else {
                VerifyStatus::Ok
            };
            if st != VerifyStatus::Ok {
                problems.push(format!(
                    "{label} : départ {:+.0} ms par rapport à la vidéo ({})",
                    off_ms,
                    if off_ms > 0.0 { "son en retard" } else { "son en avance" }
                ));
            }
            worst = worst.max(st);
        }

        if let (Some(ad), Some(r)) = (a.duration_secs, reference) {
            measured = true;
            let mut gap = ad - r;
            // Selon le muxeur, la durée d'un flux décalé inclut ou non le décalage : on retient
            // l'interprétation la plus proche de la vidéo.
            if wanted_ms != 0.0 && (gap - wanted_ms / 1000.0).abs() < gap.abs() {
                gap -= wanted_ms / 1000.0;
            }
            if max_dur_gap.map_or(true, |m| gap.abs() > m.abs()) {
                max_dur_gap = Some(gap);
            }
            let st = if gap.abs() > dur_fail {
                VerifyStatus::Failed
            } else if gap.abs() > dur_warn {
                VerifyStatus::Warning
            } else {
                VerifyStatus::Ok
            };
            if st != VerifyStatus::Ok {
                problems.push(format!(
                    "{label} : {} de {:.1} s que la vidéo",
                    if gap < 0.0 { "plus courte" } else { "plus longue" },
                    gap.abs()
                ));
            }
            worst = worst.max(st);
        }
    }
    if !measured {
        return None;
    }

    let expected = format!("départ ≤ {:.0} ms, durée ± {}", SYNC_OFFSET_WARN_MS, fmt_secs(dur_warn));
    let actual = format!(
        "départ {}, durée {}",
        max_offset_ms.map_or("—".to_string(), |m| format!("{m:+.0} ms")),
        max_dur_gap.map_or("—".to_string(), |g| format!("{g:+.1} s")),
    );
    let message = if problems.is_empty() {
        format!(
            "Départ et durée de {} piste(s) audio alignés sur la vidéo",
            p.audio_streams.len()
        )
    } else {
        problems.join(" ; ")
    };
    Some(check("av_sync", worst, expected, actual, message))
}
