//! Tests — recherche, téléchargement et caches OpenSubtitles (phase 1, partie 1b).
//!
//! Aucune requête réelle : le réseau est un faux serveur HTTP local (`tokio::net::TcpListener`).
//! Base SQLite EN MÉMOIRE et dossier temporaire pour le cache disque ; aucun global du crate.

use rencodex::services::subtitles::cache;
use rencodex::services::subtitles::opensubtitles::{
    build_query, parse_search, DownloadResult, OpenSubtitlesClient, OsConfig, OsError, SearchRequest,
};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

const KEY: &str = "os-api-key-0123456789";
const USER: &str = "alice";
const PASS: &str = "s3cret-pass-word";
const SRT: &str = "1\r\n00:00:01,000 --> 00:00:02,500\r\nBonjour.\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nAu revoir.\r\n";

// ── Faux serveur ────────────────────────────────────────────────────────────

#[allow(dead_code)]
struct Req {
    idx: usize,
    method: String,
    path: String,
    /// En-têtes bruts, en minuscules.
    head: String,
    body: String,
}

struct Resp {
    status: u16,
    headers: Vec<(&'static str, String)>,
    body: String,
    delay_ms: u64,
}

fn resp(status: u16, body: serde_json::Value) -> Resp {
    Resp { status, headers: vec![], body: body.to_string(), delay_ms: 0 }
}

#[allow(dead_code)]
struct Fake {
    base: String,
    hits: Arc<Mutex<Vec<(String, String)>>>,
    heads: Arc<Mutex<Vec<String>>>,
    bodies: Arc<Mutex<Vec<String>>>,
}

impl Fake {
    fn count(&self, method: &str, path: &str) -> usize {
        self.hits.lock().unwrap().iter().filter(|(m, p)| m == method && p == path).count()
    }
}

async fn serve(handler: impl Fn(&Req) -> Resp + Send + Sync + 'static) -> Fake {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let hits = Arc::new(Mutex::new(Vec::new()));
    let heads = Arc::new(Mutex::new(Vec::new()));
    let bodies = Arc::new(Mutex::new(Vec::new()));
    let handler = Arc::new(handler);
    let (h2, hd2, b2) = (hits.clone(), heads.clone(), bodies.clone());
    tokio::spawn(async move {
        loop {
            let Ok((mut sock, _)) = listener.accept().await else { return };
            let (hits, heads, bodies, handler) = (h2.clone(), hd2.clone(), b2.clone(), handler.clone());
            tokio::spawn(async move {
                let mut buf = Vec::new();
                let mut chunk = [0u8; 2048];
                let head_end = loop {
                    if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                        break i + 4;
                    }
                    match sock.read(&mut chunk).await {
                        Ok(0) | Err(_) => return,
                        Ok(n) => buf.extend_from_slice(&chunk[..n]),
                    }
                };
                let head = String::from_utf8_lossy(&buf[..head_end]).to_lowercase();
                let len = head
                    .lines()
                    .find_map(|l| l.strip_prefix("content-length:"))
                    .and_then(|v| v.trim().parse::<usize>().ok())
                    .unwrap_or(0);
                while buf.len() < head_end + len {
                    match sock.read(&mut chunk).await {
                        Ok(0) | Err(_) => break,
                        Ok(n) => buf.extend_from_slice(&chunk[..n]),
                    }
                }
                let body = String::from_utf8_lossy(&buf[head_end..]).into_owned();
                let first = head.lines().next().unwrap_or("").to_string();
                let mut parts = first.split_whitespace();
                let (method, path) = (parts.next().unwrap_or("").to_uppercase(), parts.next().unwrap_or("").to_string());
                let idx = {
                    let mut h = hits.lock().unwrap();
                    h.push((method.clone(), path.clone()));
                    h.len() - 1
                };
                heads.lock().unwrap().push(head.clone());
                bodies.lock().unwrap().push(body.clone());
                let r = handler(&Req { idx, method, path, head, body });
                if r.delay_ms > 0 {
                    tokio::time::sleep(Duration::from_millis(r.delay_ms)).await;
                }
                let mut out = format!(
                    "HTTP/1.1 {} X\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n",
                    r.status,
                    r.body.len()
                );
                for (k, v) in &r.headers {
                    out.push_str(&format!("{k}: {v}\r\n"));
                }
                out.push_str("\r\n");
                let _ = sock.write_all(out.as_bytes()).await;
                let _ = sock.write_all(r.body.as_bytes()).await;
                let _ = sock.shutdown().await;
            });
        }
    });
    Fake { base, hits, heads, bodies }
}

