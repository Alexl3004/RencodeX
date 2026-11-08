//! Tests — sonde de lecture, plan des extraits, arguments ffmpeg, cache et nettoyage.
//! La génération réelle (ffmpeg) n'est exécutée que si ffmpeg est disponible (`RENCODEX_FFMPEG_PATH` ou PATH).

use rencodex::services::media::playback_probe::parse_playback_probe;
use rencodex::services::media::proxy::*;
use serde_json::json;
use std::time::Duration;
use tokio_util::sync::CancellationToken;

fn fixture(vcodec: &str, acodecs: &[&str], fmt: &str, start: &str) -> serde_json::Value {
    let mut streams = vec![json!({"codec_type":"video","codec_name":vcodec,"disposition":{"attached_pic":0}})];
    for (i, a) in acodecs.iter().enumerate() {
        streams.push(json!({"codec_type":"audio","codec_name":a,"channels":6,"tags":{"language": if i==0 {"jpn"} else {"fre"}}}));
    }
    json!({"streams":streams,"format":{"format_name":fmt,"duration":"1440.5","start_time":start}})
}

#[test]
fn sonde_h264_aac_mp4() {
    let p = parse_playback_probe(&fixture("h264", &["aac"], "mov,mp4,m4a,3gp,3g2,mj2", "0.000000")).unwrap();
    assert_eq!((p.video_codec.as_str(), p.audio_codecs.as_slice()), ("h264", &["aac".to_string()][..]));
    assert!(p.has_audio);
    assert_eq!(p.duration, 1440.5);
}

#[test]
fn sonde_hevc_ac3_multi_pistes() {
    let p = parse_playback_probe(&fixture("hevc", &["ac3", "eac3"], "matroska,webm", "0")).unwrap();
    assert_eq!(p.video_codec, "hevc");
    assert_eq!(p.audio_tracks.len(), 2);
    assert_eq!(p.audio_tracks[1].index, 1);
    assert_eq!(p.audio_tracks[1].language, "fre");
}

#[test]
fn sonde_start_time_non_nul_et_sans_audio() {
    let p = parse_playback_probe(&fixture("h264", &[], "matroska,webm", "0.500000")).unwrap();
    assert_eq!(p.start_time, 0.5);
    assert!(!p.has_audio);
}

#[test]
fn sonde_sans_video_est_une_erreur() {
    let j = json!({"streams":[{"codec_type":"audio","codec_name":"aac"}],"format":{"format_name":"x","duration":"10"}});
    assert!(parse_playback_probe(&j).is_err());
}

#[test]
fn plan_trois_extraits_sur_un_long_fichier() {
    let plan = plan_extracts(1_440_000);
    assert_eq!(plan.len(), 3);
    assert_eq!(plan[0], (0, EXTRACT_MS));
    assert_eq!(plan[1].0, 720_000 - EXTRACT_MS / 2);
    assert_eq!(plan[2], (1_440_000 - EXTRACT_MS, EXTRACT_MS));
}

#[test]
fn plan_fichier_court_un_seul_extrait() {
    assert_eq!(plan_extracts(90_000), vec![(0, 90_000)]);
}

#[test]
fn arguments_ffmpeg_seek_avant_input_et_piste_optionnelle() {
    let a = build_extract_args("in.mkv", 1, 720_500, 150_000, "o.mp4.part");
    let pos = |x: &str| a.iter().position(|v| v == x).unwrap();
    assert!(pos("-ss") < pos("-i"));
    assert_eq!(a[pos("-ss") + 1], "720.500");
    assert!(a.contains(&"0:a:1?".to_string()));
    assert_eq!(a[pos("-f") + 1], "mp4");
    assert_eq!(a.last().unwrap(), "o.mp4.part");
}

