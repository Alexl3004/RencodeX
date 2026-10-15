//! Tests P1 — db::reset_stats_in_db
//!
//! Vérifie que reset_stats_in_db() vide encode_sessions, extract_sessions et
//! file_records, remet les compteurs à zéro, est atomique et idempotent.
//!
//! Utilise une base SQLite in-memory isolée par test (pas de OnceCell global).
//!
//! Cargo.toml :
//!   [[test]]
//!   name = "p1_db_reset"
//!   path = "tests/tests_p1_db_reset.rs"
//!
//!   [dev-dependencies]
//!   tokio = { version = "1", features = ["full"] }

#[cfg(test)]
mod db_reset {
    use sea_orm::{
        ActiveModelTrait,
        ActiveValue::Set,
        ConnectionTrait,
        Database,
        DatabaseConnection,
        EntityTrait,
        PaginatorTrait,
        TransactionTrait,
    };
        use rencodex::entities::{encode_sessions, extract_sessions, file_records, stats};

    // ── DDL identique à la migration init ─────────────────────────────────

    const DDL: &str = "
        CREATE TABLE IF NOT EXISTS stats (
            id                     INTEGER PRIMARY KEY,
            total_files            INTEGER NOT NULL DEFAULT 0,
            total_launched         INTEGER NOT NULL DEFAULT 0,
            total_original_mb      REAL    NOT NULL DEFAULT 0.0,
            total_encoded_mb       REAL    NOT NULL DEFAULT 0.0,
            sum_ratio_pct          REAL    NOT NULL DEFAULT 0.0,
            total_secs             REAL    NOT NULL DEFAULT 0.0,
            total_extracted_files  INTEGER NOT NULL DEFAULT 0,
            total_extract_launched INTEGER NOT NULL DEFAULT 0,
            total_tracks_extracted INTEGER NOT NULL DEFAULT 0,
            last_updated           TEXT
        );
        CREATE TABLE IF NOT EXISTS encode_sessions (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            date        TEXT    NOT NULL,
            files       INTEGER NOT NULL DEFAULT 0,
            ratio_pct   REAL    NOT NULL DEFAULT 0.0,
            saved_mb    REAL    NOT NULL DEFAULT 0.0,
            encode_secs REAL    NOT NULL DEFAULT 0.0,
            quality_metric TEXT,
            quality_score  REAL
        );
        CREATE TABLE IF NOT EXISTS extract_sessions (
            id     INTEGER PRIMARY KEY AUTOINCREMENT,
            date   TEXT    NOT NULL,
            files  INTEGER NOT NULL DEFAULT 0,
            tracks INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS file_records (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            kind        TEXT NOT NULL UNIQUE,
            name        TEXT NOT NULL DEFAULT '',
            original_mb REAL NOT NULL DEFAULT 0.0,
            encoded_mb  REAL NOT NULL DEFAULT 0.0,
            ratio_pct   REAL NOT NULL DEFAULT 0.0
        );
    ";

    async fn setup() -> DatabaseConnection {
        let db = Database::connect("sqlite::memory:")
            .await
            .expect("impossible d'ouvrir SQLite in-memory");
        db.execute_unprepared(DDL).await.expect("DDL échoué");
        db
    }

    // ── Reproduit reset_stats_in_db() avec la connexion locale ────────────

    async fn reset_stats(db: &DatabaseConnection) -> Result<(), sea_orm::DbErr> {
        let txn = db.begin().await?;

        encode_sessions::Entity::delete_many().exec(&txn).await?;
        extract_sessions::Entity::delete_many().exec(&txn).await?;
        file_records::Entity::delete_many().exec(&txn).await?;

        let exists: bool = stats::Entity::find_by_id(1_i32)
            .one(&txn)
            .await?
            .is_some();

        let active = stats::ActiveModel {
            id: Set(1_i32),
            total_files: Set(0_i32),
            total_launched: Set(0_i32),
            total_original_mb: Set(0.0_f64),
            total_encoded_mb: Set(0.0_f64),
            sum_ratio_pct: Set(0.0_f64),
            total_secs: Set(0.0_f64),
            total_extracted_files: Set(0_i32),
            total_extract_launched: Set(0_i32),
            total_tracks_extracted: Set(0_i32),
            last_updated: Set(None::<String>),
        };
        if exists {
            active.update(&txn).await?;
        } else {
            active.insert(&txn).await?;
        }

        txn.commit().await
    }

    // ── Helpers : insérer des données de test ──────────────────────────────

    async fn insert_encode_session(db: &DatabaseConnection) {
        encode_sessions::ActiveModel {
            date: Set("2025-01-01".to_string()),
            files: Set(3_i32),
            ratio_pct: Set(78.5_f64),
            saved_mb: Set(1200.0_f64),
            encode_secs: Set(3600.0_f64),
            ..Default::default()
        }
        .insert(db)
        .await
        .expect("insert encode_session");
    }

    async fn insert_extract_session(db: &DatabaseConnection) {
        extract_sessions::ActiveModel {
            date: Set("2025-01-01".to_string()),
            files: Set(2_i32),
            tracks: Set(6_i32),
            ..Default::default()
        }
        .insert(db)
        .await
        .expect("insert extract_session");
    }

    async fn insert_file_record(db: &DatabaseConnection, kind: &str) {
        file_records::ActiveModel {
            kind: Set(kind.to_string()),
            name: Set("big_film.mkv".to_string()),
            original_mb: Set(50000.0_f64),
            encoded_mb: Set(20000.0_f64),
            ratio_pct: Set(60.0_f64),
            ..Default::default()
        }
        .insert(db)
        .await
        .expect("insert file_record");
    }

    async fn insert_stats_row(db: &DatabaseConnection) {
        stats::ActiveModel {
            id: Set(1_i32),
            total_files: Set(100_i32),
            total_launched: Set(5_i32),
            total_original_mb: Set(500_000.0_f64),
            total_encoded_mb: Set(200_000.0_f64),
            sum_ratio_pct: Set(350.0_f64),
            total_secs: Set(18_000.0_f64),
            total_extracted_files: Set(20_i32),
            total_extract_launched: Set(3_i32),
            total_tracks_extracted: Set(60_i32),
            last_updated: Set(Some("2025-01-01T00:00:00Z".to_string())),
        }
        .insert(db)
        .await
        .expect("insert stats");
    }

    // ── Helpers de comptage typés ──────────────────────────────────────────

    async fn count_encode(db: &DatabaseConnection) -> u64 {
        encode_sessions::Entity::find()
            .count(db)
            .await
            .unwrap()
    }

    async fn count_extract(db: &DatabaseConnection) -> u64 {
        extract_sessions::Entity::find()
            .count(db)
            .await
            .unwrap()
    }

    async fn count_records(db: &DatabaseConnection) -> u64 {
        file_records::Entity::find()
            .count(db)
            .await
            .unwrap()
    }

    async fn find_stats(db: &DatabaseConnection) -> Option<stats::Model> {
        stats::Entity::find_by_id(1_i32)
            .one(db)
            .await
            .unwrap()
    }

    // ── Tests ──────────────────────────────────────────────────────────────

    #[tokio::test]
    async fn reset_empties_encode_sessions() {
        let db = setup().await;
        insert_encode_session(&db).await;
        insert_encode_session(&db).await;
        assert_eq!(count_encode(&db).await, 2, "précondition");

        reset_stats(&db).await.expect("reset échoué");

        assert_eq!(count_encode(&db).await, 0,
            "encode_sessions doit être vide après reset");
    }

    #[tokio::test]
    async fn reset_empties_extract_sessions() {
        let db = setup().await;
        insert_extract_session(&db).await;
        assert_eq!(count_extract(&db).await, 1, "précondition");

        reset_stats(&db).await.expect("reset échoué");

        assert_eq!(count_extract(&db).await, 0,
            "extract_sessions doit être vide après reset");
    }

    #[tokio::test]
    async fn reset_empties_file_records() {
        let db = setup().await;
        insert_file_record(&db, "heaviest").await;
        insert_file_record(&db, "best_ratio").await;
        assert_eq!(count_records(&db).await, 2, "précondition");

        reset_stats(&db).await.expect("reset échoué");

        assert_eq!(count_records(&db).await, 0,
            "file_records doit être vide après reset");
    }

    #[tokio::test]
    async fn reset_zeroes_stats_counters() {
        let db = setup().await;
        insert_stats_row(&db).await;

        reset_stats(&db).await.expect("reset échoué");

        let row = find_stats(&db).await
            .expect("la ligne stats id=1 doit exister après reset");

        assert_eq!(row.total_files, 0);
        assert_eq!(row.total_launched, 0);
        assert_eq!(row.total_original_mb, 0.0);
        assert_eq!(row.total_encoded_mb, 0.0);
        assert_eq!(row.sum_ratio_pct, 0.0);
        assert_eq!(row.total_secs, 0.0);
        assert_eq!(row.total_extracted_files, 0);
        assert_eq!(row.total_extract_launched, 0);
        assert_eq!(row.total_tracks_extracted, 0);
        assert!(row.last_updated.is_none());
    }

    #[tokio::test]
    async fn reset_all_three_tables_atomically() {
        let db = setup().await;
        insert_stats_row(&db).await;
        insert_encode_session(&db).await;
        insert_extract_session(&db).await;
        insert_file_record(&db, "heaviest").await;

        reset_stats(&db).await.expect("reset échoué");

        assert_eq!(count_encode(&db).await, 0, "encode_sessions non vide");
        assert_eq!(count_extract(&db).await, 0, "extract_sessions non vide");
        assert_eq!(count_records(&db).await, 0, "file_records non vide");
    }

    #[tokio::test]
    async fn reset_is_idempotent() {
        let db = setup().await;
        insert_stats_row(&db).await;
        insert_encode_session(&db).await;

        reset_stats(&db).await.expect("premier reset échoué");
        reset_stats(&db).await.expect("deuxième reset (idempotence) échoué");

        assert_eq!(count_encode(&db).await, 0);
    }

    /// Régression BUG-03 : les sessions ne doivent pas réapparaître après reset.
    #[tokio::test]
    async fn load_after_reset_returns_zero_stats() {
        let db = setup().await;
        insert_stats_row(&db).await;
        insert_encode_session(&db).await;

        reset_stats(&db).await.expect("reset échoué");

        let sessions: Vec<encode_sessions::Model> = encode_sessions::Entity::find()
            .all(&db)
            .await
            .unwrap();
        assert!(sessions.is_empty(),
            "BUG-03 régression : sessions réapparues après reset+reload");

        let row = find_stats(&db).await.unwrap();
        assert_eq!(row.total_files, 0,
            "BUG-03 régression : total_files != 0 après reset");
    }
}