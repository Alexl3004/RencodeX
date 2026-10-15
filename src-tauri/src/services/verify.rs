//! Vérification post-encodage du fichier produit (Windows-only, ffprobe).
//!
//! Trois critères, résultat par critère puis agrégé (le pire l'emporte) :
//!   - `probe`           : ffprobe lit le fichier sans erreur ;
//!   - `duration`        : durée sortie vs source, tolérance configurable ;
//!   - `*_tracks`        : nombre de pistes vidéo / audio / sous-titres attendu vs réel.
//!
//! Règles de sévérité :
//!   - fichier illisible, flux absents, durée illisible ou hors tolérance → `Failed` ;
//!   - moins de pistes que prévu → `Failed` (une piste perdue = contenu perdu) ;
//!   - plus de pistes que prévu, durée source inconnue, ffprobe bavard sur stderr → `Warning`.
//!
//! `evaluate` / `parse_probe` / `expected_tracks` sont purs (testés sans ffprobe).
//! `verify_output` est bloquant : l'appeler dans `spawn_blocking`.

use crate::models::{EncodeJob, VerifyCheck, VerifyReport, VerifyStatus};
use crate::utils::normalize_lang;
use serde_json::Value;
use std::path::Path;
use std::process::Command;

/// Ce que ffprobe a relevé dans le fichier produit.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ProbeData {
    pub duration_secs: Option<f64>,
    pub video: u32,
    pub audio: u32,
    pub subtitle: u32,
    /// Sortie d'erreur de ffprobe (`-v error`) même quand il a réussi : fichier lisible mais suspect.
    pub stderr: String,
}

/// Nombre de pistes attendu dans la sortie.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ExpectedTracks {
    pub video: u32,
    pub audio: u32,
    pub subtitle: u32,
}

/// Pistes attendues dans la sortie, déduites du job.
///
/// Reflète `services::media::build_ffmpeg_args` (le test `drift::expected_matches_real_mapping`
/// compare les deux : s'il échoue, la sélection de pistes a changé d'un côté seulement) :
///   - vidéo : un seul flux (`-map 0:v:0`) ;
///   - audio : langue normalisée + `audio_overrides`, gardée si dans `audio_langs`
///     (ou `und` explicitement demandé) ; si AUCUNE ne correspond, fallback `-map 0:a` = toutes ;
///   - sous-titres : langue normalisée + `sub_overrides`, gardée si dans `sub_langs` (pas de
///     fallback), plus tous les sous-titres externes.
pub fn expected_tracks(job: &EncodeJob) -> ExpectedTracks {
    let eff_lang = |index: u32, language: &str, overrides: &std::collections::HashMap<String, String>| {
        overrides
            .get(&index.to_string())
            .cloned()
            .unwrap_or_else(|| normalize_lang(language))
    };

    let video = job.streams.iter().any(|s| s.codec_type == "video") as u32;

    let audio_all = job.streams.iter().filter(|s| s.codec_type == "audio").count() as u32;
    let audio_kept = job
        .streams
        .iter()
        .filter(|s| s.codec_type == "audio")
        .filter(|s| job.audio_langs.contains(&eff_lang(s.index, &s.language, &job.audio_overrides)))
        .count() as u32;
    let audio = if audio_kept == 0 { audio_all } else { audio_kept };

    let internal_subs = job
        .streams
        .iter()
        .filter(|s| s.codec_type == "subtitle")
        .filter(|s| job.sub_langs.contains(&eff_lang(s.index, &s.language, &job.sub_overrides)))
        .count() as u32;

    ExpectedTracks {
        video,
        audio,
        subtitle: internal_subs + job.external_subs.len() as u32,
    }
}