#[test]
fn purge_supprime_les_part_et_les_vieux_dossiers() {
    let d = tempfile::tempdir().unwrap();
    let frais = d.path().join("frais");
    let vieux = d.path().join("vieux");
    std::fs::create_dir_all(&frais).unwrap();
    std::fs::create_dir_all(&vieux).unwrap();
    std::fs::write(frais.join("extract_0.mp4.part"), b"x").unwrap();
    std::fs::write(frais.join("extract_0.mp4"), b"x").unwrap();
    // max_age nul : tout dossier est « vieux » sauf si on laisse de la marge.
    purge_dir(d.path(), Duration::from_secs(3600));
    assert!(!frais.join("extract_0.mp4.part").exists(), ".part orphelin supprimé");
    assert!(frais.join("extract_0.mp4").exists(), "dossier récent conservé");
    purge_dir(d.path(), Duration::ZERO);
    assert!(!frais.exists() && !vieux.exists());
}

#[test]
fn cache_hit_seulement_si_tous_les_fichiers_existent() {
    let d = tempfile::tempdir().unwrap();
    let f = d.path().join("extract_0.mp4");
    std::fs::write(&f, b"x").unwrap();
    let list = vec![ProxyExtract { index: 0, path: f.to_string_lossy().into(), t_start_ms: 0, duration_ms: 1000 }];
    std::fs::write(d.path().join("manifest.json"), serde_json::to_string(&list).unwrap()).unwrap();
    assert_eq!(read_cached(d.path()), Some(list));
    std::fs::remove_file(&f).unwrap();
    assert!(read_cached(d.path()).is_none());
}

#[test]
fn cle_de_cache_depend_de_la_piste_audio() {
    let d = tempfile::tempdir().unwrap();
    let f = d.path().join("a.mkv");
    std::fs::write(&f, b"x").unwrap();
    assert_ne!(cache_key(&f, 0), cache_key(&f, 1));
    assert_eq!(cache_key(&f, 0), cache_key(&f, 0));
}

fn ffmpeg() -> Option<String> {
    let p = std::env::var("RENCODEX_FFMPEG_PATH").unwrap_or_else(|_| "ffmpeg".into());
    std::process::Command::new(&p).arg("-version").output().ok().filter(|o| o.status.success()).map(|_| p)
}

#[tokio::test]
async fn generation_reelle_trois_extraits_puis_annulation() {
    let Some(ff) = ffmpeg() else { eprintln!("ffmpeg absent : test ignoré"); return };
    let d = tempfile::tempdir().unwrap();
    let src = d.path().join("src.mkv");
    // Fixture : 400 s de mire + sinus, très basse définition.
    let ok = std::process::Command::new(&ff)
        .args(["-y", "-f", "lavfi", "-i", "testsrc=s=64x48:r=5:d=400", "-f", "lavfi", "-i", "sine=d=400",
               "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac", "-shortest"])
        .arg(&src).output().map(|o| o.status.success()).unwrap_or(false);
    assert!(ok, "fixture non générée");

    let seen = std::sync::Mutex::new(0u32);
    let out = generate_proxy_extracts(&ff, src.clone(), 0, 400_000, d.path().join("c1"), false, CancellationToken::new(),
        |_| *seen.lock().unwrap() += 1, |_| {}).await.unwrap();
    assert_eq!(out.len(), 3);
    assert!(out.iter().all(|e| std::path::Path::new(&e.path).is_file() && e.duration_ms == EXTRACT_MS));
    assert!(*seen.lock().unwrap() > 0, "progression émise");

    // Annulation : jeton déjà annulé → aucun .part ne reste.
    let t = CancellationToken::new();
    t.cancel();
    let r = generate_proxy_extracts(&ff, src, 0, 400_000, d.path().join("c2"), false, t, |_| {}, |_| {}).await;
    assert!(r.is_err());
    let restes = std::fs::read_dir(d.path().join("c2")).map(|r| r.flatten().filter(|e| e.path().extension().map_or(false, |x| x == "part")).count()).unwrap_or(0);
    assert_eq!(restes, 0);
}
