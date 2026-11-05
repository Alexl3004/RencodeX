//! Tests — client OpenSubtitles (phase 1, partie 1a) : hash `moviehash`, login, re-login, commande de test.
//!
//! Aucune requête réelle : le réseau est un faux serveur HTTP local (`tokio::net::TcpListener`).

use rencodex::commands::opensubtitles::{hash_path, resolve_inputs, run_connection_test, TestInputs};
use rencodex::models::OpenSubtitlesConfig;
use rencodex::services::subtitles::opensubtitles::{
    compute_moviehash, jwt_exp, normalize_base_url, HashError, OpenSubtitlesClient, OsConfig, OsError,
};
use std::io::Write;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;

const KEY: &str = "os-api-key-0123456789";
const USER: &str = "alice";
const PASS: &str = "s3cret-pass-word";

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

fn client(base: &str) -> OpenSubtitlesClient {
    OpenSubtitlesClient::new(KEY, USER, PASS, fast_cfg(base)).unwrap()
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

fn user_ok() -> Resp {
    resp(200, serde_json::json!({ "data": { "allowed_downloads": 100, "remaining_downloads": 40, "level": "Sub leecher", "user_id": 7 } }))
}

// ── moviehash ───────────────────────────────────────────────────────────────

fn tmp_file(bytes: &[u8]) -> tempfile::NamedTempFile {
    let mut f = tempfile::NamedTempFile::new().unwrap();
    f.write_all(bytes).unwrap();
    f.flush().unwrap();
    f
}

/// Référence naïve : tout le fichier en mémoire.
fn naive_hash(bytes: &[u8]) -> String {
    let size = bytes.len();
    let n = size.min(65536);
    let sum = |b: &[u8]| b.chunks_exact(8).fold(0u64, |a, w| a.wrapping_add(u64::from_le_bytes(w.try_into().unwrap())));
    let h = (size as u64).wrapping_add(sum(&bytes[..n])).wrapping_add(sum(&bytes[size - n..]));
    format!("{h:016x}")
}

fn pattern(len: usize) -> Vec<u8> {
    (0..len).map(|i| ((i * 31 + i / 7) % 251) as u8).collect()
}

#[test]
fn moviehash_long_file_matches_the_reference_and_is_stable() {
    let data = pattern(300_000);
    let f = tmp_file(&data);
    let a = compute_moviehash(f.path()).unwrap();
    assert_eq!(a.len(), 16);
    assert!(a.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase()));
    assert_eq!(a, naive_hash(&data));
    assert_eq!(a, compute_moviehash(f.path()).unwrap());
}

#[test]
fn moviehash_short_files_use_overlapping_blocks() {
    for len in [8usize, 1003, 70_000, 131_071] {
        let data = pattern(len);
        let f = tmp_file(&data);
        let h = compute_moviehash(f.path()).unwrap();
        assert_eq!(h.len(), 16, "len {len}");
        assert_eq!(h, naive_hash(&data), "len {len}");
    }
}

#[test]
fn moviehash_depends_on_size_and_content_at_both_ends() {
    let mut data = pattern(200_000);
    let base = compute_moviehash(tmp_file(&data).path()).unwrap();
    data[10] ^= 0xFF;
    assert_ne!(base, compute_moviehash(tmp_file(&data).path()).unwrap());
    data[10] ^= 0xFF;
    let last = data.len() - 1;
    data[last] ^= 0xFF;
    assert_ne!(base, compute_moviehash(tmp_file(&data).path()).unwrap());
    // Un octet modifié au milieu (hors des deux blocs) ne change rien.
    data[last] ^= 0xFF;
    data[100_000] ^= 0xFF;
    assert_eq!(base, compute_moviehash(tmp_file(&data).path()).unwrap());
}

#[test]
fn moviehash_reports_empty_tiny_and_missing_files() {
    assert_eq!(compute_moviehash(tmp_file(&[]).path()), Err(HashError::TooSmall(0)));
    assert_eq!(compute_moviehash(tmp_file(&[1, 2, 3]).path()), Err(HashError::TooSmall(3)));
    assert!(matches!(compute_moviehash(std::path::Path::new("/definitely/not/here.mkv")), Err(HashError::Io(_))));
}

#[test]
fn hash_path_matches_compute_moviehash_and_reports_errors_readably() {
    let data = pattern(300_000);
    let f = tmp_file(&data);
    assert_eq!(hash_path(f.path().to_str().unwrap()), Ok(naive_hash(&data)));
    assert!(hash_path("/definitely/not/here.mkv").unwrap_err().contains("Lecture du fichier impossible"));
    assert!(hash_path(tmp_file(&[1, 2, 3]).path().to_str().unwrap()).unwrap_err().contains("trop petit"));
}