fn fast_cfg(base: &str) -> OsConfig {
    OsConfig {
        base_url: base.to_string(),
        timeout: Duration::from_millis(400),
        login_min_interval: Duration::ZERO,
        retry_cap: Duration::from_secs(2),
        user_agent: "RenCodeX v0.0.0-test".into(),
    }
}


/// JWT factice (non signé) dont la charge utile porte `exp`.
fn jwt(exp: u64) -> String {
    use base64::Engine;
    let e = base64::engine::general_purpose::URL_SAFE_NO_PAD;
    format!("{}.{}.sig", e.encode(r#"{"alg":"HS256"}"#), e.encode(format!(r#"{{"exp":{exp}}}"#)))
}

fn far_future() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() + 86_400
}

fn login_ok(exp: u64) -> Resp {
    resp(
        200,
        serde_json::json!({
            "token": jwt(exp), "status": 200,
            "user": { "allowed_downloads": 100, "remaining_downloads": 42, "level": "Sub leecher", "user_id": 7 }
        }),
    )
}

#[allow(dead_code)]
fn user_ok() -> Resp {
    resp(200, serde_json::json!({ "data": { "allowed_downloads": 100, "remaining_downloads": 40, "level": "Sub leecher", "user_id": 7 } }))
}


fn client(base: &str, dir: &std::path::Path) -> OpenSubtitlesClient {
    OpenSubtitlesClient::new(KEY, USER, PASS, fast_cfg(base))
        .unwrap()
        .with_search_interval(Duration::ZERO)
        .with_cache_dir(dir.to_path_buf())
}

fn sub_item(top_id: &str, file_ids: &[u64]) -> serde_json::Value {
    let files: Vec<_> = file_ids.iter().map(|f| serde_json::json!({ "file_id": f, "cd_number": 1, "file_name": format!("Cheers.S01E03.{f}.srt") })).collect();
    serde_json::json!({
        "id": top_id, "type": "subtitle",
        "attributes": {
            "subtitle_id": top_id, "language": "fr", "download_count": 12, "hearing_impaired": false, "hd": true, "fps": 23.976,
            "votes": 2, "ratings": 8.5, "from_trusted": true, "foreign_parts_only": false, "upload_date": "2025-05-02T19:54:42Z",
            "ai_translated": false, "machine_translated": false, "moviehash_match": true,
            "release": "Cheers.S01E03.720p.WEB.x264-GalaxyTV", "uploader": { "uploader_id": 1, "name": "bob", "rank": "x" },
            "feature_details": { "feature_type": "Episode", "year": 1982, "title": "Give Me a Ring Sometime", "imdb_id": 539911, "tmdb_id": 7645,
                "season_number": 1, "episode_number": 3, "parent_imdb_id": 83399, "parent_tmdb_id": 141 },
            "url": "https://www.opensubtitles.com/x", "files": files
        }
    })
}

fn search_body(items: Vec<serde_json::Value>) -> serde_json::Value {
    serde_json::json!({ "total_pages": 1, "total_count": items.len(), "per_page": 50, "page": 1, "data": items })
}

/// Serveur dont `/login` réussit et dont `/subtitles*` est confié à `f`.
async fn serve_search(f: impl Fn(&Req) -> Resp + Send + Sync + 'static) -> Fake {
    serve(move |r| {
        if r.path.starts_with("/login") {
            login_ok(far_future())
        } else {
            f(r)
        }
    })
    .await
}

fn hash16() -> String {
    "8e245d9679d31e12".to_string()
}

fn req_hash() -> SearchRequest {
    SearchRequest { moviehash: Some(hash16()), filename: Some("Cheers.S01E03.mkv".into()), languages: vec!["fr".into(), "EN".into()], ..Default::default() }
}

// ── Construction de la requête ──────────────────────────────────────────────

fn keys(q: &[(String, String)]) -> Vec<&str> {
    q.iter().map(|(k, _)| k.as_str()).collect()
}

fn val<'a>(q: &'a [(String, String)], k: &str) -> Option<&'a str> {
    q.iter().find(|(kk, _)| kk == k).map(|(_, v)| v.as_str())
}

