//! Tests — score de qualité optionnel (VMAF / SSIM).
//!
//! - parsing de la sortie FFmpeg (`parse_quality_score`) sur des logs réalistes ;
//! - construction de la commande de calcul (`build_quality_args`) ;
//! - persistance SeaORM (migration + insertion + relecture) sur une base SQLite EN MÉMOIRE :
//!   aucun global du crate (`db::DB`) n'est touché, aucun FFmpeg n'est lancé.

use rencodex::db;
use rencodex::entities::{encoded_files};
use rencodex::models::{EncodeSession, };
use rencodex::services::quality::{
    build_quality_args, build_window_quality_args, parse_quality_score, parse_video_size,
    QualityMetric,
};
use sea_orm::{
    ConnectOptions, ConnectionTrait, Database,
    DatabaseConnection, EntityTrait, QueryOrder,
};

// ─── Parsing ─────────────────────────────────────────────────────────────────

const VMAF_LOG: &str = "\
ffmpeg version 7.0 Copyright (c) 2000-2024 the FFmpeg developers
Input #0, matroska,webm, from 'out.mkv':
Stream mapping:
  Stream #0:0 (hevc) -> setpts:default
[Parsed_libvmaf_3 @ 0x55d0c8a1b2c0] VMAF score: 95.123456
frame=  240 fps= 60 q=-0.0 Lsize=N/A time=00:00:10.00 bitrate=N/A speed=2.5x
";

const SSIM_LOG: &str = "\
Stream mapping:
  Stream #0:0 (hevc) -> setpts:default
[Parsed_ssim_3 @ 0x5581d7e0a3c0] SSIM Y:0.987654 (19.08) U:0.991234 (20.58) V:0.990001 (20.00) All:0.988543 (19.41)
frame=  240 fps= 80 q=-0.0 Lsize=N/A time=00:00:10.00 bitrate=N/A speed=3.4x
";

#[test]
fn parses_vmaf_score() {
    let s = parse_quality_score(QualityMetric::Vmaf, VMAF_LOG).expect("score VMAF");
    assert!((s - 95.123_46).abs() < 1e-4, "{s}");
}

#[test]
fn parses_ssim_all_channel_score() {
    let s = parse_quality_score(QualityMetric::Ssim, SSIM_LOG).expect("score SSIM");
    assert!((s - 0.988543).abs() < 1e-5, "{s}");
    // Sortie identique : « (inf) » en dB, score 1.0.
    let perfect = "[Parsed_ssim_3 @ 0x1] SSIM Y:1.000000 (inf) U:1.000000 (inf) V:1.000000 (inf) All:1.000000 (inf)";
    assert_eq!(parse_quality_score(QualityMetric::Ssim, perfect), Some(1.0));
}

#[test]
fn last_matching_line_wins() {
    let log = "VMAF score: 80.0\nVMAF score: 91.25\n";
    assert_eq!(parse_quality_score(QualityMetric::Vmaf, log), Some(91.25));
}

#[test]
fn parsing_rejects_missing_garbage_and_out_of_range() {
    for log in ["", "frame=1 fps=1\n", "VMAF score: abc", "VMAF score: nan", "VMAF score: 140.0", "VMAF score: -3"] {
        assert_eq!(parse_quality_score(QualityMetric::Vmaf, log), None, "{log:?}");
    }
    for log in ["", "SSIM Y:0.9 (1.0)", "SSIM All:1.7 (x)", "All:0.98 sans le mot-clé", "SSIM All:-0.2 (x)"] {
        assert_eq!(parse_quality_score(QualityMetric::Ssim, log), None, "{log:?}");
    }
    // Un log VMAF n'est pas un log SSIM (et inversement) ; « none » ne parse rien.
    assert_eq!(parse_quality_score(QualityMetric::Ssim, VMAF_LOG), None);
    assert_eq!(parse_quality_score(QualityMetric::Vmaf, SSIM_LOG), None);
    assert_eq!(parse_quality_score(QualityMetric::None, VMAF_LOG), None);
}

// ─── Commande FFmpeg ─────────────────────────────────────────────────────────

fn filter_graph(a: &[String]) -> &str {
    let i = a.iter().position(|x| x == "-filter_complex").expect("-filter_complex");
    &a[i + 1]
}