// ── Utilitaires purs ────────────────────────────────────────────────────────

#[test]
fn jwt_exp_reads_the_claim_and_tolerates_garbage() {
    assert_eq!(jwt_exp(&jwt(1_900_000_000)), Some(1_900_000_000));
    assert_eq!(jwt_exp("not-a-jwt"), None);
    assert_eq!(jwt_exp("a.@@@.c"), None);
}

#[test]
fn base_url_accepts_host_only_and_https_but_never_http() {
    assert_eq!(normalize_base_url("api.opensubtitles.com").as_deref(), Some("https://api.opensubtitles.com/api/v1"));
    assert_eq!(
        normalize_base_url("https://vip-api.opensubtitles.com/api/v1/").as_deref(),
        Some("https://vip-api.opensubtitles.com/api/v1")
    );
    assert_eq!(normalize_base_url("http://api.opensubtitles.com"), None);
    assert_eq!(normalize_base_url("evil.com@x"), None);
    assert_eq!(normalize_base_url("  "), None);
}

// ── Login ───────────────────────────────────────────────────────────────────

#[tokio::test]
async fn login_succeeds_sends_the_required_headers_and_returns_the_quota() {
    let fake = serve(|_| login_ok(far_future())).await;
    let user = client(&fake.base).login().await.unwrap();
    assert_eq!(user.remaining_downloads, Some(42));
    assert_eq!(user.allowed_downloads, Some(100));
    assert_eq!(user.level.as_deref(), Some("Sub leecher"));
    let head = fake.heads.lock().unwrap()[0].clone();
    assert!(head.starts_with("post /login"), "{head}");
    assert!(head.contains(&format!("api-key: {}", KEY.to_lowercase())), "{head}");
    assert!(head.contains("user-agent: rencodex v0.0.0-test"), "{head}");
    assert!(head.contains("content-type: application/json"), "{head}");
    let body: serde_json::Value = serde_json::from_str(&fake.bodies.lock().unwrap()[0]).unwrap();
    assert_eq!(body["username"], USER);
    assert_eq!(body["password"], PASS);
}

#[tokio::test]
async fn login_401_is_invalid_credentials_and_is_not_retried() {
    let fake = serve(|_| resp(401, serde_json::json!({ "message": "bad" }))).await;
    assert_eq!(client(&fake.base).login().await, Err(OsError::InvalidCredentials));
    assert_eq!(fake.count("POST", "/login"), 1);
}

#[tokio::test]
async fn login_403_is_forbidden() {
    let fake = serve(|_| resp(403, serde_json::json!({}))).await;
    assert_eq!(client(&fake.base).login().await, Err(OsError::Forbidden));
}

#[tokio::test]
async fn login_429_exposes_retry_after() {
    let fake = serve(|_| {
        let mut r = resp(429, serde_json::json!({}));
        r.headers.push(("Retry-After", "3".into()));
        r
    })
    .await;
    assert_eq!(client(&fake.base).login().await, Err(OsError::RateLimited { retry_after: Some(3) }));
}

#[tokio::test]
async fn login_timeout_is_a_typed_error() {
    let fake = serve(|_| {
        let mut r = login_ok(far_future());
        r.delay_ms = 1500;
        r
    })
    .await;
    assert_eq!(client(&fake.base).login().await, Err(OsError::Timeout));
}

#[tokio::test]
async fn login_unreachable_server_is_a_network_error() {
    // Port libre puis fermé : connexion refusée.
    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    drop(l);
    assert!(matches!(client(&base).login().await, Err(OsError::Network(_))));
}

#[tokio::test]
async fn login_without_a_token_is_malformed() {
    let fake = serve(|_| resp(200, serde_json::json!({ "status": 200 }))).await;
    assert!(matches!(client(&fake.base).login().await, Err(OsError::Malformed(_))));
}

#[tokio::test]
async fn login_without_credentials_never_hits_the_network() {
    let fake = serve(|_| login_ok(far_future())).await;
    let c = OpenSubtitlesClient::new(KEY, "", "", fast_cfg(&fake.base)).unwrap();
    assert_eq!(c.login().await, Err(OsError::InvalidCredentials));
    assert_eq!(fake.count("POST", "/login"), 0);
}

// ── Session ─────────────────────────────────────────────────────────────────

#[tokio::test]
async fn user_info_logs_in_once_and_reuses_the_token() {
    let fake = serve(|r| if r.path == "/login" { login_ok(far_future()) } else { user_ok() }).await;
    let c = client(&fake.base);
    assert_eq!(c.user_info().await.unwrap().remaining_downloads, Some(40));
    c.user_info().await.unwrap();
    assert_eq!(fake.count("POST", "/login"), 1);
    assert_eq!(fake.count("GET", "/infos/user"), 2);
    let head = fake.heads.lock().unwrap()[1].clone();
    assert!(head.contains("authorization: bearer "), "{head}");
    assert!(head.contains("api-key:"), "{head}");
}

