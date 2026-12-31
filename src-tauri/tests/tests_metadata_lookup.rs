//! Tests — lot 2 : lookup TMDB + cache SQLite (services::metadata).
//!
//! Aucune requête réelle : le réseau est un faux serveur HTTP local (`tokio::net::TcpListener`),
//! sans dépendance de test supplémentaire. Base SQLite EN MÉMOIRE ; aucun global du crate.

use rencodex::db;
use rencodex::models::{LookupState, RemoteConfidence, RemoteMediaType};
use rencodex::services::metadata::cache::{self, CacheRead};
use rencodex::services::metadata::engine::{Engine, Health, KindLookupEvent, LookupQuery, LookupSummary, RunOpts};
use rencodex::services::metadata::matching::{choice_rank, match_candidates, token_similarity};
use rencodex::services::metadata::normalize::{cache_key, normalize_title};
use rencodex::services::metadata::tmdb::{parse_alternative_titles, parse_details, parse_search, parse_search_details, Candidate, TmdbClient, TmdbConfig, TmdbError};
use sea_orm::{ConnectOptions, ConnectionTrait, Database, DatabaseConnection, DbBackend, Statement};
use serde_json::json;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

// ── Aides ───────────────────────────────────────────────────────────────────

async fn memory_db() -> DatabaseConnection {
    let mut opt = ConnectOptions::new("sqlite::memory:");
    opt.max_connections(1).min_connections(1).sqlx_logging(false);
    let db = Database::connect(opt).await.expect("connexion SQLite mémoire");
    db::apply_migrations(&db).await.expect("migrations");
    db
}

async fn scalar(db: &DatabaseConnection, sql: &str) -> i64 {
    let row = db.query_one(Statement::from_string(DbBackend::Sqlite, sql.to_string())).await.unwrap().expect("ligne");
    row.try_get_by_index::<i64>(0).unwrap()
}

fn cand(id: u64, mt: RemoteMediaType, title: &str, orig: &str, year: Option<u16>, genres: &[u32], lang: &str, countries: &[&str], pop: f32) -> Candidate {
    Candidate {
        id,
        mt,
        title: title.into(),
        original_title: orig.into(),
        year,
        genres: genres.to_vec(),
        lang: Some(lang.into()),
        countries: countries.iter().map(|s| s.to_string()).collect(),
        popularity: pop,
        aliases: vec![],
    }
}

fn movie(id: u64, title: &str, year: u16, genres: &[u32], lang: &str, pop: f32) -> Candidate {
    cand(id, RemoteMediaType::Movie, title, title, Some(year), genres, lang, &[], pop)
}