#[test]
fn query_hash_plus_filename_and_sorted_languages() {
    let q = build_query(&req_hash());
    assert_eq!(keys(&q), vec!["languages", "moviehash", "query"]);
    assert_eq!(val(&q, "languages"), Some("en,fr"));
    assert_eq!(val(&q, "moviehash"), Some("8e245d9679d31e12"));
}

#[test]
fn query_ids_take_priority_over_filename() {
    let r = SearchRequest { tmdb_id: Some(7645), filename: Some("x.mkv".into()), year: Some(1982), kind: Some("movie".into()), ..Default::default() };
    let q = build_query(&r);
    assert_eq!(keys(&q), vec!["tmdb_id"]);
}

#[test]
fn query_series_uses_parent_with_season_and_episode() {
    let r = SearchRequest { tmdb_id: Some(7645), parent_tmdb_id: Some(141), season_number: Some(1), episode_number: Some(3), ..Default::default() };
    let q = build_query(&r);
    assert_eq!(keys(&q), vec!["episode_number", "parent_tmdb_id", "season_number"]);
}

#[test]
fn query_fallback_is_filename_year_type() {
    let r = SearchRequest { filename: Some("  Film  ".into()), year: Some(2001), kind: Some("movie".into()), ..Default::default() };
    let q = build_query(&r);
    assert_eq!(keys(&q), vec!["query", "type", "year"]);
    assert_eq!(val(&q, "query"), Some("Film"));
}

#[test]
fn query_invalid_hash_is_dropped_and_empty_request_is_empty() {
    let r = SearchRequest { moviehash: Some("zz".into()), ..Default::default() };
    assert!(build_query(&r).is_empty());
    assert!(build_query(&SearchRequest { languages: vec!["fr".into()], ..Default::default() }).is_empty());
}

// ── Lecture de la réponse ───────────────────────────────────────────────────

#[test]
fn parse_uses_files_file_id_never_the_top_level_id() {
    let body = search_body(vec![sub_item("10139516", &[11047023])]).to_string();
    let r = parse_search(&body).unwrap();
    assert_eq!(r.len(), 1);
    assert_eq!(r[0].file_id, 11047023);
    assert_eq!(r[0].subtitle_id, "10139516");
    assert_ne!(r[0].file_id.to_string(), r[0].subtitle_id);
    assert_eq!(r[0].tmdb_id, Some(7645));
    assert_eq!(r[0].uploader_name.as_deref(), Some("bob"));
}

#[test]
fn parse_skips_results_without_files_and_expands_multi_cd() {
    let no_files = sub_item("111", &[]);
    let multi = sub_item("222", &[501, 502]);
    let r = parse_search(&search_body(vec![no_files, multi]).to_string()).unwrap();
    assert_eq!(r.iter().map(|x| x.file_id).collect::<Vec<_>>(), vec![501, 502]);
    assert!(r.iter().all(|x| x.subtitle_id == "222"));
}

// ── Recherche (HTTP) ────────────────────────────────────────────────────────