#[tokio::test]
async fn an_expired_token_triggers_a_silent_relogin() {
    let fake = serve(|r| if r.path == "/login" { login_ok(1_000) } else { user_ok() }).await;
    let c = client(&fake.base);
    c.user_info().await.unwrap();
    c.user_info().await.unwrap();
    assert_eq!(fake.count("POST", "/login"), 2);
}

#[tokio::test]
async fn a_401_on_an_authed_call_relogs_once_then_succeeds() {
    let fake = serve(|r| match (r.path.as_str(), r.idx) {
        ("/login", _) => login_ok(far_future()),
        (_, 1) => resp(401, serde_json::json!({})),
        _ => user_ok(),
    })
    .await;
    assert_eq!(client(&fake.base).user_info().await.unwrap().level.as_deref(), Some("Sub leecher"));
    assert_eq!(fake.count("POST", "/login"), 2);
    assert_eq!(fake.count("GET", "/infos/user"), 2);
}

#[tokio::test]
async fn a_persistent_401_gives_up_after_one_relogin() {
    let fake = serve(|r| if r.path == "/login" { login_ok(far_future()) } else { resp(401, serde_json::json!({})) }).await;
    assert_eq!(client(&fake.base).user_info().await, Err(OsError::Unauthorized));
    assert_eq!(fake.count("POST", "/login"), 2);
    assert_eq!(fake.count("GET", "/infos/user"), 2);
}

#[tokio::test]
async fn a_429_with_a_short_retry_after_is_waited_once() {
    let fake = serve(|r| match (r.path.as_str(), r.idx) {
        ("/login", _) => login_ok(far_future()),
        (_, 1) => {
            let mut x = resp(429, serde_json::json!({}));
            x.headers.push(("Retry-After", "0".into()));
            x
        }
        _ => user_ok(),
    })
    .await;
    assert!(client(&fake.base).user_info().await.is_ok());
    assert_eq!(fake.count("GET", "/infos/user"), 2);
}

#[tokio::test]
async fn a_429_with_a_long_retry_after_is_reported_not_waited() {
    let fake = serve(|r| {
        if r.path == "/login" {
            login_ok(far_future())
        } else {
            let mut x = resp(429, serde_json::json!({}));
            x.headers.push(("Retry-After", "600".into()));
            x
        }
    })
    .await;
    assert_eq!(client(&fake.base).user_info().await, Err(OsError::RateLimited { retry_after: Some(600) }));
    assert_eq!(fake.count("GET", "/infos/user"), 1);
}

#[tokio::test]
async fn user_info_404_and_unparseable_bodies_are_typed() {
    let nf = serve(|r| if r.path == "/login" { login_ok(far_future()) } else { resp(404, serde_json::json!({})) }).await;
    assert_eq!(client(&nf.base).user_info().await, Err(OsError::NotFound));
    let bad = serve(|r| {
        if r.path == "/login" {
            login_ok(far_future())
        } else {
            Resp { status: 200, headers: vec![], body: "<html>".into(), delay_ms: 0 }
        }
    })
    .await;
    assert!(matches!(client(&bad.base).user_info().await, Err(OsError::Malformed(_))));
}

#[tokio::test]
async fn login_spacing_is_enforced_between_two_logins() {
    let fake = serve(|r| if r.path == "/login" { login_ok(1_000) } else { user_ok() }).await;
    let mut cfg = fast_cfg(&fake.base);
    cfg.login_min_interval = Duration::from_millis(300);
    cfg.timeout = Duration::from_secs(2);
    let c = OpenSubtitlesClient::new(KEY, USER, PASS, cfg).unwrap();
    let t = std::time::Instant::now();
    c.user_info().await.unwrap();
    c.user_info().await.unwrap(); // jeton déjà expiré → second login
    assert!(t.elapsed() >= Duration::from_millis(300));
}

// ── Fuites ──────────────────────────────────────────────────────────────────

#[tokio::test]
async fn debug_and_errors_never_leak_secrets() {
    let fake = serve(|_| login_ok(far_future())).await;
    let c = client(&fake.base);
    c.login().await.unwrap();
    let dbg = format!("{c:?}");
    for secret in [KEY, PASS, USER] {
        assert!(!dbg.contains(secret), "{dbg}");
    }
    let token = jwt(far_future());
    assert!(!dbg.contains(&token));
    let err = format!("{} {:?}", OsError::Network("x".into()), OsError::Forbidden);
    assert!(!err.contains(KEY));
}

