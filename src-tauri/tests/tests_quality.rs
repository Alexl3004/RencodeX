//! Tests — score de qualité optionnel (VMAF / SSIM).
//!
//! - parsing de la sortie FFmpeg (`parse_quality_score`) sur des logs réalistes ;
//! - construction de la commande de calcul (`build_quality_args`) ;
//! - persistance SeaORM (migration + insertion + relecture) sur une base SQLite EN MÉMOIRE :
//!   aucun global du crate (`db::DB`) n'est touché, aucun FFmpeg n'est lancé.

use rencodex::db;
use rencodex::entities::{encode_sessions, encoded_files};
use rencodex::models::{EncodeSession, FileResult};
use rencodex::services::quality::{
    build_quality_args, mean_score, missing_filter_message, normalize_metric, parse_quality_score,
    QualityMetric,
};
use sea_orm::{
    ActiveModelTrait, ActiveValue::Set, ConnectOptions, ConnectionTrait, Database,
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
    assert!((s - 95.123456).abs() < 1e-4, "{s}");
}

#[test]
fn parses_vmaf_score_with_equals_sign_and_extremes() {
    // Anciennes versions : « VMAF score = … » ; bornes 0 et 100 valides.
    assert_eq!(parse_quality_score(QualityMetric::Vmaf, "VMAF score = 93.5\n"), Some(93.5));
    assert_eq!(parse_quality_score(QualityMetric::Vmaf, "VMAF score: 100.000000"), Some(100.0));
    assert_eq!(parse_quality_score(QualityMetric::Vmaf, "VMAF score: 0.000000"), Some(0.0));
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
fn parsing_tolerates_windows_line_endings() {
    let log = VMAF_LOG.replace('\n', "\r\n");
    let s = parse_quality_score(QualityMetric::Vmaf, &log).expect("CRLF");
    assert!((s - 95.123456).abs() < 1e-4);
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

#[test]
fn detects_a_ffmpeg_build_without_libvmaf() {
    let log = "[AVFilterGraph @ 0x1] No such filter: 'libvmaf'\nError initializing complex filters.";
    let msg = missing_filter_message(QualityMetric::Vmaf, log).expect("message");
    assert!(msg.contains("libvmaf"), "{msg}");
    assert!(missing_filter_message(QualityMetric::Vmaf, VMAF_LOG).is_none());
}

// ─── Métrique / contrat ──────────────────────────────────────────────────────

#[test]
fn metric_values_follow_the_contract() {
    assert_eq!(QualityMetric::parse(Some("vmaf")), QualityMetric::Vmaf);
    assert_eq!(QualityMetric::parse(Some(" SSIM ")), QualityMetric::Ssim);
    for raw in [None, Some("none"), Some(""), Some("psnr"), Some("VMAF2")] {
        assert_eq!(QualityMetric::parse(raw), QualityMetric::None, "{raw:?}");
    }
    assert_eq!(normalize_metric(Some("Vmaf")), "vmaf");
    assert_eq!(normalize_metric(Some("bogus")), "none");
    assert!(!QualityMetric::None.is_enabled());
}

#[test]
fn mean_score_averages_scored_files_only() {
    assert_eq!(mean_score(&[]), None);
    assert_eq!(mean_score(&[90.0, 95.0, 100.0]), Some(95.0));
}

// ─── Commande FFmpeg ─────────────────────────────────────────────────────────

fn filter_graph(a: &[String]) -> &str {
    let i = a.iter().position(|x| x == "-filter_complex").expect("-filter_complex");
    &a[i + 1]
}

#[test]
fn vmaf_command_compares_output_to_source() {
    let a = build_quality_args(QualityMetric::Vmaf, "D:\\out\\Film.mkv", "D:\\in\\Film.mkv", 6).unwrap();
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

#[test]
fn ssim_command_uses_the_ssim_filter() {
    let a = build_quality_args(QualityMetric::Ssim, "o.mkv", "s.mkv", 4).unwrap();
    let g = filter_graph(&a);
    assert!(g.ends_with("[dist][ref]ssim"), "{g}");
    assert!(!g.contains("libvmaf"), "{g}");
}

#[test]
fn no_metric_builds_no_command_and_threads_are_at_least_one() {
    assert!(build_quality_args(QualityMetric::None, "o", "s", 4).is_none());
    let a = build_quality_args(QualityMetric::Vmaf, "o", "s", 0).unwrap();
    assert!(filter_graph(&a).contains("n_threads=1"));
}

// ─── Sérialisation des résultats ─────────────────────────────────────────────

#[test]
fn file_result_omits_quality_when_not_requested() {
    let mut fr = FileResult {
        job_id: "j".into(), path: "in.mkv".into(), name: "in.mkv".into(), status: "ok".into(),
        original_mb: 1.0, encoded_mb: 0.5, duration_secs: 10.0, encode_secs: 2.0,
        error_msg: None, verify: None, size_guard: None, source_action: None,
        quality_metric: None, quality_score: None,
    };
    let v = serde_json::to_value(&fr).unwrap();
    assert!(v.get("quality_metric").is_none() && v.get("quality_score").is_none());

    fr.quality_metric = Some("vmaf".into());
    fr.quality_score = Some(95.5);
    let v = serde_json::to_value(&fr).unwrap();
    assert_eq!(v["quality_metric"], "vmaf");
    assert_eq!(v["quality_score"], 95.5);
}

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
    db::insert_encoded_file(db, name, 1000.0, 400.0, 3600.0, 600.0, 20, "p6", "encode", metric, score)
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
async fn migrations_are_idempotent() {
    let db = memory_db().await;
    db::apply_migrations(&db).await.expect("2e application : colonnes déjà présentes");
    db::apply_migrations(&db).await.expect("3e application");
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
}

#[tokio::test]
async fn stores_a_vmaf_score() {
    let db = memory_db().await;
    insert(&db, "Film.mkv", Some("vmaf"), Some(95.25)).await;
    let row = last_file(&db).await;
    assert_eq!(row.quality_metric.as_deref(), Some("vmaf"));
    assert_eq!(row.quality_score, Some(95.25));
    // Les autres colonnes ne sont pas perturbées.
    assert_eq!((row.name.as_str(), row.crf, row.preset.as_str()), ("Film.mkv", 20, "p6"));
}

#[tokio::test]
async fn stores_an_ssim_score() {
    let db = memory_db().await;
    insert(&db, "Serie.mkv", Some("ssim"), Some(0.9885)).await;
    let row = last_file(&db).await;
    assert_eq!(row.quality_metric.as_deref(), Some("ssim"));
    assert!((row.quality_score.unwrap() - 0.9885).abs() < 1e-6);
}

#[tokio::test]
async fn stores_null_when_quality_is_disabled() {
    let db = memory_db().await;
    insert(&db, "Sans.mkv", None, None).await;
    let row = last_file(&db).await;
    assert_eq!((row.quality_metric, row.quality_score), (None, None));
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

#[tokio::test]
async fn stores_the_session_average_score() {
    let db = memory_db().await;
    let avg = mean_score(&[94.0, 96.0]);
    encode_sessions::ActiveModel {
        date: Set("2025-06-01".into()),
        files: Set(2),
        ratio_pct: Set(55.0),
        saved_mb: Set(1200.0),
        encode_secs: Set(900.0),
        quality_metric: Set(Some("vmaf".into())),
        quality_score: Set(avg),
        ..Default::default()
    }
    .insert(&db)
    .await
    .unwrap();
    // Session sans calcul de qualité.
    encode_sessions::ActiveModel {
        date: Set("2025-06-02".into()),
        files: Set(1),
        ratio_pct: Set(30.0),
        saved_mb: Set(300.0),
        encode_secs: Set(100.0),
        quality_metric: Set(None),
        quality_score: Set(None),
        ..Default::default()
    }
    .insert(&db)
    .await
    .unwrap();

    let rows = encode_sessions::Entity::find()
        .order_by_asc(encode_sessions::Column::Id)
        .all(&db)
        .await
        .unwrap();
    assert_eq!((rows[0].quality_metric.as_deref(), rows[0].quality_score), (Some("vmaf"), Some(95.0)));
    assert_eq!((rows[1].quality_metric.clone(), rows[1].quality_score), (None, None));
}

// ─── Seuil de qualité ────────────────────────────────────────────────────────

mod threshold {
    use rencodex::models::VerifyStatus;
    use rencodex::services::quality::{
        default_threshold, effective_threshold, retry_suggestion, threshold_check, QualityMetric,
        ThresholdMode,
    };

    #[test]
    fn mode_parsing_defaults_to_off() {
        assert_eq!(ThresholdMode::parse("warn"), ThresholdMode::Warn);
        assert_eq!(ThresholdMode::parse(" FAIL "), ThresholdMode::Fail);
        assert_eq!(ThresholdMode::parse(""), ThresholdMode::Off);
        assert_eq!(ThresholdMode::parse("off"), ThresholdMode::Off);
        assert_eq!(ThresholdMode::parse("abort"), ThresholdMode::Off);
    }

    #[test]
    fn default_and_effective_thresholds() {
        assert_eq!(default_threshold(QualityMetric::Vmaf), Some(93.0));
        assert_eq!(default_threshold(QualityMetric::Ssim), Some(0.98));
        assert_eq!(default_threshold(QualityMetric::None), None);
        assert_eq!(effective_threshold(QualityMetric::Vmaf, Some(95.0)), Some(95.0));
        assert_eq!(effective_threshold(QualityMetric::Vmaf, None), Some(93.0));
        // Hors plage / corrompu → défaut (ex. « 93 » saisi pour du SSIM).
        assert_eq!(effective_threshold(QualityMetric::Ssim, Some(93.0)), Some(0.98));
        assert_eq!(effective_threshold(QualityMetric::Vmaf, Some(-1.0)), Some(93.0));
        assert_eq!(effective_threshold(QualityMetric::Vmaf, Some(f64::NAN)), Some(93.0));
        assert_eq!(effective_threshold(QualityMetric::None, Some(90.0)), None);
    }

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

    #[test]
    fn custom_threshold_is_used() {
        let c = threshold_check(QualityMetric::Vmaf, Some(94.0), Some(96.0), ThresholdMode::Warn, 20, 100.0, 40.0).unwrap();
        assert_eq!(c.status, VerifyStatus::Warning);
    }

    #[test]
    fn retry_suggestion_lowers_crf_when_size_allows() {
        // 40 Mo × 1,122² ≈ 50,4 Mo < 100 Mo : on peut proposer CRF 20 → 18.
        let r = retry_suggestion(20, 100.0, 40.0).unwrap();
        assert_eq!(r.new_crf, 18);
        assert!(r.fits_size_guard);
        assert!((r.estimated_mb.unwrap() - 50.4).abs() < 0.2, "{:?}", r.estimated_mb);
        let c = threshold_check(QualityMetric::Vmaf, Some(90.0), None, ThresholdMode::Warn, 20, 100.0, 40.0).unwrap();
        assert!(c.message.contains("CRF 20 → 18"), "{}", c.message);
    }

    #[test]
    fn retry_suggestion_is_withheld_when_it_would_trip_the_size_guard() {
        // 85 Mo × 1,26 ≈ 107 Mo ≥ 100 Mo : le garde-fou « sortie ≥ source » se déclencherait.
        let r = retry_suggestion(20, 100.0, 85.0).unwrap();
        assert!(!r.fits_size_guard);
        let c = threshold_check(QualityMetric::Vmaf, Some(90.0), None, ThresholdMode::Warn, 20, 100.0, 85.0).unwrap();
        assert!(c.message.contains("au moins autant que la source"), "{}", c.message);
        assert!(!c.message.contains("Relancez"), "{}", c.message);
    }

    #[test]
    fn retry_suggestion_edge_cases() {
        assert!(retry_suggestion(0, 100.0, 40.0).is_none());
        assert_eq!(retry_suggestion(1, 100.0, 40.0).unwrap().new_crf, 0);
        // Tailles inconnues : on propose quand même, sans estimation.
        let r = retry_suggestion(22, 0.0, 40.0).unwrap();
        assert_eq!((r.new_crf, r.estimated_mb, r.fits_size_guard), (20, None, true));
        let c = threshold_check(QualityMetric::Vmaf, Some(90.0), None, ThresholdMode::Warn, 0, 100.0, 40.0).unwrap();
        assert!(c.message.contains("déjà au minimum"), "{}", c.message);
    }
}
