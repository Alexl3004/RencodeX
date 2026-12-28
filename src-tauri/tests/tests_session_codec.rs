//! Tests — codec enregistré par `encode_sessions` et utilisé comme clé de l'historique d'estimation.
//!
//! Base SQLite EN MÉMOIRE : aucun global du crate (`db::DB`) n'est touché.

use rencodex::db;
use rencodex::entities::encode_sessions;
use rencodex::models::EncodeSession;
use rencodex::services::disk_space::{history_codec, EstimateJob};
use sea_orm::{
    ActiveModelTrait, ConnectOptions, ConnectionTrait, Database, DatabaseConnection, EntityTrait,
    QueryOrder, Set,
};

async fn memory_db() -> DatabaseConnection {
    let mut opt = ConnectOptions::new("sqlite::memory:");
    opt.max_connections(1).min_connections(1).sqlx_logging(false);
    let db = Database::connect(opt).await.expect("connexion SQLite mémoire");
    db::apply_migrations(&db).await.expect("migrations");
    db
}

async fn last_session(db: &DatabaseConnection) -> encode_sessions::Model {
    encode_sessions::Entity::find()
        .order_by_desc(encode_sessions::Column::Id)
        .one(db)
        .await
        .unwrap()
        .expect("une session")
}

#[tokio::test]
async fn session_stores_its_video_codec() {
    let db = memory_db().await;
    for codec in ["h264", "mixed"] {
        encode_sessions::ActiveModel {
            date: Set("2026-10-20T10:00:00Z".to_string()),
            files: Set(2),
            ratio_pct: Set(40.0),
            saved_mb: Set(500.0),
            encode_secs: Set(60.0),
            video_codec: Set(codec.to_string()),
            ..Default::default()
        }
        .insert(&db)
        .await
        .expect("insertion");
        assert_eq!(last_session(&db).await.video_codec, codec);
    }
}

#[tokio::test]
async fn session_without_codec_defaults_to_hevc() {
    // Ligne écrite sans la colonne (ancien code / base d'avant la migration) → 'hevc'.
    let db = memory_db().await;
    db.execute_unprepared(
        "INSERT INTO encode_sessions (date, files, ratio_pct, saved_mb, encode_secs) \
         VALUES ('2024-01-01T00:00:00Z', 3, 55.0, 900.0, 120.0)",
    )
    .await
    .unwrap();
    assert_eq!(last_session(&db).await.video_codec, "hevc");
    // Rejouer les migrations ne casse rien (ALTER déjà appliqué).
    db::apply_migrations(&db).await.expect("migrations rejouables");
}

#[tokio::test]
async fn encoded_file_remembers_whether_its_source_was_compact() {
    use rencodex::entities::encoded_files;
    let db = memory_db().await;
    for compact in [Some(true), Some(false), None] {
        db::insert_encoded_file(&db, "a.mkv", 100.0, 90.0, 60.0, 10.0, 28, "p5", "encode", "hevc", None, None, compact)
            .await
            .expect("insertion");
    }
    let rows = encoded_files::Entity::find().order_by_asc(encoded_files::Column::Id).all(&db).await.unwrap();
    assert_eq!(rows.iter().map(|r| r.source_compact).collect::<Vec<_>>(), [Some(1), Some(0), None]);
}

#[test]
fn legacy_session_json_deserializes_as_hevc() {
    let s: EncodeSession = serde_json::from_str(
        r#"{"date":"2025-01-01","files":2,"ratio_pct":40.0,"saved_mb":10.0,"encode_secs":5.0}"#,
    )
    .unwrap();
    assert_eq!(s.video_codec, "hevc");
    let s: EncodeSession = serde_json::from_str(
        r#"{"date":"2025-01-01","files":2,"ratio_pct":40.0,"saved_mb":10.0,"encode_secs":5.0,"video_codec":"h264"}"#,
    )
    .unwrap();
    assert_eq!(s.video_codec, "h264");
}

#[test]
fn history_codec_only_distinguishes_h264() {
    assert_eq!(history_codec("h264"), "h264");
    assert_eq!(history_codec(" H264 "), "h264");
    assert_eq!(history_codec("hevc"), "hevc");
    // Ancien front (champ absent), valeur inconnue ou « mixed » : clé HEVC, comme les anciennes lignes.
    assert_eq!(history_codec(""), "hevc");
    assert_eq!(history_codec("av1"), "hevc");
}

#[test]
fn estimate_job_without_codec_is_accepted() {
    let j: EstimateJob = serde_json::from_str(r#"{"size_mb":100.0,"video_mode":"encode","crf":22,"preset":"p5"}"#).unwrap();
    assert_eq!(history_codec(&j.video_codec), "hevc");
    let j: EstimateJob = serde_json::from_str(r#"{"size_mb":100.0,"video_codec":"h264"}"#).unwrap();
    assert_eq!(history_codec(&j.video_codec), "h264");
}