#[tokio::test]
async fn search_success_one_result_and_query_is_sorted() {
    let fake = serve_search(|_| resp(200, search_body(vec![sub_item("10139516", &[11047023])]))).await;
    let dir = tempfile::tempdir().unwrap();
    let r = client(&fake.base, dir.path()).search_subtitles(req_hash()).await.unwrap();
    assert_eq!(r.len(), 1);
    assert_eq!(r[0].file_id, 11047023);
    let hits = fake.hits.lock().unwrap().clone();
    let path = hits.iter().find(|(_, p)| p.starts_with("/subtitles")).unwrap().1.clone();
    let query = path.split_once('?').unwrap().1;
    let names: Vec<&str> = query.split('&').map(|kv| kv.split('=').next().unwrap()).collect();
    let mut sorted = names.clone();
    sorted.sort();
    assert_eq!(names, sorted);
    assert!(query.contains("moviehash=8e245d9679d31e12"));
}

#[tokio::test]
async fn search_success_zero_results() {
    let fake = serve_search(|_| resp(200, search_body(vec![]))).await;
    let dir = tempfile::tempdir().unwrap();
    assert!(client(&fake.base, dir.path()).search_subtitles(req_hash()).await.unwrap().is_empty());
}

#[tokio::test]
async fn search_malformed_bodies() {
    for body in ["not json", r#"{"nope":1}"#] {
        let fake = serve_search(move |_| Resp { status: 200, headers: vec![], body: body.to_string(), delay_ms: 0 }).await;
        let dir = tempfile::tempdir().unwrap();
        let e = client(&fake.base, dir.path()).search_subtitles(req_hash()).await.unwrap_err();
        assert!(matches!(e, OsError::Malformed(_)), "{e:?}");
    }
}

#[tokio::test]
async fn search_401_relogs_once_then_unauthorized() {
    let fake = serve_search(|_| resp(401, serde_json::json!({}))).await;
    let dir = tempfile::tempdir().unwrap();
    let e = client(&fake.base, dir.path()).search_subtitles(req_hash()).await.unwrap_err();
    assert_eq!(e, OsError::Unauthorized);
    assert_eq!(fake.count("POST", "/login"), 2);
}

#[tokio::test]
async fn search_403_is_forbidden() {
    let fake = serve_search(|_| resp(403, serde_json::json!({}))).await;
    let dir = tempfile::tempdir().unwrap();
    assert_eq!(client(&fake.base, dir.path()).search_subtitles(req_hash()).await.unwrap_err(), OsError::Forbidden);
}

#[tokio::test]
async fn search_406_is_quota_exceeded_with_reset() {
    let fake = serve_search(|_| resp(406, serde_json::json!({ "remaining": 0, "reset_time_utc": "2026-11-06T00:00:00Z" }))).await;
    let dir = tempfile::tempdir().unwrap();
    let e = client(&fake.base, dir.path()).search_subtitles(req_hash()).await.unwrap_err();
    assert_eq!(e, OsError::QuotaExceeded { reset_at: Some("2026-11-06T00:00:00Z".into()) });
}

#[tokio::test]
async fn search_429_with_long_retry_after_is_returned() {
    let fake = serve_search(|_| Resp { status: 429, headers: vec![("Retry-After", "30".into())], body: "{}".into(), delay_ms: 0 }).await;
    let dir = tempfile::tempdir().unwrap();
    let e = client(&fake.base, dir.path()).search_subtitles(req_hash()).await.unwrap_err();
    assert_eq!(e, OsError::RateLimited { retry_after: Some(30) });
}

#[tokio::test]
async fn search_timeout() {
    let fake = serve_search(|_| Resp { status: 200, headers: vec![], body: "{}".into(), delay_ms: 1500 }).await;
    let dir = tempfile::tempdir().unwrap();
    let e = client(&fake.base, dir.path()).search_subtitles(req_hash()).await.unwrap_err();
    assert_eq!(e, OsError::Timeout);
}