/// Interprète la sortie JSON de `ffprobe -show_format -show_streams`.
pub fn parse_probe(stdout: &[u8], stderr: String) -> Result<ProbeData, String> {
    let v: Value = serde_json::from_slice(stdout)
        .map_err(|e| format!("sortie ffprobe illisible : {e}"))?;
    let streams = v
        .get("streams")
        .and_then(Value::as_array)
        .filter(|a| !a.is_empty())
        .ok_or_else(|| "ffprobe ne trouve aucun flux dans le fichier".to_string())?;

    let mut d = ProbeData { stderr, ..Default::default() };
    for s in streams {
        let attached_pic = s
            .pointer("/disposition/attached_pic")
            .and_then(Value::as_i64)
            .unwrap_or(0)
            == 1;
        match s.get("codec_type").and_then(Value::as_str).unwrap_or("") {
            "video" if !attached_pic => d.video += 1,
            "audio" => d.audio += 1,
            "subtitle" => d.subtitle += 1,
            _ => {}
        }
    }
    d.duration_secs = v
        .pointer("/format/duration")
        .and_then(|x| x.as_str().map(str::to_owned).or_else(|| x.as_f64().map(|f| f.to_string())))
        .and_then(|s| s.parse::<f64>().ok())
        .filter(|f| f.is_finite() && *f > 0.0);
    Ok(d)
}

/// Lance ffprobe sur le fichier produit.
pub fn probe_file(ffprobe: &Path, file: &Path) -> Result<ProbeData, String> {
    if !file.is_file() {
        return Err("le fichier de sortie est introuvable".to_string());
    }
    let mut cmd = Command::new(ffprobe);
    cmd.args(["-v", "error", "-print_format", "json", "-show_format", "-show_streams"])
        .arg(file);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd
        .output()
        .map_err(|e| format!("ffprobe n'a pas pu démarrer ({}) : {e}", ffprobe.display()))?;
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    if !out.status.success() {
        return Err(if stderr.is_empty() {
            format!("ffprobe a échoué ({})", out.status)
        } else {
            stderr
        });
    }
    parse_probe(&out.stdout, stderr)
}

fn check(id: &str, status: VerifyStatus, expected: String, actual: String, message: String) -> VerifyCheck {
    VerifyCheck { id: id.to_string(), status, expected, actual, message }
}

fn fmt_secs(s: f64) -> String {
    format!("{s:.1} s")
}

fn tracks_check(id: &str, label: &str, expected: u32, actual: u32) -> VerifyCheck {
    let (status, message) = if actual == expected {
        (VerifyStatus::Ok, format!("{label} : {actual} piste(s), comme prévu"))
    } else if actual < expected {
        (
            VerifyStatus::Failed,
            format!("{label} : {} piste(s) manquante(s)", expected - actual),
        )
    } else {
        (
            VerifyStatus::Warning,
            format!("{label} : {} piste(s) en trop", actual - expected),
        )
    };
    check(id, status, expected.to_string(), actual.to_string(), message)
}

fn duration_check(job: &EncodeJob, out_secs: Option<f64>) -> VerifyCheck {
    let src = job.duration_secs;
    let sane = |v: f64, default: f64| if v.is_finite() && v >= 0.0 { v } else { default };
    let tol_secs = sane(job.verify_duration_tol_secs, 2.0);
    let tol_pct = sane(job.verify_duration_tol_pct, 1.0);

    if !(src.is_finite() && src > 0.0) {
        return check(
            "duration",
            VerifyStatus::Warning,
            "—".into(),
            out_secs.map(fmt_secs).unwrap_or_else(|| "—".into()),
            "Durée source inconnue : comparaison impossible".into(),
        );
    }
    // Tolérance effective : la plus large de « ± N s » et « ± N % de la source ».
    let tol = tol_secs.max(src * tol_pct / 100.0);
    let expected = format!("{} ± {}", fmt_secs(src), fmt_secs(tol));

    let Some(out) = out_secs else {
        return check(
            "duration",
            VerifyStatus::Failed,
            expected,
            "illisible".into(),
            "Le fichier produit n'indique aucune durée (écriture interrompue ?)".into(),
        );
    };
    let delta = (out - src).abs();
    let (status, message) = if delta <= tol {
        (VerifyStatus::Ok, format!("Écart de {} (tolérance ± {})", fmt_secs(delta), fmt_secs(tol)))
    } else {
        (
            VerifyStatus::Failed,
            format!(
                "Écart de {} : {} que la source (tolérance ± {})",
                fmt_secs(delta),
                if out < src { "plus court" } else { "plus long" },
                fmt_secs(tol)
            ),
        )
    };
    check("duration", status, expected, fmt_secs(out), message)
}

