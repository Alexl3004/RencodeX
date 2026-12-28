//! Tests — récap machine enregistré avec chaque lot (`encode_sessions`), relu tel quel.
//!
//! Base SQLite EN MÉMOIRE : aucun global du crate (`db::DB`) n'est touché.

use rencodex::db;
use rencodex::entities::encode_sessions;
use rencodex::models::{EncodeSession, MachineSummary};
use sea_orm::{ActiveModelTrait, ConnectOptions, ConnectionTrait, Database, DatabaseConnection, EntityTrait, QueryOrder};

async fn memory_db() -> DatabaseConnection {
    let mut opt = ConnectOptions::new("sqlite::memory:");
    opt.max_connections(1).min_connections(1).sqlx_logging(false);
    let db = Database::connect(opt).await.expect("connexion SQLite mémoire");
    db::apply_migrations(&db).await.expect("migrations");
    db
}

async fn store_and_reload(db: &DatabaseConnection, s: &EncodeSession) -> EncodeSession {
    db::session_to_row(s).insert(db).await.expect("insertion");
    last(db).await
}

async fn last(db: &DatabaseConnection) -> EncodeSession {
    let row = encode_sessions::Entity::find()
        .order_by_desc(encode_sessions::Column::Id)
        .one(db)
        .await
        .unwrap()
        .expect("une session");
    db::session_from_row(row)
}

fn session(machine: Option<MachineSummary>) -> EncodeSession {
    EncodeSession {
        date: "2026-12-27T10:00:00Z".into(),
        files: 2,
        ratio_pct: 40.0,
        saved_mb: 500.0,
        encode_secs: 600.0,
        video_codec: "h264".into(),
        quality_metric: Some("vmaf".into()),
        quality_score: Some(95.5),
        machine,
    }
}

#[tokio::test]
async fn machine_summary_survives_a_round_trip() {
    let db = memory_db().await;
    let machine = MachineSummary {
        cpu_temp_avg_c: Some(68),
        cpu_temp_max_c: Some(81),
        cpu_load_avg_pct: Some(42),
        gpu_temp_avg_c: Some(61),
        gpu_temp_max_c: Some(67),
        gpu_load_avg_pct: Some(0),
        encoder_load_avg_pct: Some(88),
    };
    let back = store_and_reload(&db, &session(Some(machine.clone()))).await;
    assert_eq!(back.machine, Some(machine));
    // Les autres champs du lot ne bougent pas.
    assert_eq!((back.files, back.video_codec.as_str(), back.quality_score), (2, "h264", Some(95.5)));
}

#[tokio::test]
async fn an_unreadable_value_stays_absent() {
    let db = memory_db().await;
    let machine = MachineSummary { gpu_temp_avg_c: Some(55), gpu_temp_max_c: Some(58), ..Default::default() };
    let back = store_and_reload(&db, &session(Some(machine.clone()))).await;
    assert_eq!(back.machine, Some(machine));
}

#[tokio::test]
async fn a_batch_without_measures_has_no_machine_summary() {
    let db = memory_db().await;
    assert_eq!(store_and_reload(&db, &session(None)).await.machine, None);
}

#[tokio::test]
async fn existing_batches_are_kept_by_the_migration() {
    // Base d'avant les colonnes, avec un lot ; la migration s'applique deux fois (chaque démarrage).
    let mut opt = ConnectOptions::new("sqlite::memory:");
    opt.max_connections(1).min_connections(1).sqlx_logging(false);
    let db = Database::connect(opt).await.unwrap();
    db.execute_unprepared(
        "CREATE TABLE encode_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL,
         files INTEGER NOT NULL DEFAULT 0, ratio_pct REAL NOT NULL DEFAULT 0, saved_mb REAL NOT NULL DEFAULT 0);
         INSERT INTO encode_sessions (date, files, ratio_pct, saved_mb) VALUES ('2026-10-01T08:00:00Z', 7, 30, 900);",
    )
    .await
    .unwrap();
    db::apply_migrations(&db).await.expect("première application");
    db::apply_migrations(&db).await.expect("seconde application");
    let back = last(&db).await;
    assert_eq!((back.files, back.saved_mb, back.machine), (7, 900.0, None));
}

#[test]
fn an_old_session_without_machine_is_still_read() {
    let s: EncodeSession = serde_json::from_str(r#"{"date":"2026-10-01","files":1}"#).unwrap();
    assert_eq!(s.machine, None);
    assert!(!serde_json::to_string(&s).unwrap().contains("machine"));
}
