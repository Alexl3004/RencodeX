//! Tests — migration `m20240101_000005_metadata_cache.sql` (cache des métadonnées distantes).
//!
//! Base SQLite EN MÉMOIRE : aucun global du crate (`db::DB`) n'est touché. Lot 1 : seul le schéma
//! existe ; aucune lecture ni écriture applicative du cache n'est testée (elles arrivent au lot 2).

use rencodex::db;
use rencodex::models::RemoteMediaType;
use rencodex::services::metadata::cache;
use rencodex::services::metadata::tmdb::Candidate;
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

fn candidate(id: u64, title: &str) -> Candidate {
    Candidate {
        id,
        mt: RemoteMediaType::Movie,
        title: title.into(),
        original_title: title.into(),
        year: Some(2001),
        genres: vec![16],
        lang: Some("ja".into()),
        countries: vec!["JP".into()],
        popularity: 1.0,
        aliases: vec![],
    }
}

#[tokio::test]
async fn stats_of_an_empty_cache_has_no_oldest_date() {
    let db = memory_db().await;
    db::apply_migrations(&db).await.unwrap();
    let s = cache::stats(&db).await.unwrap();
    assert_eq!(s.entries, 0);
    assert_eq!(s.oldest_fetched_at, None, "base vide : None, pas 1970");
    assert_eq!(s.size_bytes, 0);
}

#[tokio::test]
async fn stats_counts_entries_oldest_date_and_text_size() {
    let db = memory_db().await;
    db::apply_migrations(&db).await.unwrap();
    cache::put(&db, "k-new", "tmdb", "movie", "new", &[candidate(1, "New")], 1, 90, 7, 5_000).await.unwrap();
    cache::put(&db, "k-old", "tmdb", "tv", "old", &[], 0, 90, 7, 1_000).await.unwrap();
    let s = cache::stats(&db).await.unwrap();
    assert_eq!(s.entries, 2);
    assert_eq!(s.oldest_fetched_at, Some(1_000));
    // Au moins les clés + le JSON du candidat ; ne dépend pas du format exact du payload.
    assert!(s.size_bytes > "k-newk-old".len() as u64, "taille {}", s.size_bytes);
    // Une ligne de plus ne peut que faire grossir la taille.
    cache::put(&db, "k-3", "tmdb", "movie", "three", &[candidate(3, "Three")], 1, 90, 7, 6_000).await.unwrap();
    let s2 = cache::stats(&db).await.unwrap();
    assert_eq!(s2.entries, 3);
    assert!(s2.size_bytes > s.size_bytes);
}

#[tokio::test]
async fn clear_removes_every_row_and_reports_the_count() {
    let db = memory_db().await;
    db::apply_migrations(&db).await.unwrap();
    cache::put(&db, "a", "tmdb", "movie", "a", &[candidate(1, "A")], 1, 90, 7, 100).await.unwrap();
    cache::put(&db, "b", "tmdb", "any", "b", &[], 0, 90, 7, 100).await.unwrap();
    assert_eq!(cache::clear(&db).await.unwrap(), 2);
    assert_eq!(cache::count(&db).await.unwrap(), 0);
    assert_eq!(cache::stats(&db).await.unwrap().oldest_fetched_at, None);
    // Vider un cache vide n'est pas une erreur.
    assert_eq!(cache::clear(&db).await.unwrap(), 0);
}

#[tokio::test]
async fn list_shows_the_newest_first_with_what_was_found() {
    let db = memory_db().await;
    db::apply_migrations(&db).await.unwrap();
    let mut show = candidate(1, "Monster");
    show.mt = RemoteMediaType::Tv;
    cache::put(&db, "tmdb|tv|monster|2004", "tmdb", "tv", "Monster", &[show.clone(), candidate(2, "Monster!")], 2, 90, 7, 3_000).await.unwrap();
    cache::put(&db, "tmdb|any|vacances", "tmdb", "any", "Vacances", &[], 0, 90, 7, 5_000).await.unwrap();
    cache::put(&db, "tmdb|movie|soul", "tmdb", "movie", "Soul", &[candidate(3, "Soul")], 1, 90, 7, 4_000).await.unwrap();
    // Ligne d'une ancienne version, contenu illisible : listée quand même.
    db.execute(Statement::from_string(DbBackend::Sqlite, INSERT)).await.unwrap();

    let rows = cache::list(&db).await.unwrap();
    let titles: Vec<&str> = rows.iter().map(|r| r.query_title.as_str()).collect();
    assert_eq!(titles, ["Vacances", "Soul", "Monster", "spirited away"]);

    assert_eq!((rows[0].found, rows[0].title.as_deref(), rows[0].kind.as_str()), (false, None, "any"));
    assert_eq!(rows[0].work_id, None);
    assert_eq!(rows[0].expires_at, 5_000 + 7 * 86_400);
    assert_eq!((rows[1].kind.as_str(), rows[1].query_year, rows[1].others), ("movie", None, 0));
    assert_eq!((rows[2].kind.as_str(), rows[2].query_year, rows[2].others), ("anime", Some(2004), 1));
    assert_eq!((rows[2].title.as_deref(), rows[2].work_id, rows[2].year), (Some("Monster"), Some(1), Some(2001)));
    assert_eq!((rows[3].found, rows[3].title.as_deref(), rows[3].kind.as_str()), (true, None, "movie"));
}

#[tokio::test]
async fn delete_keys_only_removes_the_chosen_rows() {
    let db = memory_db().await;
    db::apply_migrations(&db).await.unwrap();
    // Plus d'un paquet de clés, avec des caractères que SQL interpréterait s'ils n'étaient pas liés.
    let keys: Vec<String> = (0..450).map(|i| format!("tmdb|movie|it's 100% {i}")).collect();
    for k in &keys {
        cache::put(&db, k, "tmdb", "movie", "t", &[], 0, 90, 7, 100).await.unwrap();
    }
    assert_eq!(cache::delete_keys(&db, &[]).await.unwrap(), 0);
    assert_eq!(cache::delete_keys(&db, &["absente".into()]).await.unwrap(), 0);
    assert_eq!(cache::delete_keys(&db, &keys[1..]).await.unwrap(), 449);
    let left = cache::list(&db).await.unwrap();
    assert_eq!(left.iter().map(|r| r.key.as_str()).collect::<Vec<_>>(), [keys[0].as_str()]);
}