#[tokio::test]
async fn search_without_usable_criteria_sends_nothing() {
    let fake = serve_search(|_| resp(200, search_body(vec![]))).await;
    let dir = tempfile::tempdir().unwrap();
    let e = client(&fake.base, dir.path()).search_subtitles(SearchRequest::default()).await.unwrap_err();
    assert!(matches!(e, OsError::Malformed(_)));
    assert!(fake.hits.lock().unwrap().is_empty());
}

#[tokio::test]
async fn consecutive_searches_are_spaced() {
    let fake = serve_search(|_| resp(200, search_body(vec![]))).await;
    let dir = tempfile::tempdir().unwrap();
    let c = client(&fake.base, dir.path()).with_search_interval(Duration::from_millis(250));
    c.search_subtitles(req_hash()).await.unwrap();
    let t = std::time::Instant::now();
    c.search_subtitles(req_hash()).await.unwrap();
    assert!(t.elapsed() >= Duration::from_millis(200), "{:?}", t.elapsed());
}

// ── Téléchargement (HTTP + disque) ──────────────────────────────────────────

/// `/login`, `POST /download` (lien vers ce même serveur), `GET /dl/<n>` (contenu `content`).
async fn serve_download(content: &'static str, download_status: u16) -> Fake {
    let base = Arc::new(Mutex::new(String::new()));
    let b2 = base.clone();
    let fake = serve(move |r| {
        if r.path.starts_with("/login") {
            login_ok(far_future())
        } else if r.method == "POST" && r.path == "/download" {
            if download_status == 406 {
                return resp(406, serde_json::json!({ "remaining": 0, "reset_time_utc": "2026-11-06T00:00:00Z" }));
            }
            resp(200, serde_json::json!({
                "link": format!("{}/dl/1", b2.lock().unwrap()), "file_name": "Cheers.S01E03.srt",
                "requests": 1, "remaining": 19, "reset_time_utc": "2026-11-06T00:00:00Z"
            }))
        } else if r.path.starts_with("/dl/") {
            Resp { status: 200, headers: vec![], body: content.to_string(), delay_ms: 0 }
        } else {
            resp(404, serde_json::json!({}))
        }
    })
    .await;
    *base.lock().unwrap() = fake.base.clone();
    fake
}

#[tokio::test]
async fn download_success_writes_part_then_renames_and_sends_no_auth_to_link() {
    let fake = serve_download(SRT, 200).await;
    let dir = tempfile::tempdir().unwrap();
    let r: DownloadResult = client(&fake.base, dir.path()).download_subtitle(11047023).await.unwrap();
    assert_eq!(r.path, dir.path().join("11047023.srt"));
    assert_eq!(std::fs::read_to_string(&r.path).unwrap(), SRT);
    assert!(!dir.path().join("11047023.srt.part").exists());
    assert_eq!(r.remaining, Some(19));
    assert_eq!(r.reset_at.as_deref(), Some("2026-11-06T00:00:00Z"));
    assert_eq!(r.file_name, "Cheers.S01E03.srt");
    assert!(!r.from_cache);
    let body = fake.bodies.lock().unwrap().iter().find(|b| b.contains("file_id")).cloned().unwrap();
    let v: serde_json::Value = serde_json::from_str(&body).unwrap();
    assert_eq!(v["file_id"], 11047023);
    assert_eq!(v["sub_format"], "srt");
    let heads = fake.heads.lock().unwrap().clone();
    let link_head = heads.iter().find(|h| h.starts_with("get /dl/")).unwrap();
    assert!(!link_head.contains("api-key") && !link_head.contains("authorization"), "{link_head}");
}

#[tokio::test]
async fn download_reuses_disk_cache_without_any_http_call() {
    let fake = serve_download(SRT, 200).await;
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("42.srt"), SRT).unwrap();
    let r = client(&fake.base, dir.path()).download_subtitle(42).await.unwrap();
    assert!(r.from_cache);
    assert_eq!(r.path, dir.path().join("42.srt"));
    assert!(fake.hits.lock().unwrap().is_empty(), "aucun appel HTTP attendu : {:?}", fake.hits.lock().unwrap());
}