/// Évalue le résultat d'un `probe_file` par rapport au job. Pur : pas d'E/S.
pub fn evaluate(job: &EncodeJob, probe: Result<ProbeData, String>) -> VerifyReport {
    let mut checks = Vec::new();
    match probe {
        Err(msg) => checks.push(check(
            "probe",
            VerifyStatus::Failed,
            "lecture sans erreur".into(),
            "erreur".into(),
            format!("ffprobe ne lit pas le fichier : {msg}"),
        )),
        Ok(p) => {
            if p.stderr.is_empty() {
                checks.push(check(
                    "probe",
                    VerifyStatus::Ok,
                    "lecture sans erreur".into(),
                    "aucune erreur".into(),
                    "ffprobe lit le fichier sans erreur".into(),
                ));
            } else {
                let first = p.stderr.lines().next().unwrap_or("").to_string();
                checks.push(check(
                    "probe",
                    VerifyStatus::Warning,
                    "lecture sans erreur".into(),
                    "avertissements".into(),
                    format!("ffprobe lit le fichier mais signale : {first}"),
                ));
            }
            let exp = expected_tracks(job);
            checks.push(duration_check(job, p.duration_secs));
            checks.push(tracks_check("video_tracks", "Vidéo", exp.video, p.video));
            checks.push(tracks_check("audio_tracks", "Audio", exp.audio, p.audio));
            checks.push(tracks_check("subtitle_tracks", "Sous-titres", exp.subtitle, p.subtitle));
        }
    }
    let status = checks.iter().map(|c| c.status).max().unwrap_or(VerifyStatus::Ok);
    VerifyReport { status, checks }
}