#[test]
fn vmaf_command_compares_output_to_source() {
    let a = build_quality_args(QualityMetric::Vmaf, "D:\\out\\Film.mkv", "D:\\in\\Film.mkv", None, 6).unwrap();
    // Ordre des inputs : sortie (distorted) PUIS source (reference).
    let ins: Vec<&str> = a.windows(2).filter(|w| w[0] == "-i").map(|w| w[1].as_str()).collect();
    assert_eq!(ins, vec!["D:\\out\\Film.mkv", "D:\\in\\Film.mkv"]);
    let g = filter_graph(&a);
    assert!(g.contains("[dist][ref]libvmaf=n_threads=6"), "{g}");
    assert!(g.contains("[0:v:0]setpts=PTS-STARTPTS[dist]"), "{g}");
    assert!(g.contains("[1:v:0]setpts=PTS-STARTPTS[ref]"), "{g}");
    // Rien d'autre que la vidéo n'est décodé ; sortie nulle.
    for flag in ["-an", "-sn", "-dn"] {
        assert!(a.iter().any(|x| x == flag), "{flag} absent : {a:?}");
    }
    assert!(a.windows(2).any(|w| w[0] == "-f" && w[1] == "null"));
    assert_eq!(a.last().unwrap(), "-");
}

// ─── Sérialisation des résultats ─────────────────────────────────────────────

#[test]
fn legacy_session_json_still_deserializes() {
    // Stats sauvegardées avant l'ajout des champs de qualité.
    let s: EncodeSession =
        serde_json::from_str(r#"{"date":"2025-01-01","files":2,"ratio_pct":40.0,"saved_mb":10.0,"encode_secs":5.0}"#).unwrap();
    assert_eq!((s.quality_metric, s.quality_score), (None, None));
}

// ─── Persistance SeaORM (SQLite en mémoire) ──────────────────────────────────

/// Base en mémoire, UNE seule connexion (sinon chaque connexion aurait sa propre base `:memory:`).
async fn memory_db() -> DatabaseConnection {
    let mut opt = ConnectOptions::new("sqlite::memory:");
    opt.max_connections(1).min_connections(1).sqlx_logging(false);
    let db = Database::connect(opt).await.expect("connexion SQLite mémoire");
    db::apply_migrations(&db).await.expect("migrations");
    db
}

async fn insert(db: &DatabaseConnection, name: &str, metric: Option<&str>, score: Option<f32>) {
    db::insert_encoded_file(db, name, 1000.0, 400.0, 3600.0, 600.0, 20, "p6", "encode", "hevc", metric, score, None)
        .await
        .expect("insertion");
}

async fn last_file(db: &DatabaseConnection) -> encoded_files::Model {
    encoded_files::Entity::find()
        .order_by_desc(encoded_files::Column::Id)
        .one(db)
        .await
        .unwrap()
        .expect("une ligne")
}

#[tokio::test]
async fn migrations_add_quality_columns_to_both_tables() {
    let db = memory_db().await;
    for table in ["encoded_files", "encode_sessions"] {
        let rows = db
            .query_all(sea_orm::Statement::from_string(
                db.get_database_backend(),
                format!("PRAGMA table_info({table})"),
            ))
            .await
            .unwrap();
        let cols: Vec<String> = rows.iter().map(|r| r.try_get::<String>("", "name").unwrap()).collect();
        assert!(cols.contains(&"quality_metric".to_string()), "{table} : {cols:?}");
        assert!(cols.contains(&"quality_score".to_string()), "{table} : {cols:?}");
    }
}

#[tokio::test]
async fn migration_upgrades_an_existing_database_and_keeps_its_rows() {
    // Base « d'avant » : schéma initial seulement, avec une ligne d'historique.
    let mut opt = ConnectOptions::new("sqlite::memory:");
    opt.max_connections(1).min_connections(1).sqlx_logging(false);
    let db = Database::connect(opt).await.unwrap();
    for stmt in include_str!("../src/migrations/m20240101_000001_init.sql")
        .lines()
        .filter(|l| !l.trim_start().starts_with("--"))
        .collect::<Vec<_>>()
        .join("\n")
        .split(';')
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        // Le fichier d'init embarque des ALTER déjà couverts par les CREATE : « duplicate column »
        // est attendu (même tolérance que `db::apply_migrations`).
        if let Err(e) = db.execute_unprepared(stmt).await {
            assert!(e.to_string().contains("duplicate column"), "{stmt} : {e}");
        }
    }
    db.execute_unprepared(
        "INSERT INTO encoded_files (name, original_mb, encoded_mb, ratio_pct, duration_s, encoded_at) \
         VALUES ('ancien.mkv', 100, 50, 50, 60, '2024-01-01T00:00:00Z')",
    )
    .await
    .unwrap();

    db::apply_migrations(&db).await.expect("mise à niveau");

    let old = last_file(&db).await;
    assert_eq!(old.name, "ancien.mkv");
    assert_eq!((old.quality_metric, old.quality_score), (None, None));
    // Migration 000003 : une ligne d'avant reçoit le codec par défaut 'hevc'.
    assert_eq!(old.video_codec, "hevc");
    // Idempotence : rejouer toutes les migrations sur une base déjà migrée ne casse rien.
    db::apply_migrations(&db).await.expect("migrations rejouables");
}

