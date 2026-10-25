//! Tests — migration `m20240101_000005_metadata_cache.sql` (cache des métadonnées distantes).
//!
//! Base SQLite EN MÉMOIRE : aucun global du crate (`db::DB`) n'est touché. Lot 1 : seul le schéma
//! existe ; aucune lecture ni écriture applicative du cache n'est testée (elles arrivent au lot 2).

use rencodex::db;
use sea_orm::{ConnectOptions, ConnectionTrait, Database, DatabaseConnection, DbBackend, Statement};

async fn memory_db() -> DatabaseConnection {
    let mut opt = ConnectOptions::new("sqlite::memory:");
    opt.max_connections(1).min_connections(1).sqlx_logging(false);
    Database::connect(opt).await.expect("connexion SQLite mémoire")
}

async fn column_names(db: &DatabaseConnection) -> Vec<String> {
    let rows = db
        .query_all(Statement::from_string(DbBackend::Sqlite, "PRAGMA table_info(metadata_cache)"))
        .await
        .unwrap();
    rows.iter().map(|r| r.try_get::<String>("", "name").unwrap()).collect()
}

async fn count(db: &DatabaseConnection, sql: &str) -> i64 {
    let row = db
        .query_one(Statement::from_string(DbBackend::Sqlite, sql.to_string()))
        .await
        .unwrap()
        .expect("une ligne");
    row.try_get_by_index::<i64>(0).unwrap()
}

const INSERT: &str = "INSERT INTO metadata_cache \
    (cache_key, provider, media_type, query_title, status, payload_json, schema_version, fetched_at, expires_at, last_used_at) \
    VALUES ('tmdb|movie|spirited away', 'tmdb', 'movie', 'spirited away', 'found', '[]', 1, 1000, 2000, 1000)";

#[tokio::test]
async fn migration_creates_the_cache_table() {
    let db = memory_db().await;
    db::apply_migrations(&db).await.expect("migrations");

    assert_eq!(
        column_names(&db).await,
        [
            "cache_key", "provider", "media_type", "query_title", "status", "payload_json",
            "schema_version", "fetched_at", "expires_at", "last_used_at",
        ]
    );
    // Index nécessaires à la purge des entrées expirées et à l'éviction LRU.
    let idx = count(
        &db,
        "SELECT COUNT(*) FROM sqlite_master WHERE type = 'index' \
         AND name IN ('idx_metadata_cache_expires', 'idx_metadata_cache_last_used')",
    )
    .await;
    assert_eq!(idx, 2);
}

#[tokio::test]
async fn migrations_apply_twice_and_keep_the_data() {
    let db = memory_db().await;
    db::apply_migrations(&db).await.expect("première application");
    db.execute_unprepared(INSERT).await.unwrap();

    db::apply_migrations(&db).await.expect("seconde application (rejouable)");
    db::apply_migrations(&db).await.expect("troisième application");

    assert_eq!(count(&db, "SELECT COUNT(*) FROM metadata_cache").await, 1);
    assert_eq!(column_names(&db).await.len(), 10);
}

#[tokio::test]
async fn table_rejects_invalid_values_and_duplicate_keys() {
    let db = memory_db().await;
    db::apply_migrations(&db).await.unwrap();
    db.execute_unprepared(INSERT).await.unwrap();

    // Clé primaire : une même requête n'existe qu'une fois.
    assert!(db.execute_unprepared(INSERT).await.is_err(), "clé dupliquée acceptée");
    // Les erreurs réseau ne sont jamais écrites : seuls 'found' / 'not_found' existent.
    let bad_status = INSERT.replace("'found'", "'error'").replace("tmdb|movie|spirited away", "k2");
    assert!(db.execute_unprepared(&bad_status).await.is_err(), "statut inconnu accepté");
    let bad_type = INSERT.replace("'movie', 'spirited away'", "'book', 'x'").replace("tmdb|movie|spirited away", "k3");
    assert!(db.execute_unprepared(&bad_type).await.is_err(), "media_type inconnu accepté");
    assert_eq!(count(&db, "SELECT COUNT(*) FROM metadata_cache").await, 1);
}

#[tokio::test]
async fn migration_leaves_existing_tables_untouched() {
    let db = memory_db().await;
    db::apply_migrations(&db).await.unwrap();
    for table in ["stats", "encode_sessions", "extract_sessions", "file_records", "encoded_files"] {
        let n = count(
            &db,
            &format!("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = '{table}'"),
        )
        .await;
        assert_eq!(n, 1, "table « {table} » disparue");
    }
}