struct Resp {
    status: u16,
    headers: Vec<(&'static str, String)>,
    body: String,
    delay_ms: u64,
}

fn ok(body: serde_json::Value) -> Resp {
    Resp { status: 200, headers: vec![], body: body.to_string(), delay_ms: 0 }
}

struct Fake {
    base: String,
    hits: Arc<Mutex<Vec<String>>>,
    peak: Arc<AtomicUsize>,
}

impl Fake {
    fn count(&self) -> usize {
        self.hits.lock().unwrap().len()
    }
}

fn percent_decode(s: &str) -> String {
    let b = s.as_bytes();
    let (mut out, mut i) = (Vec::new(), 0);
    while i < b.len() {
        match b[i] {
            b'+' => { out.push(b' '); i += 1; }
            b'%' if i + 2 < b.len() && i + 2 <= (b.len() - 1) => {
                let h = u8::from_str_radix(&s[i + 1..i + 3], 16).unwrap_or(b'?');
                out.push(h);
                i += 3;
            }
            c => { out.push(c); i += 1; }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn query_of(req: &str) -> String {
    req.split(['?', '&']).find_map(|p| p.strip_prefix("query=")).map(percent_decode).unwrap_or_default()
}

/// Faux serveur TMDB : `handler(numéro de requête, ligne de requête)` → réponse.
async fn serve(handler: impl Fn(usize, &str) -> Resp + Send + Sync + 'static) -> Fake {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let hits = Arc::new(Mutex::new(Vec::new()));
    let (inflight, peak) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicUsize::new(0)));
    let handler = Arc::new(handler);
    let (h2, i2, p2) = (hits.clone(), inflight.clone(), peak.clone());
    tokio::spawn(async move {
        loop {
            let Ok((mut sock, _)) = listener.accept().await else { return };
            let (hits, inflight, peak, handler) = (h2.clone(), i2.clone(), p2.clone(), handler.clone());
            tokio::spawn(async move {
                let mut buf = Vec::new();
                let mut chunk = [0u8; 1024];
                while !buf.windows(4).any(|w| w == b"\r\n\r\n") {
                    match sock.read(&mut chunk).await {
                        Ok(0) | Err(_) => return,
                        Ok(n) => buf.extend_from_slice(&chunk[..n]),
                    }
                }
                let line = String::from_utf8_lossy(&buf).lines().next().unwrap_or("").to_string();
                let req = line.split_whitespace().nth(1).unwrap_or("").to_string();
                let idx = {
                    let mut h = hits.lock().unwrap();
                    h.push(req.clone());
                    h.len() - 1
                };
                let now = inflight.fetch_add(1, Ordering::SeqCst) + 1;
                peak.fetch_max(now, Ordering::SeqCst);
                let r = handler(idx, &req);
                if r.delay_ms > 0 {
                    tokio::time::sleep(Duration::from_millis(r.delay_ms)).await;
                }
                inflight.fetch_sub(1, Ordering::SeqCst);
                let mut head = format!("HTTP/1.1 {} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n", r.status, r.body.len());
                for (k, v) in &r.headers {
                    head.push_str(&format!("{k}: {v}\r\n"));
                }
                head.push_str("\r\n");
                let _ = sock.write_all(head.as_bytes()).await;
                let _ = sock.write_all(r.body.as_bytes()).await;
                let _ = sock.shutdown().await;
            });
        }
    });
    Fake { base, hits, peak }
}

fn fast_cfg(base: &str) -> TmdbConfig {
    TmdbConfig {
        base_url: base.to_string(),
        timeout: Duration::from_secs(2),
        max_in_flight: 4,
        min_interval: Duration::ZERO,
        attempts: 3,
        retry_cap: Duration::from_secs(1),
        backoff_base: Duration::from_millis(5),
    }
}

fn multi_hit(id: u64, title: &str, year: u16, genres: &[u32], lang: &str, pop: f64) -> serde_json::Value {
    json!({"media_type":"movie","id":id,"title":title,"original_title":title,"release_date":format!("{year}-06-01"),
           "genre_ids":genres,"original_language":lang,"popularity":pop})
}

/// Faux catalogue : un titre → une liste de résultats `/search/multi`.
fn catalogue(map: Vec<(&'static str, Vec<serde_json::Value>)>) -> impl Fn(usize, &str) -> Resp + Send + Sync + 'static {
    move |_i, req| {
        let q = query_of(req);
        let results = map.iter().find(|(t, _)| *t == q).map(|(_, r)| r.clone()).unwrap_or_default();
        ok(json!({"page": 1, "results": results}))
    }
}

fn q(path: &str, title: &str, year: Option<u16>) -> LookupQuery {
    LookupQuery { path: path.into(), title: title.into(), year, media_type: None }
}

struct Run {
    events: Vec<KindLookupEvent>,
    summary: LookupSummary,
}

impl Run {
    fn of(&self, path: &str) -> &KindLookupEvent {
        self.events.iter().find(|e| e.paths.iter().any(|p| p == path)).unwrap_or_else(|| panic!("aucun événement pour {path}"))
    }
}

async fn run_with(engine: &Arc<Engine>, queries: Vec<LookupQuery>, budget: Duration, cancelled: bool) -> Run {
    let events = Arc::new(Mutex::new(Vec::new()));
    let sink = events.clone();
    let summary = engine
        .run(
            queries,
            RunOpts { epoch: 7, budget },
            Arc::new(move || cancelled),
            Arc::new(move |e| sink.lock().unwrap().push(e)),
        )
        .await;
    engine.flush().await;
    let events = events.lock().unwrap().clone();
    Run { events, summary }
}

fn engine_for(db: &DatabaseConnection, base: &str, health: Arc<Health>) -> Arc<Engine> {
    let client = Arc::new(TmdbClient::new("test-key", fast_cfg(base)).unwrap());
    Engine::new(db.clone(), Some(client), 90, 7, health)
}

fn health() -> Arc<Health> {
    Arc::new(Health::new(Duration::from_secs(60)))
}

// ── Parsing ─────────────────────────────────────────────────────────────────

#[test]
fn parse_multi_reads_movies_and_series_and_skips_people() {
    let body = json!({"results":[
        {"media_type":"movie","id":129,"title":"Le Voyage de Chihiro","original_title":"千と千尋の神隠し","release_date":"2001-07-20",
         "genre_ids":[16,14],"original_language":"ja","popularity":80.5},
        {"media_type":"tv","id":82728,"name":"Bluey","original_name":"Bluey","first_air_date":"2018-10-01",
         "genre_ids":[16,10762],"original_language":"en","origin_country":["AU"],"popularity":120.0},
        {"media_type":"person","id":1,"name":"Hayao Miyazaki"}
    ]})
    .to_string();
    let c = parse_search(&body, None).unwrap();
    assert_eq!(c.len(), 2);
    assert_eq!((c[0].id, c[0].mt, c[0].year), (129, RemoteMediaType::Movie, Some(2001)));
    assert!(c[0].is_animation() && c[0].is_japanese());
    assert!(c[0].countries.is_empty(), "origin_country est absent des films");
    assert_eq!((c[1].mt, c[1].countries.clone()), (RemoteMediaType::Tv, vec!["AU".to_string()]));
    assert!(c[1].is_animation() && !c[1].is_japanese());
}

#[test]
fn parse_dedicated_endpoint_forces_the_type_without_media_type() {
    let body = json!({"results":[{"id":5,"name":"Arcane","original_name":"Arcane","first_air_date":"2021-11-06","genre_ids":[16],"original_language":"en"}]}).to_string();
    let c = parse_search(&body, Some(RemoteMediaType::Tv)).unwrap();
    assert_eq!(c[0].mt, RemoteMediaType::Tv);
    // Sans type forcé et sans `media_type`, l'élément est ignoré.
    assert!(parse_search(&body, None).unwrap().is_empty());
}

#[test]
fn parse_tolerates_missing_fields_and_drops_unusable_items() {
    let body = json!({"results":[
        {"media_type":"movie","id":1,"title":"Minimal"},
        {"media_type":"movie","id":2},
        {"media_type":"movie","title":"Sans identifiant"},
        {"media_type":"movie","id":3,"title":"Date cassée","release_date":"","genre_ids":null}
    ]})
    .to_string();
    let c = parse_search(&body, None).unwrap();
    assert_eq!(c.iter().map(|x| x.id).collect::<Vec<_>>(), vec![1, 3]);
    assert_eq!((c[0].year, c[0].genres.len(), c[0].lang.clone()), (None, 0, None));
    assert_eq!(c[1].year, None);
}

#[test]
fn parse_rejects_malformed_bodies() {
    assert!(matches!(parse_search("<html>502</html>", None), Err(TmdbError::Malformed(_))));
    assert!(matches!(parse_search("{\"page\":1}", None), Err(TmdbError::Malformed(_))));
    assert!(matches!(parse_search("{\"results\":\"oops\"}", None), Err(TmdbError::Malformed(_))));
    assert!(parse_search("{\"results\":[]}", None).unwrap().is_empty());
}

// ── Normalisation ───────────────────────────────────────────────────────────

#[test]
fn normalize_handles_case_accents_punctuation_and_articles() {
    assert_eq!(normalize_title("Le Roi Lion"), "roi lion");
    assert_eq!(normalize_title("L'Âge de glace"), "age de glace");
    assert_eq!(normalize_title("  THE   Lion King! "), "lion king");
    assert_eq!(normalize_title("Spider-Man: Into the Spider-Verse"), "spider man into the spider verse");
    assert_eq!(normalize_title("Œuvres & Légendes"), "oeuvres and legendes");
    assert_eq!(normalize_title("Les Évadés"), normalize_title("evades"));
    // Un article seul n'est pas supprimé ; titre vide reste vide.
    assert_eq!(normalize_title("The"), "the");
    assert_eq!(normalize_title("...  "), "");
    // Les chiffres comptent : deux œuvres différentes.
    assert_ne!(normalize_title("Toy Story"), normalize_title("Toy Story 4"));
}

#[test]
fn cache_key_includes_provider_type_and_only_the_year_when_given() {
    assert_eq!(cache_key("tmdb", None, "roi lion", None), "tmdb|any|roi lion");
    assert_eq!(cache_key("tmdb", Some(RemoteMediaType::Tv), "bluey", None), "tmdb|tv|bluey");
    assert_eq!(cache_key("tmdb", Some(RemoteMediaType::Movie), "cars", Some(2006)), "tmdb|movie|cars|2006");
}

// ── Matching ────────────────────────────────────────────────────────────────

#[test]
fn match_exact_with_title_and_year() {
    let cands = vec![
        movie(1, "Le Roi Lion", 1994, &[16, 10751], "en", 90.0),
        movie(2, "Le Roi Lion", 2019, &[12, 18], "en", 95.0),
    ];
    let m = match_candidates("Le.Roi.Lion", Some(1994), &cands);
    assert_eq!(m.confidence, RemoteConfidence::Exact);
    assert_eq!(m.best.unwrap().id, 1);
    // ±1 an toléré.
    assert_eq!(match_candidates("Le Roi Lion", Some(1995), &cands).best.unwrap().id, 1);
}

#[test]
fn match_exact_without_year_for_a_single_candidate_or_agreeing_homonyms() {
    let single = vec![movie(10, "Princesse Mononoké", 1997, &[16], "ja", 50.0)];
    assert_eq!(match_candidates("Princesse Mononoke", None, &single).confidence, RemoteConfidence::Exact);
    // Deux homonymes au même verdict : pas d'ambiguïté exploitable.
    let same = vec![movie(1, "Cendrillon", 1950, &[16], "en", 60.0), movie(2, "Cendrillon", 1965, &[16], "en", 20.0)];
    let m = match_candidates("Cendrillon", None, &same);
    assert_eq!((m.confidence, m.best.unwrap().id), (RemoteConfidence::Exact, 1));
}

#[test]
fn match_also_uses_the_original_title() {
    let c = vec![cand(3, RemoteMediaType::Tv, "Naruto", "NARUTO -ナルト-", Some(2002), &[16], "ja", &["JP"], 70.0)];
    assert_eq!(match_candidates("Naruto", None, &c).confidence, RemoteConfidence::Exact);
}

#[test]
fn match_close_by_token_similarity() {
    let c = vec![cand(4, RemoteMediaType::Tv, "Fullmetal Alchemist Brotherhood", "Fullmetal Alchemist Brotherhood", Some(2009), &[16], "ja", &["JP"], 80.0)];
    let m = match_candidates("Fullmetal Alchemist Brotherhood Complete", None, &c);
    assert_eq!(m.confidence, RemoteConfidence::Close, "{}", m.reason);
    assert!(token_similarity("a b c", "a b c") > 0.99);
}

#[test]
fn match_same_title_with_a_contradicting_year_is_only_close() {
    let c = vec![movie(1, "Le Roi Lion", 1994, &[16], "en", 90.0)];
    assert_eq!(match_candidates("Le Roi Lion", Some(2019), &c).confidence, RemoteConfidence::Close);
}

#[test]
fn match_ambiguous_for_homonyms_with_opposite_verdicts() {
    let c = vec![movie(1, "Cars", 2006, &[16], "en", 70.0), movie(2, "Cars", 1974, &[18], "fr", 5.0)];
    let m = match_candidates("Cars", None, &c);
    assert_eq!(m.confidence, RemoteConfidence::Ambiguous);
    assert_eq!(m.best.unwrap().id, 1, "le plus populaire, à titre informatif");
    // L'année départage.
    assert_eq!(match_candidates("Cars", Some(2006), &c).confidence, RemoteConfidence::Exact);
    assert_eq!(match_candidates("Cars", Some(1974), &c).best.unwrap().id, 2);
}

#[test]
fn match_none_when_nothing_is_close_enough() {
    assert_eq!(match_candidates("Titre Inconnu", None, &[]).confidence, RemoteConfidence::NoMatch);
    let c = vec![movie(1, "Totalement Autre Chose", 2000, &[18], "fr", 1.0)];
    let m = match_candidates("Titre Inconnu", None, &c);
    assert_eq!(m.confidence, RemoteConfidence::NoMatch);
    assert!(m.best.is_none());
    assert_eq!(match_candidates("...", None, &c).confidence, RemoteConfidence::NoMatch);
}

#[test]
fn match_sequels_are_not_the_original() {
    let only_sequel = vec![movie(4, "Toy Story 4", 2019, &[16], "en", 90.0)];
    assert_eq!(match_candidates("Toy Story", None, &only_sequel).confidence, RemoteConfidence::NoMatch);
    let both = vec![movie(4, "Toy Story 4", 2019, &[16], "en", 90.0), movie(1, "Toy Story", 1995, &[16], "en", 80.0)];
    let m = match_candidates("Toy Story", None, &both);
    assert_eq!((m.confidence, m.best.unwrap().id), (RemoteConfidence::Exact, 1));
    assert_eq!(match_candidates("Toy Story 4", None, &both).best.unwrap().id, 4);
}

// ── Cache ───────────────────────────────────────────────────────────────────

fn sample() -> Vec<Candidate> {
    vec![movie(129, "Spirited Away", 2001, &[16], "ja", 80.0)]
}

async fn put(db: &DatabaseConnection, key: &str, c: &[Candidate], now: i64) {
    cache::put(db, key, "tmdb", "any", "t", c, c.len() as u32, 90, 7, now).await.unwrap();
}

#[tokio::test]
async fn cache_hit_miss_and_ttl_values() {
    let db = memory_db().await;
    let now = 1_000_000;
    assert_eq!(cache::get(&db, "k", now).await.unwrap(), CacheRead::Miss);

    put(&db, "found", &sample(), now).await;
    put(&db, "miss", &[], now).await;
    match cache::get(&db, "found", now + 10).await.unwrap() {
        CacheRead::Fresh(e) => assert_eq!((e.found, e.candidates.len(), e.fetched_at), (true, 1, now)),
        other => panic!("{other:?}"),
    }
    match cache::get(&db, "miss", now + 10).await.unwrap() {
        CacheRead::Fresh(e) => assert!(!e.found && e.candidates.is_empty()),
        other => panic!("{other:?}"),
    }
    assert_eq!(scalar(&db, "SELECT expires_at - fetched_at FROM metadata_cache WHERE cache_key='found'").await, 90 * 86_400);
    assert_eq!(scalar(&db, "SELECT expires_at - fetched_at FROM metadata_cache WHERE cache_key='miss'").await, 7 * 86_400);
}

#[tokio::test]
async fn cache_expiry_found_90_days_and_not_found_7_days() {
    let db = memory_db().await;
    let t0 = 1_000_000;
    put(&db, "found", &sample(), t0).await;
    put(&db, "miss", &[], t0).await;
    let day = 86_400;
    assert!(matches!(cache::get(&db, "miss", t0 + 6 * day).await.unwrap(), CacheRead::Fresh(_)));
    assert!(matches!(cache::get(&db, "miss", t0 + 7 * day).await.unwrap(), CacheRead::Stale(_)));
    assert!(matches!(cache::get(&db, "found", t0 + 89 * day).await.unwrap(), CacheRead::Fresh(_)));
    assert!(matches!(cache::get(&db, "found", t0 + 90 * day).await.unwrap(), CacheRead::Stale(_)));
}

#[tokio::test]
async fn cache_ignores_other_schema_versions_and_corrupted_payloads() {
    let db = memory_db().await;
    put(&db, "a", &sample(), 1000).await;
    put(&db, "b", &sample(), 1000).await;
    db.execute_unprepared("UPDATE metadata_cache SET schema_version = 99 WHERE cache_key='a'").await.unwrap();
    db.execute_unprepared("UPDATE metadata_cache SET payload_json = '{oops' WHERE cache_key='b'").await.unwrap();
    assert_eq!(cache::get(&db, "a", 1001).await.unwrap(), CacheRead::Miss);
    assert_eq!(cache::get(&db, "b", 1001).await.unwrap(), CacheRead::Miss);
    // La réécriture remplace la ligne périmée.
    put(&db, "a", &sample(), 2000).await;
    assert!(matches!(cache::get(&db, "a", 2001).await.unwrap(), CacheRead::Fresh(_)));
}

#[tokio::test]
async fn cache_keeps_at_most_eight_candidates() {
    let db = memory_db().await;
    let many: Vec<Candidate> = (0..20).map(|i| movie(i, &format!("Film {i}"), 2000, &[], "en", 1.0)).collect();
    put(&db, "k", &many, 1000).await;
    match cache::get(&db, "k", 1001).await.unwrap() {
        CacheRead::Fresh(e) => assert_eq!(e.candidates.len(), 8),
        other => panic!("{other:?}"),
    }
}

#[tokio::test]
async fn cache_purges_expired_entries() {
    let db = memory_db().await;
    put(&db, "old", &[], 1000).await; // expire à 1000 + 7 j
    put(&db, "new", &sample(), 10_000_000).await;
    assert_eq!(cache::purge_expired(&db, 1000 + 8 * 86_400).await.unwrap(), 1);
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache").await, 1);
}

#[tokio::test]
async fn cache_evicts_least_recently_used_by_blocks_of_ten_percent() {
    let db = memory_db().await;
    for i in 0..105 {
        db.execute_unprepared(&format!(
            "INSERT INTO metadata_cache VALUES ('k{i:03}','tmdb','any','t','not_found','[]',1,{i},99999999,{i})"
        ))
        .await
        .unwrap();
    }
    assert_eq!(cache::evict_lru(&db, 100).await.unwrap(), 15); // 105 → 90 (= 100 − 10 %)
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache").await, 90);
    assert_eq!(scalar(&db, "SELECT MIN(last_used_at) FROM metadata_cache").await, 15, "les plus anciennes ont été retirées");
    assert_eq!(cache::evict_lru(&db, 100).await.unwrap(), 0, "sous le plafond : rien à faire");
}

#[tokio::test]
async fn cache_cap_of_5000_rows_is_enforced_on_write() {
    let db = memory_db().await;
    db.execute_unprepared(
        "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 5000) \
         INSERT INTO metadata_cache SELECT 'bulk' || i, 'tmdb', 'any', 't', 'not_found', '[]', 1, i, 99999999, i FROM n",
    )
    .await
    .unwrap();
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache").await, 5000);
    put(&db, "one-more", &sample(), 5_000_000).await;
    let n = scalar(&db, "SELECT COUNT(*) FROM metadata_cache").await;
    assert_eq!(n, 4500, "retombe à 90 % du plafond");
    assert!(matches!(cache::get(&db, "one-more", 5_000_001).await.unwrap(), CacheRead::Fresh(_)), "la nouvelle entrée survit");
}

#[tokio::test]
async fn last_used_at_is_written_in_one_deferred_batch() {
    let db = memory_db().await;
    put(&db, "a", &sample(), 1000).await;
    put(&db, "b", &sample(), 1000).await;
    let buf = cache::TouchBuffer::default();
    buf.add("a");
    buf.add("a");
    buf.add("b");
    assert_eq!(buf.len(), 2, "dédoublonné");
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache WHERE last_used_at = 1000").await, 2, "rien d'écrit avant flush");
    buf.flush(&db, 5000).await.unwrap();
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache WHERE last_used_at = 5000").await, 2);
    assert!(buf.is_empty());
}

// ── Client réseau ───────────────────────────────────────────────────────────

#[tokio::test]
async fn client_retries_429_honouring_retry_after() {
    let fake = serve(|i, _| {
        if i == 0 {
            Resp { status: 429, headers: vec![("Retry-After", "0".into())], body: "{}".into(), delay_ms: 0 }
        } else {
            ok(json!({"results":[multi_hit(1, "Heidi", 1974, &[16], "ja", 1.0)]}))
        }
    })
    .await;
    let client = TmdbClient::new("k", fast_cfg(&fake.base)).unwrap();
    let r = client.search(None, "Heidi").await.unwrap();
    assert_eq!(r.len(), 1);
    assert_eq!(fake.count(), 2);
}

#[tokio::test]
async fn client_gives_up_after_three_429() {
    let fake = serve(|_, _| Resp { status: 429, headers: vec![("Retry-After", "0".into())], body: "{}".into(), delay_ms: 0 }).await;
    let client = TmdbClient::new("k", fast_cfg(&fake.base)).unwrap();
    assert_eq!(client.search(None, "x").await.unwrap_err(), TmdbError::RateLimited);
    assert_eq!(fake.count(), 3);
}

#[tokio::test]
async fn client_maps_401_to_invalid_key_without_retrying() {
    let fake = serve(|_, _| Resp { status: 401, headers: vec![], body: "{\"status_code\":7}".into(), delay_ms: 0 }).await;
    let client = TmdbClient::new("secret-key-123", fast_cfg(&fake.base)).unwrap();
    let e = client.search(None, "x").await.unwrap_err();
    assert_eq!(e, TmdbError::InvalidKey);
    assert!(!e.to_string().contains("secret-key-123"));
    assert_eq!(client.check_key().await.unwrap_err(), TmdbError::InvalidKey);
    assert_eq!(fake.count(), 2);
}

#[tokio::test]
async fn client_times_out_and_never_leaks_the_key_in_errors() {
    let fake = serve(|_, _| Resp { delay_ms: 600, ..ok(json!({"results":[]})) }).await;
    let mut cfg = fast_cfg(&fake.base);
    cfg.timeout = Duration::from_millis(100);
    cfg.attempts = 1;
    let client = TmdbClient::new("secret-key-123", cfg).unwrap();
    let e = client.search(None, "x").await.unwrap_err();
    assert_eq!(e, TmdbError::Timeout);

    // Hors ligne : connexion refusée (port fermé).
    let closed = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", closed.local_addr().unwrap());
    drop(closed);
    let mut cfg = fast_cfg(&base);
    cfg.attempts = 1;
    let e = TmdbClient::new("secret-key-123", cfg).unwrap().search(None, "x").await.unwrap_err();
    assert!(matches!(e, TmdbError::Network(_) | TmdbError::Timeout));
    assert!(!e.to_string().contains("secret-key-123"), "la clé ne doit jamais apparaître : {e}");
}

#[tokio::test]
async fn client_uses_dedicated_endpoints_and_required_parameters() {
    let fake = serve(|_, _| ok(json!({"results":[]}))).await;
    let client = TmdbClient::new("abc", fast_cfg(&fake.base)).unwrap();
    client.search(None, "Le Roi Lion").await.unwrap();
    client.search(Some(RemoteMediaType::Movie), "x").await.unwrap();
    client.search(Some(RemoteMediaType::Tv), "x").await.unwrap();
    let hits = fake.hits.lock().unwrap().clone();
    assert!(hits[0].starts_with("/search/multi?"));
    assert!(hits[1].starts_with("/search/movie?"));
    assert!(hits[2].starts_with("/search/tv?"));
    for h in &hits {
        assert!(h.contains("api_key=abc") && h.contains("language=fr-FR") && h.contains("include_adult=false"), "{h}");
    }
    assert_eq!(query_of(&hits[0]), "Le Roi Lion");
}

#[tokio::test]
async fn client_spaces_requests_and_caps_requests_in_flight() {
    // Espacement ≥ 50 ms entre départs.
    let fake = serve(|_, _| ok(json!({"results":[]}))).await;
    let mut cfg = fast_cfg(&fake.base);
    cfg.min_interval = Duration::from_millis(50);
    let client = TmdbClient::new("k", cfg).unwrap();
    let t = std::time::Instant::now();
    for _ in 0..4 {
        client.search(None, "x").await.unwrap();
    }
    assert!(t.elapsed() >= Duration::from_millis(140), "4 requêtes en {:?}", t.elapsed());

    // 4 requêtes en vol au maximum.
    let slow = serve(|_, _| Resp { delay_ms: 80, ..ok(json!({"results":[]})) }).await;
    let client = Arc::new(TmdbClient::new("k", fast_cfg(&slow.base)).unwrap());
    let mut set = tokio::task::JoinSet::new();
    for _ in 0..12 {
        let c = client.clone();
        set.spawn(async move { c.search(None, "x").await });
    }
    while let Some(r) = set.join_next().await {
        r.unwrap().unwrap();
    }
    let peak = slow.peak.load(Ordering::SeqCst);
    assert!((2..=4).contains(&peak), "pic de requêtes simultanées : {peak}");
}

// ── Moteur (cache + réseau) ─────────────────────────────────────────────────

fn lion_catalogue() -> Fake_Catalogue {
    vec![
        ("Le Roi Lion", vec![multi_hit(8587, "Le Roi Lion", 1994, &[16, 10751], "en", 90.0)]),
        ("Chihiro", vec![multi_hit(129, "Chihiro", 2001, &[16], "ja", 80.0)]),
        ("Inconnu Total", vec![]),
    ]
}
#[allow(non_camel_case_types)]
type Fake_Catalogue = Vec<(&'static str, Vec<serde_json::Value>)>;

#[tokio::test]
async fn n_files_with_the_same_titles_make_one_request_per_title_then_100_percent_cache() {
    let db = memory_db().await;
    let fake = serve(catalogue(lion_catalogue())).await;
    let mut queries = Vec::new();
    for i in 0..12 {
        let t = ["Le Roi Lion", "Chihiro", "Inconnu Total"][i % 3];
        queries.push(q(&format!("C:\\v\\f{i}.mkv"), t, None));
    }
    // Variantes d'écriture du même titre : même clé normalisée.
    queries.push(q("C:\\v\\var.mkv", "LE ROI LION", None));

    let eng = engine_for(&db, &fake.base, health());
    let run = run_with(&eng, queries.clone(), Duration::from_secs(30), false).await;
    assert_eq!(fake.count(), 3, "3 titres distincts → 3 requêtes");
    assert_eq!(eng.network_requests(), 3);
    assert_eq!((run.summary.files, run.summary.groups, run.summary.from_cache), (13, 3, 0));
    let lion = run.of("C:\\v\\f0.mkv");
    assert_eq!(lion.lookup.state, LookupState::Resolved);
    assert_eq!(lion.paths.len(), 5, "tous les fichiers du titre dans un seul événement");
    let r = lion.lookup.remote.as_ref().unwrap();
    assert!(r.is_animation && r.confidence == RemoteConfidence::Exact && !r.from_cache && !r.stale);
    assert_eq!(run.of("C:\\v\\f2.mkv").lookup.remote.as_ref().unwrap().confidence, RemoteConfidence::NoMatch);
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache WHERE status='found'").await, 2);
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache WHERE status='not_found'").await, 1);

    // Second passage (nouveau moteur, même base) : 100 % cache, aucune requête.
    let eng2 = engine_for(&db, &fake.base, health());
    let run2 = run_with(&eng2, queries, Duration::from_secs(30), false).await;
    assert_eq!(fake.count(), 3, "aucune requête supplémentaire");
    assert_eq!(eng2.network_requests(), 0);
    assert_eq!((run2.summary.resolved, run2.summary.from_cache), (3, 3));
    assert!(run2.events.iter().all(|e| e.lookup.remote.as_ref().unwrap().from_cache));
    // last_used_at a été mis à jour en groupe (flush).
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache WHERE last_used_at >= fetched_at").await, 3);
}

#[tokio::test]
async fn disabled_detection_with_empty_cache_emits_disabled_and_writes_nothing() {
    let db = memory_db().await;
    let eng = Engine::new(db.clone(), None, 90, 7, health());
    let run = run_with(&eng, vec![q("a", "Chihiro", None), q("b", "Chihiro", None)], Duration::from_secs(5), false).await;
    assert_eq!(run.events.len(), 1);
    assert_eq!(run.events[0].lookup.state, LookupState::Disabled);
    assert!(run.events[0].lookup.remote.is_none());
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache").await, 0);
}

#[tokio::test]
async fn invalid_key_gives_unreachable_writes_nothing_and_is_not_retried_in_a_loop() {
    let db = memory_db().await;
    let fake = serve(|_, _| Resp { status: 401, headers: vec![], body: "{}".into(), delay_ms: 0 }).await;
    let h = health();
    let eng = engine_for(&db, &fake.base, h.clone());
    let run = run_with(&eng, vec![q("a", "Chihiro", None), q("b", "Le Roi Lion", None)], Duration::from_secs(30), false).await;
    assert!(run.events.iter().all(|e| e.lookup.state == LookupState::Unreachable && e.lookup.remote.is_none()));
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache").await, 0, "une erreur n'est jamais écrite");
    assert!(h.is_down());

    // Nouveau lot pendant le délai de grâce : pas une seule requête de plus.
    let before = fake.count();
    let eng2 = engine_for(&db, &fake.base, h.clone());
    let run2 = run_with(&eng2, vec![q("c", "Chihiro", None)], Duration::from_secs(30), false).await;
    assert_eq!(run2.events[0].lookup.state, LookupState::Unreachable);
    assert_eq!(fake.count(), before);
}

#[tokio::test]
async fn rate_limit_exhausted_marks_the_batch_unreachable() {
    let db = memory_db().await;
    let fake = serve(|_, _| Resp { status: 429, headers: vec![("Retry-After", "0".into())], body: "{}".into(), delay_ms: 0 }).await;
    let h = health();
    let eng = engine_for(&db, &fake.base, h.clone());
    let run = run_with(&eng, vec![q("a", "Chihiro", None)], Duration::from_secs(30), false).await;
    assert_eq!(run.events[0].lookup.state, LookupState::Unreachable);
    assert!(h.is_down());
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache").await, 0);
}

#[tokio::test]
async fn offline_serves_an_expired_entry_marked_stale_otherwise_unreachable() {
    let db = memory_db().await;
    // Entrée connue mais périmée (écrite il y a 200 jours).
    let old = rencodex::services::metadata::engine::now_secs() - 200 * 86_400;
    let key = cache_key("tmdb", None, &normalize_title("Chihiro"), None);
    cache::put(&db, &key, "tmdb", "any", "chihiro", &[movie(129, "Chihiro", 2001, &[16], "ja", 80.0)], 1, 90, 7, old).await.unwrap();

    let closed = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", closed.local_addr().unwrap());
    drop(closed);
    let mut cfg = fast_cfg(&base);
    cfg.attempts = 1;
    let client = Arc::new(TmdbClient::new("k", cfg).unwrap());
    let eng = Engine::new(db.clone(), Some(client), 90, 7, health());
    let run = run_with(&eng, vec![q("a", "Chihiro", None), q("b", "Totalement Inconnu", None)], Duration::from_secs(30), false).await;

    let stale = run.of("a");
    assert_eq!(stale.lookup.state, LookupState::Resolved);
    let r = stale.lookup.remote.as_ref().unwrap();
    assert!(r.stale && r.from_cache && r.is_animation);
    assert_eq!(run.of("b").lookup.state, LookupState::Unreachable);
    // L'entrée périmée n'a pas été écrasée par une erreur.
    assert!(matches!(cache::get(&db, &key, old + 1).await.unwrap(), CacheRead::Fresh(_)));
}

#[tokio::test]
async fn expired_entry_is_refreshed_when_the_network_works() {
    let db = memory_db().await;
    let fake = serve(catalogue(lion_catalogue())).await;
    let old = rencodex::services::metadata::engine::now_secs() - 30 * 86_400;
    let key = cache_key("tmdb", None, &normalize_title("Inconnu Total"), None);
    cache::put(&db, &key, "tmdb", "any", "inconnu total", &[], 0, 90, 7, old).await.unwrap(); // not_found, expiré (7 j)
    let eng = engine_for(&db, &fake.base, health());
    let run = run_with(&eng, vec![q("a", "Inconnu Total", None)], Duration::from_secs(30), false).await;
    assert_eq!(fake.count(), 1);
    assert!(!run.events[0].lookup.remote.as_ref().unwrap().stale);
}

#[tokio::test]
async fn zero_budget_switches_everything_to_unreachable_without_requests() {
    let db = memory_db().await;
    let fake = serve(catalogue(lion_catalogue())).await;
    let eng = engine_for(&db, &fake.base, health());
    let run = run_with(&eng, vec![q("a", "Chihiro", None), q("b", "Le Roi Lion", None)], Duration::ZERO, false).await;
    assert!(run.events.iter().all(|e| e.lookup.state == LookupState::Unreachable));
    assert_eq!(fake.count(), 0);
}

#[tokio::test]
async fn cancelled_batch_makes_no_request() {
    let db = memory_db().await;
    let fake = serve(catalogue(lion_catalogue())).await;
    let eng = engine_for(&db, &fake.base, health());
    let run = run_with(&eng, vec![q("a", "Chihiro", None)], Duration::from_secs(30), true).await;
    assert!(run.summary.cancelled);
    assert_eq!(fake.count(), 0);
}

#[tokio::test]
async fn same_title_with_different_years_shares_the_request_but_not_the_verdict() {
    let db = memory_db().await;
    let fake = serve(catalogue(vec![(
        "Cars",
        vec![multi_hit(920, "Cars", 2006, &[16], "en", 70.0), multi_hit(77, "Cars", 1974, &[18], "fr", 5.0)],
    )]))
    .await;
    let eng = engine_for(&db, &fake.base, health());
    let run = run_with(&eng, vec![q("a", "Cars", Some(2006)), q("b", "Cars", Some(1974)), q("c", "Cars", None)], Duration::from_secs(30), false).await;
    assert_eq!(fake.count(), 1);
    assert_eq!(run.of("a").lookup.remote.as_ref().unwrap().provider_id, Some(920));
    assert_eq!(run.of("b").lookup.remote.as_ref().unwrap().provider_id, Some(77));
    assert_eq!(run.of("c").lookup.remote.as_ref().unwrap().confidence, RemoteConfidence::Ambiguous);
    assert_eq!(run.of("a").key, run.of("b").key);
}

#[tokio::test]
async fn more_than_eight_homonyms_fall_back_to_a_year_specific_cache_key() {
    let db = memory_db().await;
    let results: Vec<_> = (0..10).map(|i| multi_hit(100 + i, "Robin des Bois", 1990 + (i as u16) * 3, &[if i == 4 { 16 } else { 12 }], "en", 50.0 - i as f64)).collect();
    let fake = serve(catalogue(vec![("Robin des Bois", results)])).await;
    let eng = engine_for(&db, &fake.base, health());
    // 1990 + 4*3 = 2002 → c'est le seul film d'animation, absent du top 8 « simple ».
    let run = run_with(&eng, vec![q("a", "Robin des Bois", Some(2002))], Duration::from_secs(30), false).await;
    let r = run.of("a").lookup.remote.clone().unwrap();
    assert_eq!((r.provider_id, r.is_animation, r.confidence), (Some(104), true, RemoteConfidence::Exact));
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache WHERE cache_key LIKE '%|2002'").await, 1);
    assert_eq!(fake.count(), 1);

    // Second passage : tout vient du cache, y compris la ligne « année ».
    let eng2 = engine_for(&db, &fake.base, health());
    let run2 = run_with(&eng2, vec![q("a", "Robin des Bois", Some(2002))], Duration::from_secs(30), false).await;
    assert_eq!(fake.count(), 1);
    assert_eq!(run2.of("a").lookup.remote.as_ref().unwrap().provider_id, Some(104));
}

#[tokio::test]
async fn malformed_response_is_unreachable_for_that_title_only_and_not_cached() {
    let db = memory_db().await;
    let fake = serve(|_, req| {
        if query_of(req) == "Chihiro" {
            Resp { status: 200, headers: vec![], body: "<html>oups</html>".into(), delay_ms: 0 }
        } else {
            ok(json!({"results":[multi_hit(8587, "Le Roi Lion", 1994, &[16], "en", 90.0)]}))
        }
    })
    .await;
    let h = health();
    let eng = engine_for(&db, &fake.base, h.clone());
    let run = run_with(&eng, vec![q("a", "Chihiro", None), q("b", "Le Roi Lion", None)], Duration::from_secs(30), false).await;
    assert_eq!(run.of("a").lookup.state, LookupState::Unreachable);
    assert_eq!(run.of("b").lookup.state, LookupState::Resolved);
    assert!(!h.is_down(), "une réponse illisible isolée ne coupe pas le lot");
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache").await, 1);
}

// ── Lot 5b : « Actualiser les métadonnées » (`Engine::with_refresh`) ────────────

fn refresh_engine_for(db: &DatabaseConnection, base: &str, health: Arc<Health>) -> Arc<Engine> {
    let client = Arc::new(TmdbClient::new("test-key", fast_cfg(base)).unwrap());
    Engine::with_refresh(db.clone(), Some(client), 90, 7, health)
}

#[tokio::test]
async fn refresh_ignores_a_fresh_cache_entry_and_rewrites_it() {
    let db = memory_db().await;
    // 1re réponse : film non animé ; les suivantes : film d'animation (la base a « changé »).
    let fake = serve(|i, _| {
        let genres: &[u32] = if i == 0 { &[12] } else { &[16] };
        ok(json!({"results":[multi_hit(8587, "Le Roi Lion", 1994, genres, "en", 90.0)]}))
    })
    .await;
    let eng = engine_for(&db, &fake.base, health());
    let run = run_with(&eng, vec![q("a", "Le Roi Lion", None)], Duration::from_secs(30), false).await;
    assert!(!run.of("a").lookup.remote.as_ref().unwrap().is_animation);
    // Sans « actualiser » : cache, aucune requête.
    let eng_plain = engine_for(&db, &fake.base, health());
    let _ = run_with(&eng_plain, vec![q("a", "Le Roi Lion", None)], Duration::from_secs(30), false).await;
    assert_eq!(fake.count(), 1);

    let eng_refresh = refresh_engine_for(&db, &fake.base, health());
    let run2 = run_with(&eng_refresh, vec![q("a", "Le Roi Lion", None)], Duration::from_secs(30), false).await;
    assert_eq!(fake.count(), 2, "le cache frais est ignoré : nouvelle requête");
    assert_eq!(eng_refresh.network_requests(), 1);
    let r = run2.of("a").lookup.remote.clone().unwrap();
    assert!(r.is_animation && !r.from_cache && !r.stale);
    assert_eq!(run2.summary.from_cache, 0);

    // La ligne a été réécrite : le passage suivant (sans « actualiser ») lit le nouveau verdict en cache.
    let eng3 = engine_for(&db, &fake.base, health());
    let run3 = run_with(&eng3, vec![q("a", "Le Roi Lion", None)], Duration::from_secs(30), false).await;
    assert_eq!(fake.count(), 2);
    let r3 = run3.of("a").lookup.remote.clone().unwrap();
    assert!(r3.is_animation && r3.from_cache);
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache").await, 1, "une seule ligne : réécrite, pas dupliquée");
}

#[tokio::test]
async fn refresh_on_a_title_never_seen_before_still_searches() {
    let db = memory_db().await;
    let fake = serve(catalogue(lion_catalogue())).await;
    let eng = refresh_engine_for(&db, &fake.base, health());
    let run = run_with(&eng, vec![q("a", "Chihiro", None)], Duration::from_secs(30), false).await;
    assert_eq!(fake.count(), 1);
    assert_eq!(run.of("a").lookup.state, LookupState::Resolved);
    assert!(run.of("a").lookup.remote.as_ref().unwrap().is_animation);
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache").await, 1);
}

#[tokio::test]
async fn refresh_with_more_than_eight_homonyms_also_drops_the_year_specific_rows() {
    let db = memory_db().await;
    let results: Vec<_> = (0..10).map(|i| multi_hit(100 + i, "Robin des Bois", 1990 + (i as u16) * 3, &[if i == 4 { 16 } else { 12 }], "en", 50.0 - i as f64)).collect();
    let fake = serve(catalogue(vec![("Robin des Bois", results)])).await;
    // Premier passage : deux années → deux lignes « année » (2002 et 1990) en plus de la ligne « simple ».
    let eng = engine_for(&db, &fake.base, health());
    let _ = run_with(&eng, vec![q("a", "Robin des Bois", Some(2002)), q("b", "Robin des Bois", Some(1990))], Duration::from_secs(30), false).await;
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache WHERE cache_key LIKE '%|2002'").await, 1);
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache WHERE cache_key LIKE '%|1990'").await, 1);
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache").await, 3);

    // « Actualiser » le seul fichier de 2002 : la ligne 1990 (périmée avec la nouvelle réponse) disparaît,
    // celle de 2002 est réécrite à partir de la même réponse réseau (une seule requête).
    let before = fake.count();
    let eng2 = refresh_engine_for(&db, &fake.base, health());
    let run = run_with(&eng2, vec![q("a", "Robin des Bois", Some(2002))], Duration::from_secs(30), false).await;
    assert_eq!(fake.count(), before + 1);
    let r = run.of("a").lookup.remote.clone().unwrap();
    assert_eq!((r.provider_id, r.is_animation, r.from_cache), (Some(104), true, false));
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache WHERE cache_key LIKE '%|2002'").await, 1);
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache WHERE cache_key LIKE '%|1990'").await, 0);
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache").await, 2);
}

#[tokio::test]
async fn refresh_offline_keeps_the_old_entry_and_serves_it_as_stale() {
    let db = memory_db().await;
    let now = rencodex::services::metadata::engine::now_secs();
    let key = cache_key("tmdb", None, &normalize_title("Chihiro"), None);
    cache::put(&db, &key, "tmdb", "any", "chihiro", &[movie(129, "Chihiro", 2001, &[16], "ja", 80.0)], 1, 90, 7, now).await.unwrap(); // entrée FRAÎCHE

    let closed = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", closed.local_addr().unwrap());
    drop(closed);
    let mut cfg = fast_cfg(&base);
    cfg.attempts = 1;
    let client = Arc::new(TmdbClient::new("k", cfg).unwrap());
    let eng = Engine::with_refresh(db.clone(), Some(client), 90, 7, health());
    let run = run_with(&eng, vec![q("a", "Chihiro", None), q("b", "Totalement Inconnu", None)], Duration::from_secs(30), false).await;

    let r = run.of("a").lookup.remote.clone().unwrap();
    assert_eq!(run.of("a").lookup.state, LookupState::Resolved);
    assert!(r.stale && r.from_cache && r.is_animation, "l'ancien verdict est conservé, marqué périmé");
    assert_eq!(run.of("b").lookup.state, LookupState::Unreachable, "sans entrée ni réseau : injoignable");
    // Rien n'a été effacé ni écrasé par l'échec.
    assert!(matches!(cache::get(&db, &key, now + 1).await.unwrap(), CacheRead::Fresh(_)));
}

#[tokio::test]
async fn refresh_with_detection_disabled_emits_disabled_without_touching_the_cache() {
    let db = memory_db().await;
    let eng = Engine::with_refresh(db.clone(), None, 90, 7, health());
    let run = run_with(&eng, vec![q("a", "Chihiro", None)], Duration::from_secs(5), false).await;
    assert_eq!(run.events[0].lookup.state, LookupState::Disabled);
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache").await, 0);
}

#[tokio::test]
async fn delete_year_keys_only_removes_rows_of_that_exact_title() {
    let db = memory_db().await;
    let now = rencodex::services::metadata::engine::now_secs();
    let plain = cache_key("tmdb", None, "dune", None);
    let other = cache_key("tmdb", None, "dune 2", None); // autre titre, préfixe textuel proche
    let c = [movie(1, "Dune", 1984, &[878], "en", 10.0)];
    for k in [plain.clone(), cache_key("tmdb", None, "dune", Some(1984)), cache_key("tmdb", None, "dune", Some(2021)), other.clone(), cache_key("tmdb", None, "dune 2", Some(2024))] {
        cache::put(&db, &k, "tmdb", "any", "dune", &c, 1, 90, 7, now).await.unwrap();
    }
    let n = cache::delete_year_keys(&db, &plain).await.unwrap();
    assert_eq!(n, 2);
    assert!(matches!(cache::get(&db, &plain, now).await.unwrap(), CacheRead::Fresh(_)), "la ligne simple reste");
    assert!(matches!(cache::get(&db, &other, now).await.unwrap(), CacheRead::Fresh(_)));
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache").await, 3);
}

#[test]
fn refresh_request_validation_gives_readable_errors() {
    use rencodex::commands::metadata_lookup::validate_refresh_request;
    assert!(validate_refresh_request(&[], true).unwrap_err().contains("Aucun fichier"));
    assert!(validate_refresh_request(&[q("a", "  ", None)], true).unwrap_err().contains("titre"));
    assert!(validate_refresh_request(&[q("a", "Chihiro", None)], false).unwrap_err().contains("désactivée"));
    assert!(validate_refresh_request(&[q("a", "Chihiro", None)], true).is_ok());
    assert!(validate_refresh_request(&[q("a", "", None), q("b", "Chihiro", None)], true).is_ok());
}

#[test]
fn forced_refresh_needs_a_key_but_not_the_switch() {
    use rencodex::commands::metadata_lookup::refresh_allowed;
    // détection active : toujours permis
    assert!(refresh_allowed(true, true, false));
    // désactivée : refusé sans `force`, permis avec `force` + clé, refusé sans clé même forcé
    assert!(!refresh_allowed(false, true, false));
    assert!(refresh_allowed(false, true, true));
    assert!(!refresh_allowed(false, false, true));
    assert!(!refresh_allowed(false, false, false));
}


// ── Apostrophes et titres alternatifs (« So Whats Wrong with Getting Reborn as a Goblin ») ─────────

const GOBLIN_FILE_TITLE: &str = "So Whats Wrong with Getting Reborn as a Goblin";
const GOBLIN_ALIAS: &str = "So What's Wrong with Getting Reborn as a Goblin?";

#[test]
fn normalize_glues_english_contractions_but_keeps_french_elisions() {
    assert_eq!(normalize_title("So What's Wrong"), normalize_title("So Whats Wrong"));
    assert_eq!(normalize_title("What\u{2019}s Up"), "whats up");
    assert_eq!(normalize_title("Don't Look Up"), normalize_title("Dont Look Up"));
    assert_eq!(normalize_title("We're the Millers"), "were the millers");
    assert_eq!(normalize_title("L'Âge de glace"), "age de glace");
    assert_eq!(normalize_title("Qu'est-ce qu'on a fait"), "qu est ce qu on a fait");
}

#[test]
fn parse_alternative_titles_reads_tv_results_and_movie_titles() {
    let tv = json!({"id":1,"results":[{"iso_3166_1":"US","title":" Reborn Goblin ","type":""},{"title":"Reborn Goblin"},{"title":""},{"iso_3166_1":"JP"}]}).to_string();
    assert_eq!(parse_alternative_titles(&tv, RemoteMediaType::Tv).unwrap(), vec!["Reborn Goblin".to_string()]);
    let movie = json!({"id":2,"titles":[{"title":"Spirited Away"},{"title":"Sen to Chihiro"}]}).to_string();
    assert_eq!(parse_alternative_titles(&movie, RemoteMediaType::Movie).unwrap().len(), 2);
    // Mauvaise clé pour le type : malformé, pas de panique.
    assert!(matches!(parse_alternative_titles(&movie, RemoteMediaType::Tv), Err(TmdbError::Malformed(_))));
    assert!(matches!(parse_alternative_titles("<html>", RemoteMediaType::Tv), Err(TmdbError::Malformed(_))));
}

fn goblin_candidate(aliases: &[&str]) -> Candidate {
    let mut c = cand(316694, RemoteMediaType::Tv, "Reborn Goblin", "転生ゴブリンだけど質問ある？", Some(2026), &[16, 10759], "ja", &["JP"], 40.0);
    c.aliases = aliases.iter().map(|a| a.to_string()).collect();
    c
}

#[test]
fn matching_sees_alternative_titles() {
    // Sans alias : le titre anglais complet ne ressemble à rien.
    let none = match_candidates(GOBLIN_FILE_TITLE, Some(2026), &[goblin_candidate(&[])]);
    assert_eq!(none.confidence, RemoteConfidence::NoMatch);
    // Avec l'alias (apostrophe et « ? » compris) : correspondance exacte.
    let m = match_candidates(GOBLIN_FILE_TITLE, Some(2026), &[goblin_candidate(&[GOBLIN_ALIAS])]);
    assert_eq!(m.confidence, RemoteConfidence::Exact, "{}", m.reason);
    assert_eq!(m.best.unwrap().id, 316694);
    // Écart d'une année (sorties locales) : toujours reconnu, jamais « exact » à tort.
    let m = match_candidates(GOBLIN_FILE_TITLE, Some(2030), &[goblin_candidate(&[GOBLIN_ALIAS])]);
    assert_eq!(m.confidence, RemoteConfidence::Close);
}

#[tokio::test]
async fn engine_fetches_alternative_titles_when_nothing_matches_then_caches_them() {
    let db = memory_db().await;
    let fake = serve(|_, req| {
        if req.starts_with("/tv/316694/alternative_titles") {
            ok(json!({"id":316694,"results":[{"iso_3166_1":"US","title":GOBLIN_ALIAS,"type":""}]}))
        } else if req.starts_with("/tv/") || req.starts_with("/movie/") {
            ok(json!({"results":[]}))
        } else {
            ok(json!({"results":[{"media_type":"tv","id":316694,"name":"Reborn Goblin","original_name":"転生ゴブリンだけど質問ある？",
                "first_air_date":"2026-10-05","genre_ids":[16,10759],"original_language":"ja","origin_country":["JP"],"popularity":40.0}]}))
        }
    })
    .await;
    let eng = engine_for(&db, &fake.base, health());
    let run = run_with(&eng, vec![q("C:\\v\\goblin.mkv", GOBLIN_FILE_TITLE, Some(2026))], Duration::from_secs(30), false).await;
    let r = run.of("C:\\v\\goblin.mkv").lookup.remote.clone().expect("verdict");
    assert_eq!(r.confidence, RemoteConfidence::Exact);
    assert_eq!((r.provider_id, r.title.as_str(), r.is_animation), (Some(316694), "Reborn Goblin", true));
    assert_eq!(fake.count(), 2, "1 recherche + 1 requête de titres alternatifs");
    assert_eq!(eng.network_requests(), 1, "les titres alternatifs ne comptent pas comme recherche");

    // Second passage : tout vient du cache (alias compris), aucune requête.
    let eng2 = engine_for(&db, &fake.base, health());
    let run2 = run_with(&eng2, vec![q("C:\\v\\goblin.mkv", GOBLIN_FILE_TITLE, Some(2026))], Duration::from_secs(30), false).await;
    assert_eq!(fake.count(), 2);
    let r2 = run2.of("C:\\v\\goblin.mkv").lookup.remote.clone().unwrap();
    assert!(r2.from_cache && r2.confidence == RemoteConfidence::Exact);
}

#[tokio::test]
async fn alternative_titles_failure_never_marks_the_base_unreachable() {
    let db = memory_db().await;
    let fake = serve(|_, req| {
        if req.starts_with("/tv/") {
            Resp { status: 404, headers: vec![], body: "{}".into(), delay_ms: 0 }
        } else {
            ok(json!({"results":[{"media_type":"tv","id":9,"name":"Autre Chose","original_name":"Other","first_air_date":"2020-01-01","genre_ids":[18],"original_language":"en","popularity":1.0}]}))
        }
    })
    .await;
    let h = health();
    let eng = engine_for(&db, &fake.base, h.clone());
    let run = run_with(&eng, vec![q("C:\\v\\x.mkv", "Titre Sans Rapport", None)], Duration::from_secs(30), false).await;
    let ev = run.of("C:\\v\\x.mkv");
    assert_eq!(ev.lookup.state, LookupState::Resolved);
    assert_eq!(ev.lookup.remote.as_ref().unwrap().confidence, RemoteConfidence::NoMatch);
    assert!(!h.is_down(), "un 404 sur /alternative_titles ne coupe pas la détection");
}


// ── Identification par identifiant TMDB ─────────────────────────────────────

#[test]
fn parse_details_reads_a_series_sheet() {
    let body = json!({"id":1429,"name":"L'Attaque des Titans","original_name":"進撃の巨人","first_air_date":"2013-04-07",
        "genres":[{"id":16,"name":"Animation"},{"id":10759,"name":"Action"}],"original_language":"ja","origin_country":["JP"],"popularity":300.0,
        "overview":" Un monde de murs. ","poster_path":"/aot.jpg","number_of_seasons":4,"number_of_episodes":94})
    .to_string();
    let d = parse_details(&body, RemoteMediaType::Tv).unwrap();
    let c = d.candidate;
    assert_eq!((c.id, c.mt, c.year), (1429, RemoteMediaType::Tv, Some(2013)));
    assert!(c.is_animation() && c.is_japanese());
    assert_eq!(c.countries, vec!["JP".to_string()]);
    assert_eq!((d.overview.as_str(), d.poster_path.as_deref(), d.seasons, d.episodes), ("Un monde de murs.", Some("/aot.jpg"), Some(4), Some(94)));
    assert_eq!(d.genres, vec!["Animation".to_string(), "Action".to_string()]);
}

#[test]
fn parse_details_falls_back_to_production_countries_for_movies() {
    let body = json!({"id":129,"title":"Le Voyage de Chihiro","original_title":"千と千尋の神隠し","release_date":"2001-07-20",
        "genres":[{"id":16,"name":"Animation"}],"original_language":"ja","production_countries":[{"iso_3166_1":"JP","name":"Japan"}]})
    .to_string();
    let d = parse_details(&body, RemoteMediaType::Movie).unwrap();
    let c = d.candidate;
    assert_eq!((c.id, c.mt, c.year), (129, RemoteMediaType::Movie, Some(2001)));
    assert_eq!(c.countries, vec!["JP".to_string()]);
    assert_eq!((d.poster_path, d.seasons, d.episodes), (None, None, None), "pas d'affiche ni de saisons pour ce film");
}

#[test]
fn parse_details_rejects_unusable_bodies() {
    assert!(matches!(parse_details("<html/>", RemoteMediaType::Tv), Err(TmdbError::Malformed(_))));
    assert!(matches!(parse_details("{\"success\":false}", RemoteMediaType::Tv), Err(TmdbError::Malformed(_))));
}

#[tokio::test]
async fn client_details_maps_404_to_not_found_without_retrying() {
    let fake = serve(|_, _| Resp { status: 404, headers: vec![], body: "{\"status_code\":34}".into(), delay_ms: 0 }).await;
    let client = TmdbClient::new("k", fast_cfg(&fake.base)).unwrap();
    assert_eq!(client.details(RemoteMediaType::Tv, 999_999_999).await.unwrap_err(), TmdbError::NotFound);
    assert_eq!(fake.count(), 1);
}

#[tokio::test]
async fn client_details_hits_the_endpoint_of_the_requested_type() {
    let fake = serve(|_, _| ok(json!({"id":1429,"name":"Shingeki no Kyojin","original_name":"Shingeki no Kyojin","first_air_date":"2013-04-07","genres":[{"id":16}]}))).await;
    let client = TmdbClient::new("k", fast_cfg(&fake.base)).unwrap();
    let c = client.details(RemoteMediaType::Tv, 1429).await.unwrap().candidate;
    assert_eq!((c.id, c.mt), (1429, RemoteMediaType::Tv));
}

// ── Choix de l'œuvre : tous les résultats d'une recherche ───────────────────

#[tokio::test]
async fn client_search_details_keeps_overviews_and_posters() {
    let fake = serve(|_, _| ok(json!({"results":[
        {"id":31911,"media_type":"tv","name":"Fullmetal Alchemist: Brotherhood","original_name":"鋼の錬金術師","first_air_date":"2009-04-05",
         "genre_ids":[16],"original_language":"ja","origin_country":["JP"],"overview":" Deux frères. ","poster_path":"/fma.jpg"},
        {"id":7,"media_type":"person","name":"Quelqu'un"},
        {"id":8,"media_type":"movie","title":"Sans affiche","poster_path":null}]})))
    .await;
    let client = TmdbClient::new("k", fast_cfg(&fake.base)).unwrap();
    let found = client.search_details(None, "Fullmetal Alchemist").await.unwrap();
    assert_eq!(found.iter().map(|d| d.candidate.id).collect::<Vec<_>>(), vec![31911, 8]);
    assert_eq!((found[0].overview.as_str(), found[0].poster_path.as_deref()), ("Deux frères.", Some("/fma.jpg")));
    assert_eq!((found[1].overview.as_str(), found[1].poster_path.as_deref()), ("", None));
    assert!(matches!(parse_search_details("{}", None), Err(TmdbError::Malformed(_))));
}

#[test]
fn choices_put_the_same_title_first_and_keep_the_order_of_the_base() {
    let list = [movie(1, "Monster Hunter", 2020, &[], "en", 90.0), movie(2, "Monsters", 2004, &[], "en", 50.0),
        movie(3, "Monster", 2003, &[], "en", 20.0), movie(4, "Monster", 2004, &[16], "ja", 10.0)];
    let order = |year: Option<u16>| {
        let mut l: Vec<&Candidate> = list.iter().collect();
        l.sort_by_key(|c| choice_rank("MONSTER", year, c));
        l.iter().map(|c| c.id).collect::<Vec<_>>()
    };
    assert_eq!(order(None), vec![3, 4, 1, 2]);
    assert_eq!(order(Some(2005)), vec![4, 3, 2, 1], "année à un an près : passe devant");
}

#[test]
fn search_request_needs_a_title_and_a_key() {
    use rencodex::commands::metadata_lookup::validate_search_request;
    assert!(validate_search_request("Monster", true).is_ok());
    assert!(validate_search_request("  ", true).unwrap_err().contains("titre"));
    assert!(validate_search_request("Monster", false).unwrap_err().contains("clé API"));
}

#[test]
fn identify_request_needs_a_valid_id_and_a_key() {
    use rencodex::commands::metadata_lookup::{not_found_message, validate_identify_request};
    assert!(validate_identify_request(1429, true).is_ok());
    assert!(validate_identify_request(0, true).unwrap_err().contains("invalide"));
    assert!(validate_identify_request(1429, false).unwrap_err().contains("clé API"));
    assert!(not_found_message(RemoteMediaType::Tv, 7).contains("série"));
    assert!(not_found_message(RemoteMediaType::Movie, 7).contains("film"));
}

#[test]
fn exact_result_describes_the_chosen_work_without_cache() {
    use rencodex::services::metadata::engine::exact_result_for;
    let r = exact_result_for(&cand(1429, RemoteMediaType::Tv, "L'Attaque des Titans", "進撃の巨人", Some(2013), &[16], "ja", &["JP"], 1.0));
    assert_eq!((r.provider_id, r.media_type, r.year), (Some(1429), Some(RemoteMediaType::Tv), Some(2013)));
    assert_eq!(r.confidence, RemoteConfidence::Exact);
    assert!(r.is_animation && !r.from_cache && !r.stale && r.fetched_at.is_some());
}

#[test]
fn poster_url_only_accepts_safe_relative_paths() {
    use rencodex::commands::metadata_lookup::poster_url;
    assert_eq!(poster_url("/aot-1_2.jpg").as_deref(), Some("https://image.tmdb.org/t/p/w185/aot-1_2.jpg"));
    for bad in ["", "/", "aot.jpg", "//evil.com/x.jpg", "/../x.jpg", "/a b.jpg", "/a?x=1", "https://evil.com/x.jpg"] {
        assert_eq!(poster_url(bad), None, "{bad}");
    }
}

#[tokio::test]
async fn disabled_detection_still_serves_titles_already_in_the_cache() {
    let db = memory_db().await;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64;
    let key = cache_key("tmdb", None, &normalize_title("Chihiro"), None);
    put(&db, &key, &sample(), now).await;

    let eng = Engine::new(db.clone(), None, 90, 7, health());
    let run = run_with(&eng, vec![q("a", "Chihiro", None), q("b", "Autre titre", None)], Duration::from_secs(5), false).await;

    let a = run.of("a");
    assert_eq!(a.lookup.state, LookupState::Resolved, "titre en cache : reconnu sans réseau");
    assert!(a.lookup.remote.as_ref().unwrap().from_cache);
    assert_eq!(run.of("b").lookup.state, LookupState::Disabled, "titre inconnu : toujours désactivé");
    assert_eq!(eng.network_requests(), 0);
    assert_eq!(scalar(&db, "SELECT COUNT(*) FROM metadata_cache").await, 1, "rien n'est écrit");
}

#[test]
fn lookup_allowed_needs_active_detection_or_the_cache_option() {
    use rencodex::commands::metadata_lookup::lookup_allowed;
    assert!(lookup_allowed(true, false));
    assert!(lookup_allowed(false, true));
    assert!(!lookup_allowed(false, false));
}