// ── Commande de test de connexion ───────────────────────────────────────────

fn inputs(key: &str, user: &str, pass: &str) -> TestInputs {
    resolve_inputs(Some(key.into()), Some(user.into()), Some(pass.into()), &OpenSubtitlesConfig::default())
}

#[tokio::test]
async fn connection_test_succeeds_with_arguments() {
    let fake = serve(|r| if r.path == "/login" { login_ok(far_future()) } else { user_ok() }).await;
    let r = run_connection_test(fast_cfg(&fake.base), &inputs(KEY, USER, PASS)).await;
    assert!(r.ok, "{r:?}");
    let u = r.user.unwrap();
    assert_eq!(u.quota_remaining, Some(40));
    assert_eq!(u.level.as_deref(), Some("Sub leecher"));
}

#[tokio::test]
async fn connection_test_falls_back_to_the_login_quota_when_infos_fails() {
    let fake = serve(|r| if r.path == "/login" { login_ok(far_future()) } else { resp(500, serde_json::json!({})) }).await;
    let r = run_connection_test(fast_cfg(&fake.base), &inputs(KEY, USER, PASS)).await;
    assert!(r.ok);
    assert_eq!(r.user.unwrap().quota_remaining, Some(42));
}

#[tokio::test]
async fn connection_test_uses_the_stored_config_when_no_argument_is_given() {
    let stored = OpenSubtitlesConfig {
        api_key: Some(KEY.into()),
        username: Some(USER.into()),
        password: Some(PASS.into()),
        ..OpenSubtitlesConfig::default()
    };
    let resolved = resolve_inputs(None, None, None, &stored);
    let fake = serve(|r| if r.path == "/login" { login_ok(far_future()) } else { user_ok() }).await;
    let r = run_connection_test(fast_cfg(&fake.base), &resolved).await;
    assert!(r.ok, "{r:?}");
    let head = fake.heads.lock().unwrap()[0].clone();
    assert!(head.contains(&format!("api-key: {}", KEY.to_lowercase())));
}

#[test]
fn arguments_override_stored_values_field_by_field() {
    let stored = OpenSubtitlesConfig {
        api_key: Some("stored-key".into()),
        username: Some("stored-user".into()),
        password: Some("stored-pass".into()),
        ..OpenSubtitlesConfig::default()
    };
    let r = resolve_inputs(Some("  new-key ".into()), Some(String::new()), None, &stored);
    assert_eq!((r.api_key.as_str(), r.username.as_str(), r.password.as_str()), ("new-key", "stored-user", "stored-pass"));
}

#[tokio::test]
async fn connection_test_reports_readable_failures_without_secrets() {
    let bad_key = serve(|_| resp(403, serde_json::json!({}))).await;
    let r = run_connection_test(fast_cfg(&bad_key.base), &inputs(KEY, USER, PASS)).await;
    assert!(!r.ok && r.message.contains("Clé invalide"), "{r:?}");

    let bad_creds = serve(|_| resp(401, serde_json::json!({}))).await;
    let r2 = run_connection_test(fast_cfg(&bad_creds.base), &inputs(KEY, USER, PASS)).await;
    assert!(!r2.ok && r2.message.contains("Identifiants invalides"), "{r2:?}");

    let garbage = serve(|_| Resp { status: 200, headers: vec![], body: "nope".into(), delay_ms: 0 }).await;
    let r3 = run_connection_test(fast_cfg(&garbage.base), &inputs(KEY, USER, PASS)).await;
    assert!(!r3.ok && r3.message.contains("illisible"), "{r3:?}");

    let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let dead = format!("http://{}", l.local_addr().unwrap());
    drop(l);
    let r4 = run_connection_test(fast_cfg(&dead), &inputs(KEY, USER, PASS)).await;
    assert!(!r4.ok && r4.message.contains("Injoignable"), "{r4:?}");

    for m in [&r, &r2, &r3, &r4] {
        for secret in [KEY, USER, PASS] {
            assert!(!m.message.contains(secret), "{}", m.message);
        }
    }
}

#[tokio::test]
async fn connection_test_requires_a_key_and_credentials_before_any_request() {
    let fake = serve(|_| login_ok(far_future())).await;
    let no_key = run_connection_test(fast_cfg(&fake.base), &inputs("", USER, PASS)).await;
    assert!(!no_key.ok && no_key.message.contains("clé API"));
    let no_creds = run_connection_test(fast_cfg(&fake.base), &inputs(KEY, "", "")).await;
    assert!(!no_creds.ok && no_creds.message.contains("Identifiant"));
    assert_eq!(fake.count("POST", "/login"), 0);
}