#[tokio::test]
async fn never_stores_an_inconsistent_quality_value() {
    let db = memory_db().await;
    // Score sans métrique valide → rien (pas de score orphelin).
    insert(&db, "a.mkv", None, Some(90.0)).await;
    let r = last_file(&db).await;
    assert_eq!((r.quality_metric, r.quality_score), (None, None));
    insert(&db, "b.mkv", Some("psnr"), Some(40.0)).await;
    let r = last_file(&db).await;
    assert_eq!((r.quality_metric, r.quality_score), (None, None));
    // Score non fini → NULL, la métrique est gardée (calcul demandé mais sans résultat).
    insert(&db, "c.mkv", Some("vmaf"), Some(f32::NAN)).await;
    let r = last_file(&db).await;
    assert_eq!((r.quality_metric.as_deref(), r.quality_score), (Some("vmaf"), None));
    // Métrique à la casse libre → forme canonique.
    insert(&db, "d.mkv", Some("VMAF"), Some(88.0)).await;
    assert_eq!(last_file(&db).await.quality_metric.as_deref(), Some("vmaf"));
}

// ─── Seuil de qualité ────────────────────────────────────────────────────────

mod threshold {
    use rencodex::models::VerifyStatus;
    use rencodex::services::quality::{
        threshold_check, QualityMetric,
        ThresholdMode,
    };

    #[test]
    fn off_mode_or_disabled_metric_makes_no_check() {
        let c = |mode, score| threshold_check(QualityMetric::Vmaf, score, None, mode, 20, 100.0, 40.0);
        assert!(c(ThresholdMode::Off, Some(50.0)).is_none());
        assert!(c(ThresholdMode::Off, None).is_none());
        assert!(threshold_check(QualityMetric::None, Some(50.0), None, ThresholdMode::Fail, 20, 100.0, 40.0).is_none());
        assert!(threshold_check(QualityMetric::None, None, None, ThresholdMode::Fail, 20, 100.0, 40.0).is_none());
    }

    #[test]
    fn missing_score_warns_so_source_is_kept() {
        // Fail-closed : sans score, le critère existe (avertissement) et le rapport ne reste pas `Ok`.
        for mode in [ThresholdMode::Warn, ThresholdMode::Fail] {
            for score in [None, Some(f32::NAN), Some(f32::INFINITY)] {
                let c = threshold_check(QualityMetric::Vmaf, score, None, mode, 20, 100.0, 40.0).unwrap();
                assert_eq!(c.id, "quality");
                assert_eq!(c.status, VerifyStatus::Warning);
                assert!(c.message.contains("source conservée"));
            }
        }
    }

    #[test]
    fn score_at_or_above_threshold_is_ok() {
        let c = threshold_check(QualityMetric::Vmaf, Some(93.0), None, ThresholdMode::Fail, 20, 100.0, 40.0).unwrap();
        assert_eq!((c.id.as_str(), c.status), ("quality", VerifyStatus::Ok));
        let s = threshold_check(QualityMetric::Ssim, Some(0.99), None, ThresholdMode::Warn, 20, 100.0, 40.0).unwrap();
        assert_eq!(s.status, VerifyStatus::Ok);
    }