#[tokio::test]
async fn download_twice_calls_download_endpoint_once() {
    let fake = serve_download(SRT, 200).await;
    let dir = tempfile::tempdir().unwrap();
    let c = client(&fake.base, dir.path());
    c.download_subtitle(7).await.unwrap();
    c.download_subtitle(7).await.unwrap();
    assert_eq!(fake.count("POST", "/download"), 1);
}

#[tokio::test]
async fn download_malformed_content_is_rejected_and_nothing_is_written() {
    let fake = serve_download("<html>erreur</html>", 200).await;
    let dir = tempfile::tempdir().unwrap();
    let e = client(&fake.base, dir.path()).download_subtitle(9).await.unwrap_err();
    assert!(matches!(e, OsError::Malformed(_)), "{e:?}");
    assert!(!dir.path().join("9.srt").exists());
    assert!(!dir.path().join("9.srt.part").exists());
}

#[tokio::test]
async fn download_corrupt_cache_file_is_downloaded_again() {
    let fake = serve_download(SRT, 200).await;
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("5.srt"), "garbage").unwrap();
    let r = client(&fake.base, dir.path()).download_subtitle(5).await.unwrap();
    assert!(!r.from_cache);
    assert_eq!(std::fs::read_to_string(dir.path().join("5.srt")).unwrap(), SRT);
}

#[tokio::test]
async fn download_quota_exhausted() {
    let fake = serve_download(SRT, 406).await;
    let dir = tempfile::tempdir().unwrap();
    let e = client(&fake.base, dir.path()).download_subtitle(3).await.unwrap_err();
    assert_eq!(e, OsError::QuotaExceeded { reset_at: Some("2026-11-06T00:00:00Z".into()) });
    assert!(!dir.path().join("3.srt").exists());
}

#[tokio::test]
async fn download_rejects_zero_id() {
    let fake = serve_download(SRT, 200).await;
    let dir = tempfile::tempdir().unwrap();
    assert!(matches!(client(&fake.base, dir.path()).download_subtitle(0).await.unwrap_err(), OsError::Malformed(_)));
    assert!(fake.hits.lock().unwrap().is_empty());
}

// ── Cache disque et clé ─────────────────────────────────────────────────────

#[test]
fn srt_plausibility() {
    assert!(cache::looks_like_srt(SRT.as_bytes()));
    let mut bom = vec![0xEF, 0xBB, 0xBF];
    bom.extend_from_slice(SRT.as_bytes());
    assert!(cache::looks_like_srt(&bom));
    assert!(!cache::looks_like_srt(b""));
    assert!(!cache::looks_like_srt(b"<html>x</html>"));
    assert!(!cache::looks_like_srt(b"WEBVTT\n\n00:00.000 --> 00:01.000\nx"));
    assert!(!cache::looks_like_srt(b"1\n00:00:01 no arrow"));
}

#[test]
fn write_atomic_leaves_no_part_file() {
    let dir = tempfile::tempdir().unwrap();
    let p = cache::write_atomic(&dir.path().join("sub"), 1, SRT.as_bytes()).unwrap();
    assert!(p.exists());
    assert!(!p.with_extension("srt.part").exists());
    assert_eq!(cache::cached_file(&dir.path().join("sub"), 1), Some(p));
    assert_eq!(cache::cached_file(&dir.path().join("sub"), 2), None);
}