/// Vérifie `job.output_path` avec l'exécutable ffprobe donné (`utils::ffprobe_path()`).
/// Bloquant : appeler via `spawn_blocking`.
pub fn verify_output(job: &EncodeJob, ffprobe: &Path) -> VerifyReport {
    evaluate(job, probe_file(ffprobe, Path::new(&job.output_path)))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// La fixture partagée du contrat : 1 vidéo, 2 audio (jpn, fre), 2 sous-titres internes
    /// (fre, eng) + 2 externes = 4 sous-titres. Durée source 7200.5 s, tolérance 5 s / 0.5 %.
    fn job() -> EncodeJob {
        serde_json::from_str(include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../shared/encode_job_contract.json"
        )))
        .expect("fixture EncodeJob")
    }

    fn good() -> ProbeData {
        ProbeData { duration_secs: Some(7200.5), video: 1, audio: 2, subtitle: 4, stderr: String::new() }
    }

    fn status_of(r: &VerifyReport, id: &str) -> VerifyStatus {
        r.checks.iter().find(|c| c.id == id).unwrap_or_else(|| panic!("critère {id}")).status
    }

    #[test]
    fn expected_tracks_from_fixture() {
        assert_eq!(expected_tracks(&job()), ExpectedTracks { video: 1, audio: 2, subtitle: 4 });
    }

    #[test]
    fn expected_tracks_filters_unselected_languages() {
        let mut j = job();
        j.audio_langs = vec!["fre".into()];
        j.sub_langs = vec![];
        j.external_subs.clear();
        assert_eq!(expected_tracks(&j), ExpectedTracks { video: 1, audio: 1, subtitle: 0 });
    }

    #[test]
    fn expected_tracks_audio_falls_back_to_all_when_none_match() {
        // Même repli que build_ffmpeg_args (`-map 0:a`) : aucune langue ne correspond → tout est gardé.
        let mut j = job();
        j.audio_langs = vec!["ita".into()];
        assert_eq!(expected_tracks(&j).audio, 2);
    }

    #[test]
    fn expected_tracks_subtitles_have_no_fallback() {
        let mut j = job();
        j.sub_langs = vec!["ita".into()];
        assert_eq!(expected_tracks(&j).subtitle, 2); // seulement les 2 externes
    }

    #[test]
    fn expected_tracks_uses_overrides() {
        let mut j = job();
        j.audio_langs = vec!["eng".into()];
        j.audio_overrides.insert("1".into(), "eng".into());
        assert_eq!(expected_tracks(&j).audio, 1);
    }

    #[test]
    fn expected_tracks_video_is_single_stream() {
        let mut j = job();
        let mut extra = j.streams[0].clone();
        extra.index = 9;
        j.streams.push(extra);
        assert_eq!(expected_tracks(&j).video, 1);
        j.streams.retain(|s| s.codec_type != "video");
        assert_eq!(expected_tracks(&j).video, 0);
    }

    #[test]
    fn perfect_file_is_ok() {
        let r = evaluate(&job(), Ok(good()));
        assert_eq!(r.status, VerifyStatus::Ok);
        assert_eq!(r.checks.len(), 5);
        assert!(r.checks.iter().all(|c| c.status == VerifyStatus::Ok));
    }

    #[test]
    fn duration_within_tolerance_uses_the_widest_of_secs_and_pct() {
        let mut j = job(); // 5 s ou 0.5 % de 7200.5 = 36.0 s → tolérance effective 36.0 s
        let mut p = good();
        p.duration_secs = Some(7200.5 - 30.0);
        assert_eq!(status_of(&evaluate(&j, Ok(p.clone())), "duration"), VerifyStatus::Ok);
        p.duration_secs = Some(7200.5 - 40.0);
        assert_eq!(status_of(&evaluate(&j, Ok(p.clone())), "duration"), VerifyStatus::Failed);
        // pct à 0 → seule la tolérance en secondes compte
        j.verify_duration_tol_pct = 0.0;
        p.duration_secs = Some(7200.5 + 4.0);
        assert_eq!(status_of(&evaluate(&j, Ok(p.clone())), "duration"), VerifyStatus::Ok);
        p.duration_secs = Some(7200.5 + 6.0);
        assert_eq!(status_of(&evaluate(&j, Ok(p)), "duration"), VerifyStatus::Failed);
    }

    #[test]
    fn truncated_output_fails_overall() {
        let mut p = good();
        p.duration_secs = Some(3000.0);
        let r = evaluate(&job(), Ok(p));
        assert_eq!(r.status, VerifyStatus::Failed);
        assert!(r.checks.iter().find(|c| c.id == "duration").unwrap().message.contains("plus court"));
    }

    #[test]
    fn missing_duration_fails_and_unknown_source_duration_warns() {
        let mut p = good();
        p.duration_secs = None;
        assert_eq!(status_of(&evaluate(&job(), Ok(p)), "duration"), VerifyStatus::Failed);
        let mut j = job();
        j.duration_secs = 0.0;
        assert_eq!(status_of(&evaluate(&j, Ok(good())), "duration"), VerifyStatus::Warning);
    }

    #[test]
    fn missing_track_fails_extra_track_warns() {
        let mut p = good();
        p.audio = 1;
        let r = evaluate(&job(), Ok(p));
        assert_eq!(status_of(&r, "audio_tracks"), VerifyStatus::Failed);
        assert_eq!(r.status, VerifyStatus::Failed);

        let mut p = good();
        p.subtitle = 5;
        let r = evaluate(&job(), Ok(p));
        assert_eq!(status_of(&r, "subtitle_tracks"), VerifyStatus::Warning);
        assert_eq!(r.status, VerifyStatus::Warning);
    }

    #[test]
    fn probe_error_fails_with_single_check() {
        let r = evaluate(&job(), Err("moov atom not found".into()));
        assert_eq!(r.status, VerifyStatus::Failed);
        assert_eq!(r.checks.len(), 1);
        assert_eq!(r.checks[0].id, "probe");
        assert!(r.checks[0].message.contains("moov atom"));
    }

    #[test]
    fn probe_stderr_on_success_is_a_warning() {
        let mut p = good();
        p.stderr = "[matroska] Cues missing\nsecond line".into();
        let r = evaluate(&job(), Ok(p));
        assert_eq!(status_of(&r, "probe"), VerifyStatus::Warning);
        assert_eq!(r.status, VerifyStatus::Warning);
        assert!(!r.checks[0].message.contains("second line"));
    }

    #[test]
    fn insane_tolerances_fall_back_to_defaults() {
        let mut j = job();
        j.verify_duration_tol_secs = f64::NAN;
        j.verify_duration_tol_pct = -3.0;
        let mut p = good();
        p.duration_secs = Some(7200.5 + 1.0);
        assert_eq!(status_of(&evaluate(&j, Ok(p)), "duration"), VerifyStatus::Ok);
    }

    #[test]
    fn parse_probe_counts_streams_and_skips_attached_pics() {
        let json = br#"{
          "streams": [
            {"codec_type":"video","disposition":{"attached_pic":0}},
            {"codec_type":"video","disposition":{"attached_pic":1}},
            {"codec_type":"audio"},{"codec_type":"audio"},
            {"codec_type":"subtitle"},
            {"codec_type":"attachment"}
          ],
          "format": {"duration":"7200.480000"}
        }"#;
        let p = parse_probe(json, String::new()).unwrap();
        assert_eq!((p.video, p.audio, p.subtitle), (1, 2, 1));
        assert!((p.duration_secs.unwrap() - 7200.48).abs() < 1e-9);
    }

    #[test]
    fn parse_probe_rejects_garbage_and_empty_streams() {
        assert!(parse_probe(b"not json", String::new()).is_err());
        assert!(parse_probe(br#"{"streams":[],"format":{}}"#, String::new()).is_err());
        assert!(parse_probe(br#"{"format":{}}"#, String::new()).is_err());
    }

    #[test]
    fn missing_output_file_is_reported() {
        let e = probe_file(Path::new("ffprobe"), Path::new("/definitely/not/here.mkv")).unwrap_err();
        assert!(e.contains("introuvable"));
    }

    #[test]
    fn report_roundtrips_through_json_with_lowercase_status() {
        let r = evaluate(&job(), Ok(good()));
        let s = serde_json::to_string(&r).unwrap();
        assert!(s.contains(r#""status":"ok""#));
        assert_eq!(serde_json::from_str::<VerifyReport>(&s).unwrap(), r);
    }
}

/// Garde-fou : `expected_tracks` doit rester identique à ce que `build_ffmpeg_args` mappe vraiment.
#[cfg(test)]
mod drift {
    use super::*;

    fn fixture() -> EncodeJob {
        serde_json::from_str(include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../shared/encode_job_contract.json"
        )))
        .expect("fixture EncodeJob")
    }

    /// Pistes réellement mappées par la commande FFmpeg.
    fn mapped(job: &EncodeJob) -> ExpectedTracks {
        let (args, _) = crate::services::media::build_ffmpeg_args(job);
        let maps: Vec<String> = args
            .windows(2)
            .filter(|w| w[0] == "-map")
            .map(|w| w[1].clone())
            .collect();
        let internal = |ty: &str| {
            job.streams
                .iter()
                .filter(|s| s.codec_type == ty && maps.contains(&format!("0:{}", s.index)))
                .count() as u32
        };
        let audio = if maps.iter().any(|m| m == "0:a") {
            job.streams.iter().filter(|s| s.codec_type == "audio").count() as u32
        } else {
            internal("audio")
        };
        let external = maps.iter().filter(|m| !m.starts_with("0:") && m.ends_with(":s:0")).count() as u32;
        ExpectedTracks {
            video: maps.iter().filter(|m| m.as_str() == "0:v:0").count() as u32,
            audio,
            subtitle: internal("subtitle") + external,
        }
    }

    #[test]
    fn expected_matches_real_mapping() {
        let base = fixture();
        assert_eq!(expected_tracks(&base), mapped(&base), "fixture");

        let mut fallback = fixture();
        fallback.audio_langs = vec!["ita".into()];
        assert_eq!(expected_tracks(&fallback), mapped(&fallback), "fallback audio");

        let mut fewer = fixture();
        fewer.audio_langs = vec!["fre".into()];
        fewer.sub_langs = vec!["eng".into()];
        fewer.external_subs.clear();
        assert_eq!(expected_tracks(&fewer), mapped(&fewer), "langues filtrées");

        let mut overridden = fixture();
        overridden.audio_langs = vec!["eng".into()];
        overridden.audio_overrides.insert("1".into(), "eng".into());
        assert_eq!(expected_tracks(&overridden), mapped(&overridden), "override audio");
    }
}