    #[test]
    fn below_threshold_warns_or_fails_by_mode() {
        let w = threshold_check(QualityMetric::Vmaf, Some(91.4), None, ThresholdMode::Warn, 20, 100.0, 40.0).unwrap();
        assert_eq!(w.status, VerifyStatus::Warning);
        assert_eq!((w.expected.as_str(), w.actual.as_str()), ("VMAF ≥ 93.0", "91.4"));
        let f = threshold_check(QualityMetric::Vmaf, Some(91.4), None, ThresholdMode::Fail, 20, 100.0, 40.0).unwrap();
        assert_eq!(f.status, VerifyStatus::Failed);
        let s = threshold_check(QualityMetric::Ssim, Some(0.9712), None, ThresholdMode::Fail, 20, 100.0, 40.0).unwrap();
        assert_eq!((s.status, s.expected.as_str(), s.actual.as_str()), (VerifyStatus::Failed, "SSIM ≥ 0.9800", "0.9712"));
    }

}

// ── Mesure ponctuelle d'une scène (lecteur) ──────────────────────────────────

#[test]
fn window_args_cut_the_same_window_in_both_files() {
    let a = build_window_quality_args(QualityMetric::Vmaf, "out.mkv", "src.mkv", 245.5, 10.0, None, 8).unwrap();
    let s = a.join(" ");
    assert!(s.starts_with("-hide_banner -nostdin -ss 245.500 -t 10.000 -i out.mkv -ss 245.500 -t 10.000 -i src.mkv "));
    assert!(s.contains("[0:v:0]setpts=PTS-STARTPTS[dist];[1:v:0]setpts=PTS-STARTPTS[ref];[dist][ref]libvmaf=n_threads=8"));
    assert!(s.ends_with("-an -sn -dn -f null -"));
}

#[test]
fn window_args_scale_the_output_to_the_source_size() {
    let a = build_window_quality_args(QualityMetric::Ssim, "out.mkv", "src.mkv", 0.0, 10.0, Some((1920, 1080)), 4).unwrap();
    let graph = &a[a.iter().position(|x| x == "-filter_complex").unwrap() + 1];
    assert_eq!(graph, "[0:v:0]setpts=PTS-STARTPTS,scale=1920:1080:flags=bicubic[dist];[1:v:0]setpts=PTS-STARTPTS[ref];[dist][ref]ssim");
}

#[test]
fn window_args_reject_empty_window_and_no_metric() {
    assert!(build_window_quality_args(QualityMetric::Vmaf, "o", "s", 5.0, 0.0, None, 8).is_none());
    assert!(build_window_quality_args(QualityMetric::None, "o", "s", 5.0, 10.0, None, 8).is_none());
    // début négatif ramené à 0, taille nulle ignorée
    let a = build_window_quality_args(QualityMetric::Vmaf, "o", "s", -3.0, 10.0, Some((0, 0)), 8).unwrap();
    assert_eq!(a[3], "0.000");
    assert!(!a.join(" ").contains("scale="));
}

// ─── Sortie réduite par le préréglage ───────────────────────────────────────

#[test]
fn encode_score_scales_the_output_to_the_source_size() {
    let a = build_quality_args(QualityMetric::Vmaf, "out.mkv", "src.mkv", Some((1280, 720)), 8).unwrap();
    assert_eq!(
        filter_graph(&a),
        "[0:v:0]setpts=PTS-STARTPTS,scale=1280:720:flags=bicubic[dist];[1:v:0]setpts=PTS-STARTPTS[ref];[dist][ref]libvmaf=n_threads=8"
    );
    // Définition inconnue : graphe d'origine (aucune mise à l'échelle).
    let b = build_quality_args(QualityMetric::Ssim, "out.mkv", "src.mkv", None, 8).unwrap();
    assert!(!filter_graph(&b).contains("scale="));
}

#[test]
fn video_size_is_read_from_ffprobe_csv() {
    assert_eq!(parse_video_size("1920x1080\n"), Some((1920, 1080)));
    assert_eq!(parse_video_size("\r\n 640x480,\r\n"), Some((640, 480)));
    assert_eq!(parse_video_size(""), None);
    assert_eq!(parse_video_size("0x0"), None);
    assert_eq!(parse_video_size("N/A"), None);
}
