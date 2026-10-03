use rencodex::models::CleanedName;
use rencodex::naming::clean_filename;
use serde_json::Value;

fn c(raw: &str) -> CleanedName {
    clean_filename(raw.to_string(), vec![], vec![])
}

// ── Régressions ciblées (bug des faux EPxx / codecs multi-mots) ──────────

#[test]
fn films_sans_episode_ni_residu() {
    let cases = [
        ("Django Unchained (2012) MULTi VFF 1080p 10bit HDLight BluRay x265 HE-AAC 5.1 - QTZ.mkv",
         "Django Unchained", "2012"),
        ("100 METERS (2025) MULTi 1080p WEB AV1 E-AC-3 -Tsundere-Raws (NF).mkv",
         "100 METERS", "2025"),
        ("A Silent Voice MULTI 1080p WEB ACC HEVC.mkv",
         "A Silent Voice", ""),
        ("Chainsaw Man The Movie Reze Arc (2025) MULTi 1080p WEB H.265 E-AC-3 -Tsundere-Raws (AMZN).mkv",
         "Chainsaw Man The Movie Reze Arc", "2025"),
        ("Over the Sky (2020) VOSTFR 1080p 10bits BluRay x265 AC3 5.1 -Punisher694.mkv",
         "Over the Sky", "2020"),
    ];
    for (raw, title, year) in cases {
        let r = c(raw);
        assert_eq!(r.season_episode, "", "épisode inventé pour {raw}");
        assert_eq!(r.title.to_lowercase(), title.to_lowercase(), "{raw}");
        assert_eq!(r.year, year, "{raw}");
        for bad in ["AAC", "ACC", "E-AC", "HE-", "HDLIGHT", "QTZ", " 5"] {
            assert!(!r.title.to_uppercase().contains(bad), "{bad} dans le titre de {raw}");
        }
    }
}

#[test]
fn providers_et_resolution() {
    assert_eq!(c("100 METERS (2025) MULTi 1080p WEB AV1 E-AC-3 -Tsundere-Raws (NF).mkv").provider, "NF");
    assert_eq!(c("Chainsaw Man The Movie Reze Arc (2025) MULTi 1080p WEB H.265 E-AC-3 -Tsundere-Raws (AMZN).mkv").provider, "AMZN");
    assert_eq!(c("Movie.HD.Light.1080p.BluRay.x265.mkv").resolution, "1080P");
}

#[test]
fn codecs_multi_tokens_table() {
    for tok in ["HE-AAC 5.1", "E-AC-3", "AC3 5.1", "DDP5.1", "DTS-HD MA 7.1", "ACC", "TrueHD Atmos 7.1"] {
        let r = c(&format!("Some Movie (2019) 1080p BluRay x265 {tok}.mkv"));
        assert_eq!(r.season_episode, "", "{tok}");
        assert_eq!(r.title, "Some Movie", "{tok}");
    }
}

#[test]
fn episode_legitime_conserve() {
    assert_eq!(c("[SubsPlease] Show Name - 12 (1080p) [ABC123].mkv").season_episode, "E12");
    assert_eq!(c("Show.S01E03.1080p.WEB.x265.AAC.5.1-GRP.mkv").season_episode, "S01E03");
    assert_eq!(c("One Piece EP1180 1080p.mkv").season_episode, "E1180");
}

#[test]
fn film_avec_annee_jamais_en_serie() {
    assert_eq!(c("Heroine (2024) 1080p WEB AC3 5.1.mkv").season_episode, "");
}

// ── Corpus partagé avec le test TS (shared/filename_cases.json) ──────────

const CASES_JSON: &str = include_str!("../../shared/filename_cases.json");

fn s<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or("")
}

/// "E01", "EP12", "E1180"… : un token qui ressemble à un numéro d'épisode.
fn looks_like_episode(tok: &str) -> bool {
    let up = tok.to_uppercase();
    let rest = up.strip_prefix("EP").or_else(|| up.strip_prefix('E'));
    matches!(rest, Some(d) if d.len() >= 2 && d.chars().all(|ch| ch.is_ascii_digit()))
}

/// Retourne la liste des écarts (vide = cas OK), pour tous les voir d'un coup.
fn check_case(case: &Value, forbidden: &[String]) -> Vec<String> {
    let raw = s(case, "raw");
    let exp = &case["expected"];
    let kind = s(case, "kind");
    let r = clean_filename(raw.to_string(), vec![], vec![]);
    let tag = format!("[{}]", s(case, "name"));
    let mut problems: Vec<String> = Vec::new();

    let fields: [(&str, &str); 5] = [
        ("season_episode", r.season_episode.as_str()),
        ("year", r.year.as_str()),
        ("resolution", r.resolution.as_str()),
        ("provider", r.provider.as_str()),
        ("source", r.source.as_str()),
    ];
    for (key, got) in fields {
        let want = s(exp, key);
        if got != want {
            problems.push(format!("{tag} {key}: attendu {want:?}, obtenu {got:?}  (raw: {raw})"));
        }
    }
    if r.title.to_lowercase() != s(exp, "title").to_lowercase() {
        problems.push(format!("{tag} title: attendu {:?}, obtenu {:?}  (raw: {raw})", s(exp, "title"), r.title));
    }
    for tok in r.title.split_whitespace() {
        if forbidden.iter().any(|f| f.eq_ignore_ascii_case(tok)) {
            problems.push(format!("{tag} token technique « {tok} » resté dans le titre {:?}", r.title));
        }
    }
    if kind == "movie" {
        if !r.season_episode.is_empty() {
            problems.push(format!("{tag} épisode inventé sur un film: {:?}", r.season_episode));
        }
        for tok in r.suggested.split_whitespace() {
            if looks_like_episode(tok) {
                problems.push(format!("{tag} le nom suggéré d'un film contient {tok:?}: {:?}", r.suggested));
            }
        }
    }
    problems
}

fn load_forbidden(doc: &Value) -> Vec<String> {
    doc["forbidden_title_tokens"]
        .as_array()
        .expect("forbidden_title_tokens manquant")
        .iter()
        .map(|v| v.as_str().unwrap().to_string())
        .collect()
}

#[test]
fn shared_corpus_matches_expected() {
    let doc: Value = serde_json::from_str(CASES_JSON).unwrap();
    let forbidden = load_forbidden(&doc);
    let cases = doc["cases"].as_array().expect("cases manquant");
    assert!(cases.len() >= 15, "corpus anormalement petit");

    let problems: Vec<String> = cases.iter().flat_map(|cs| check_case(cs, &forbidden)).collect();
    assert!(problems.is_empty(), "\n{} écart(s) :\n{}", problems.len(), problems.join("\n"));
}

/// Bugs probables identifiés par lecture du code (année prise dans le titre).
/// Lancer avec : cargo test --test tests_naming_codecs -- --ignored
#[test]
#[ignore = "bugs connus : un nombre type année dans le titre (2049, 1984) est pris pour l'année"]
fn shared_corpus_pending() {
    let doc: Value = serde_json::from_str(CASES_JSON).unwrap();
    let forbidden = load_forbidden(&doc);
    let pending = doc["pending"].as_array().expect("pending manquant");

    let problems: Vec<String> = pending.iter().flat_map(|cs| check_case(cs, &forbidden)).collect();
    assert!(problems.is_empty(), "\n{} écart(s) :\n{}", problems.len(), problems.join("\n"));
}