#[test]
fn request_key_is_stable_and_normalized() {
    let a = SearchRequest { languages: vec!["fr".into(), "en".into()], filename: Some(" A.mkv ".into()), moviehash: Some("ABCDEF0123456789".into()), tmdb_id: Some(1), ..Default::default() };
    let b = SearchRequest { languages: vec!["EN".into(), "fr".into(), "en".into()], filename: Some("a.mkv".into()), moviehash: Some("abcdef0123456789".into()), tmdb_id: Some(1), ..Default::default() };
    assert_eq!(cache::request_key(&a), cache::request_key(&b));
    let c = SearchRequest { tmdb_id: Some(2), ..a.clone() };
    assert_ne!(cache::request_key(&a), cache::request_key(&c));
    assert!(cache::request_key(&a).starts_with("os1|episode_number="));
}

// ── DB-BEGIN : migration, cache SQLite, commande (base mémoire) ─────────────

use rencodex::commands::opensubtitles::{run_search_batch, SearchEvent};
use rencodex::db;
use rencodex::services::subtitles::opensubtitles::SearchResult;
use sea_orm::{ConnectOptions, ConnectionTrait, Database, DatabaseConnection, DbBackend, Statement};

async fn memory_db() -> DatabaseConnection {
    let mut opt = ConnectOptions::new("sqlite::memory:");
    opt.max_connections(1).min_connections(1).sqlx_logging(false);
    let db = Database::connect(opt).await.expect("connexion SQLite mémoire");
    db::apply_migrations(&db).await.expect("migrations");
    db
}

fn one_result() -> Vec<SearchResult> {
    parse_search(&search_body(vec![sub_item("1", &[10])]).to_string()).unwrap()
}

#[tokio::test]
async fn migration_applies_twice_and_creates_the_table() {
    let db = memory_db().await;
    db::apply_migrations(&db).await.expect("2e application");
    let row = db.query_one(Statement::from_string(DbBackend::Sqlite, "SELECT COUNT(*) FROM subtitle_search_cache".to_string())).await.unwrap().unwrap();
    assert_eq!(row.try_get_by_index::<i64>(0).unwrap(), 0);
    assert!(include_str!("../src/migrations/m20240101_000006_subtitle_cache.sql").contains("CREATE TABLE IF NOT EXISTS subtitle_search_cache"));
}

#[tokio::test]
async fn cache_hit_miss_and_ttls() {
    let db = memory_db().await;
    let req = req_hash();
    let key = cache::request_key(&req);
    assert_eq!(cache::get(&db, &key, 1000).await.unwrap(), None);
    cache::put(&db, &key, &req, &one_result(), 1000).await.unwrap();
    let hit = cache::get(&db, &key, 1001).await.unwrap().unwrap();
    assert!(hit.found && hit.results.len() == 1);
    // found : 7 jours
    assert!(cache::get(&db, &key, 1000 + 7 * 86_400 - 1).await.unwrap().is_some());
    assert!(cache::get(&db, &key, 1000 + 7 * 86_400).await.unwrap().is_none());
    // not_found : 24 h
    let k2 = cache::request_key(&SearchRequest { tmdb_id: Some(9), ..Default::default() });
    cache::put(&db, &k2, &req, &[], 1000).await.unwrap();
    let miss = cache::get(&db, &k2, 1001).await.unwrap().unwrap();
    assert!(!miss.found && miss.results.is_empty());
    assert!(cache::get(&db, &k2, 1000 + 86_400 - 1).await.unwrap().is_some());
    assert!(cache::get(&db, &k2, 1000 + 86_400).await.unwrap().is_none());
}

#[tokio::test]
async fn cache_purge_and_clear() {
    let db = memory_db().await;
    let req = req_hash();
    cache::put(&db, "a", &req, &[], 0).await.unwrap(); // expire à 86 400
    cache::put(&db, "b", &req, &one_result(), 0).await.unwrap(); // expire à 604 800
    // Expirée depuis moins de 7 jours : conservée.
    assert_eq!(cache::purge_expired(&db, 86_400 + 6 * 86_400).await.unwrap(), 0);
    // Expirée depuis plus de 7 jours : retirée (a seulement).
    assert_eq!(cache::purge_expired(&db, 86_400 + 7 * 86_400 + 1).await.unwrap(), 1);
    assert_eq!(cache::count(&db).await.unwrap(), 1);
    assert_eq!(cache::clear(&db).await.unwrap(), 1);
    assert_eq!(cache::count(&db).await.unwrap(), 0);
}

#[tokio::test]
async fn cache_corrupt_row_is_a_miss() {
    let db = memory_db().await;
    db.execute_unprepared("INSERT INTO subtitle_search_cache VALUES ('k', '{}', 'pas du json', 'found', 0, 9999999999)").await.unwrap();
    assert_eq!(cache::get(&db, "k", 1).await.unwrap(), None);
}

fn collect() -> (Arc<Mutex<Vec<SearchEvent>>>, Arc<dyn Fn(SearchEvent) + Send + Sync>) {
    let store = Arc::new(Mutex::new(Vec::new()));
    let s2 = store.clone();
    (store, Arc::new(move |e| s2.lock().unwrap().push(e)))
}

#[tokio::test]
async fn batch_dedupes_caches_and_serves_from_cache() {
    let fake = serve_search(|_| resp(200, search_body(vec![sub_item("1", &[10])]))).await;
    let dir = tempfile::tempdir().unwrap();
    let db = memory_db().await;
    let c = client(&fake.base, dir.path());
    let other = SearchRequest { tmdb_id: Some(5), ..Default::default() };
    let (store, emit) = collect();
    let s = run_search_batch(&db, &c, vec![req_hash(), req_hash(), other.clone()], 3, Arc::new(|| false), emit).await;
    assert_eq!((s.requests, s.found, s.errors, s.skipped), (2, 2, 0, 0));
    assert_eq!(store.lock().unwrap().len(), 2);
    assert!(store.lock().unwrap().iter().all(|e| e.epoch == 3 && !e.from_cache && e.results[0].file_id == 10));
    let hits_before = fake.hits.lock().unwrap().iter().filter(|(_, p)| p.starts_with("/subtitles")).count();
    assert_eq!(hits_before, 2);
    let (store2, emit2) = collect();
    run_search_batch(&db, &c, vec![req_hash(), other], 4, Arc::new(|| false), emit2).await;
    assert!(store2.lock().unwrap().iter().all(|e| e.from_cache));
    let hits_after = fake.hits.lock().unwrap().iter().filter(|(_, p)| p.starts_with("/subtitles")).count();
    assert_eq!(hits_after, hits_before);
}

#[tokio::test]
async fn batch_never_caches_errors_and_stops_on_blocking_error() {
    let fake = serve_search(|_| resp(403, serde_json::json!({}))).await;
    let dir = tempfile::tempdir().unwrap();
    let db = memory_db().await;
    let c = client(&fake.base, dir.path());
    let (store, emit) = collect();
    let reqs = vec![req_hash(), SearchRequest { tmdb_id: Some(5), ..Default::default() }];
    let s = run_search_batch(&db, &c, reqs, 1, Arc::new(|| false), emit).await;
    assert_eq!(s.errors, 2);
    assert!(store.lock().unwrap().iter().all(|e| e.status == "error" && e.error.is_some()));
    assert_eq!(fake.hits.lock().unwrap().iter().filter(|(_, p)| p.starts_with("/subtitles")).count(), 1, "la 2e requête ne part pas");
    assert_eq!(cache::count(&db).await.unwrap(), 0);
}

#[tokio::test]
async fn batch_stops_when_epoch_is_stale() {
    let fake = serve_search(|_| resp(200, search_body(vec![]))).await;
    let dir = tempfile::tempdir().unwrap();
    let db = memory_db().await;
    let (store, emit) = collect();
    let s = run_search_batch(&db, &client(&fake.base, dir.path()), vec![req_hash()], 1, Arc::new(|| true), emit).await;
    assert_eq!((s.requests, s.skipped), (1, 1));
    assert!(store.lock().unwrap().is_empty());
}
// ── DB-END ──────────────────────────────────────────────────────────────────
