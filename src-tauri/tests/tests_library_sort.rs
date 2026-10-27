//! Tests — tri automatique du fichier encodé en bibliothèque (`services::library_sort`).
//!
//! Deux niveaux, comme `tests_source_action` :
//!   - la DÉCISION (`parse_season`, `render_template`, `destination_dir`, `plan`) est pure ;
//!   - l'EXÉCUTION (`run`) travaille dans un dossier temporaire.
//!
//! Invariants protégés : par défaut rien ne bouge ; le dossier produit reste TOUJOURS sous la
//! racine ; un fichier n'est jamais écrasé ; une vérification en échec bloque le tri.

use std::fs;
use std::path::{Path, PathBuf};

use rencodex::models::VerifyStatus;
use rencodex::services::library_sort::{
    apply, defers, destination_dir, destination_dir_resolved, hold_if_interrupted, pending_result, parse_season, pick_variant, plan,
    render_template, run, sanitize_segment, title_key, LibraryRule, LibrarySortConfig, LibrarySortJob, Plan,
};

fn root() -> &'static str {
    if cfg!(windows) { r"D:\Biblio" } else { "/biblio" }
}

fn job(profile: &str, title: &str, year: &str, se: &str) -> LibrarySortJob {
    LibrarySortJob {
        config: LibrarySortConfig { enabled: true, root: root().into(), ..Default::default() },
        profile: profile.into(),
        title: title.into(),
        year: year.into(),
        season_episode: se.into(),
        ..Default::default()
    }
}

fn dest(j: &LibrarySortJob) -> PathBuf {
    destination_dir(j).expect("décision").expect("tri prévu")
}

fn rel(j: &LibrarySortJob) -> PathBuf {
    dest(j).strip_prefix(root()).expect("sous la racine").to_path_buf()
}

// ── Défauts ────────────────────────────────────────────────────────────────

#[test]
fn default_job_never_sorts() {
    let j = LibrarySortJob::default();
    assert_eq!(destination_dir(&j), Ok(None));
    assert_eq!(plan(&j, true, Some(VerifyStatus::Ok), true), Plan::Nothing);
}

#[test]
fn default_config_has_the_five_rules_enabled() {
    let c = LibrarySortConfig::default();
    assert!(!c.enabled, "désactivé par défaut");
    for p in ["movie", "series", "anime", "animation_movie", "animation_series"] {
        let r = c.rule(p).unwrap();
        assert!(r.enabled && !r.template.is_empty(), "{p}");
    }
    assert!(c.rule("inconnu").is_none());
    assert_eq!((c.no_season.as_str(), c.if_exists.as_str()), ("omit", "number"));
    assert!(c.only_if_verified);
    assert_eq!(c.title_source, "file");
}

#[test]
fn legacy_json_without_library_fields_deserializes_disabled() {
    let j: LibrarySortJob = serde_json::from_str("{}").unwrap();
    assert_eq!(j, LibrarySortJob::default());
    // Un config partiel garde les défauts des champs absents.
    let c: LibrarySortConfig = serde_json::from_str(r#"{"enabled":true,"root":"D:\\B"}"#).unwrap();
    assert!(c.enabled && c.series.enabled && c.if_exists == "number");
}

// ── Saison ─────────────────────────────────────────────────────────────────

#[test]
fn parse_season_reads_season_markers_only() {
    assert_eq!(parse_season("S02E05"), Some(2));
    assert_eq!(parse_season("S01E01-E02"), Some(1));
    assert_eq!(parse_season("s3e1"), Some(3));
    assert_eq!(parse_season("S12E100"), Some(12));
    assert_eq!(parse_season("S2 E5"), Some(2));
    // épisode absolu, spéciaux, vide : pas de saison
    assert_eq!(parse_season("E1180"), None);
    assert_eq!(parse_season("EP1180"), None);
    assert_eq!(parse_season("SP01"), None);
    assert_eq!(parse_season("Special"), None);
    assert_eq!(parse_season(""), None);
    assert_eq!(parse_season("S"), None);
    assert_eq!(parse_season("S100E01"), None);
}

// ── Modèle ─────────────────────────────────────────────────────────────────

#[test]
fn series_goes_to_title_and_zero_padded_season() {
    let j = job("series", "Dark", "2017", "S02E05");
    assert_eq!(rel(&j), Path::new("Séries").join("Dark").join("Saison 02"));
}

#[test]
fn movie_goes_to_title_with_year() {
    let j = job("movie", "Dune", "2021", "");
    assert_eq!(rel(&j), Path::new("Films").join("Dune (2021)"));
}

#[test]
fn every_profile_uses_its_own_rule() {
    let want = [
        ("anime", "Animés"),
        ("animation_movie", "Films d'animation"),
        ("animation_series", "Séries d'animation"),
    ];
    for (p, top) in want {
        let j = job(p, "X", "2020", "S01E01");
        assert_eq!(rel(&j).components().next().unwrap().as_os_str(), top, "{p}");
    }
}

#[test]
fn empty_year_drops_the_empty_parentheses() {
    let j = job("movie", "Dune", "", "");
    assert_eq!(rel(&j), Path::new("Films").join("Dune"));
}

#[test]
fn custom_template_tokens_and_both_separators() {
    let mut j = job("series", "Dark", "2017", "S02E05");
    j.config.series.template = r"{kind}\{title} [{year}]/S{season_n}".into();
    assert_eq!(rel(&j), Path::new("Série").join("Dark [2017]").join("S2"));
}

#[test]
fn no_season_omit_drops_only_the_season_folder() {
    let j = job("anime", "One Piece", "", "E1180");
    assert_eq!(rel(&j), Path::new("Animés").join("One Piece"));
}

#[test]
fn no_season_season1_forces_season_one() {
    let mut j = job("anime", "One Piece", "", "E1180");
    j.config.no_season = "season1".into();
    assert_eq!(rel(&j), Path::new("Animés").join("One Piece").join("Saison 01"));
}

#[test]
fn no_season_skip_refuses_to_sort() {
    let mut j = job("anime", "One Piece", "", "E1180");
    j.config.no_season = "skip".into();
    assert!(destination_dir(&j).is_err());
    assert!(matches!(plan(&j, false, None, true), Plan::Kept(_)));
}

#[test]
fn a_real_season_wins_over_the_no_season_policy() {
    let mut j = job("series", "Dark", "", "S03E01");
    j.config.no_season = "skip".into();
    assert_eq!(rel(&j), Path::new("Séries").join("Dark").join("Saison 03"));
}

#[test]
fn render_template_is_pure_and_reports_skip() {
    let r = render_template("{title}/Saison {season}", "series", "A", "", None, "skip");
    assert!(r.is_err());
    let r = render_template("{title}/Saison {season}", "series", "A", "", Some(4), "skip").unwrap();
    assert_eq!(r, Path::new("A").join("Saison 04"));
}

// ── Sécurité du chemin ─────────────────────────────────────────────────────

#[test]
fn sanitize_segment_handles_windows_rules() {
    assert_eq!(sanitize_segment("Re:Zero"), "Re -Zero");
    assert_eq!(sanitize_segment("Qui?*\"<>"), "Qui");
    assert_eq!(sanitize_segment("A/B\\C|D"), "A-B-C-D");
    assert_eq!(sanitize_segment("  Titre.  "), "Titre");
    assert_eq!(sanitize_segment("a   b"), "a b");
    assert_eq!(sanitize_segment("CON"), "CON_");
    assert_eq!(sanitize_segment("nul.txt"), "nul.txt_");
    assert_eq!(sanitize_segment("."), "");
    assert_eq!(sanitize_segment(".."), "");
    assert_eq!(sanitize_segment(""), "");
    assert!(sanitize_segment(&"x".repeat(500)).chars().count() <= 100);
}

#[test]
fn title_cannot_escape_the_root() {
    for evil in ["..", "../..", r"..\..\Windows", "a/../../b", "/etc", r"C:\Windows"] {
        let j = job("series", evil, "", "S01E01");
        let d = dest(&j);
        assert!(d.starts_with(root()), "« {evil} » → {}", d.display());
        assert!(
            !d.components().any(|c| matches!(c, std::path::Component::ParentDir)),
            "« {evil} » → {}", d.display()
        );
    }
}

#[test]
fn template_with_parent_dir_cannot_escape_the_root() {
    let mut j = job("movie", "Dune", "2021", "");
    j.config.movie.template = "../../Autre/{title}".into();
    let d = dest(&j);
    assert!(d.starts_with(root()));
    assert_eq!(rel(&j), Path::new("Autre").join("Dune"));
}

// ── Racines, activation, surcharges ────────────────────────────────────────

#[test]
fn disabled_global_or_rule_means_nothing() {
    let mut j = job("series", "Dark", "", "S01E01");
    j.config.enabled = false;
    assert_eq!(destination_dir(&j), Ok(None));

    let mut j = job("series", "Dark", "", "S01E01");
    j.config.series.enabled = false;
    assert_eq!(destination_dir(&j), Ok(None));
    // Les autres types restent triés.
    let m = job("movie", "Dune", "2021", "");
    assert!(destination_dir(&m).unwrap().is_some());
}

#[test]
fn rule_root_overrides_global_root() {
    let other = if cfg!(windows) { r"E:\Animes" } else { "/animes" };
    let mut j = job("anime", "Frieren", "", "S01E01");
    j.config.anime = LibraryRule { root: other.into(), ..j.config.anime.clone() };
    assert_eq!(dest(&j), Path::new(other).join("Animés").join("Frieren").join("Saison 01"));
}

#[test]
fn quoted_root_is_cleaned() {
    let mut j = job("movie", "Dune", "2021", "");
    j.config.root = format!("  \"{}\"  ", root());
    assert!(dest(&j).starts_with(root()));
}

#[test]
fn misconfiguration_is_reported_not_silently_ignored() {
    let mut j = job("movie", "Dune", "2021", "");
    j.config.root = String::new();
    assert!(destination_dir(&j).is_err(), "pas de racine");

    let mut j = job("movie", "Dune", "2021", "");
    j.config.root = "Biblio".into();
    assert!(destination_dir(&j).is_err(), "racine relative");

    let j = job("movie", "  ", "2021", "");
    assert!(destination_dir(&j).is_err(), "pas de titre");

    let mut j = job("movie", "Dune", "2021", "");
    j.config.movie.template = "  ".into();
    assert!(destination_dir(&j).is_err(), "modèle vide");

    let j = job("inconnu", "Dune", "2021", "");
    assert!(destination_dir(&j).is_err(), "type inconnu");
}

#[test]
fn file_mode_off_never_sorts_even_when_enabled() {
    let mut j = job("series", "Dark", "", "S01E01");
    j.file_mode = "off".into();
    assert_eq!(destination_dir(&j), Ok(None));
}

#[test]
fn file_mode_custom_uses_the_dir_as_is_even_when_global_is_off() {
    let custom = if cfg!(windows) { r"D:\Perso\Divers" } else { "/perso/divers" };
    let mut j = job("series", "Dark", "", "S01E01");
    j.config.enabled = false;
    j.file_mode = "custom".into();
    j.custom_dir = format!("\"{custom}\"");
    assert_eq!(dest(&j), Path::new(custom));

    j.custom_dir = String::new();
    assert!(destination_dir(&j).is_err());
    j.custom_dir = "relatif".into();
    assert!(destination_dir(&j).is_err());
}

// ── Plan : vérification ────────────────────────────────────────────────────

#[test]
fn plan_without_verification_sorts() {
    let j = job("movie", "Dune", "2021", "");
    assert!(matches!(plan(&j, false, None, true), Plan::Run(_)));
}

#[test]
fn plan_with_verification_requires_ok_or_tolerated_warning() {
    let j = job("movie", "Dune", "2021", "");
    assert!(matches!(plan(&j, true, Some(VerifyStatus::Ok), true), Plan::Run(_)));
    assert!(matches!(plan(&j, true, Some(VerifyStatus::Failed), true), Plan::Kept(_)));
    assert!(matches!(plan(&j, true, None, true), Plan::Kept(_)));
    // only_if_verified (défaut) : l'avertissement retient le fichier…
    assert!(matches!(plan(&j, true, Some(VerifyStatus::Warning), true), Plan::Kept(_)));
    // …sauf si l'utilisateur l'a décoché.
    let mut lax = j.clone();
    lax.config.only_if_verified = false;
    assert!(matches!(plan(&lax, true, Some(VerifyStatus::Warning), true), Plan::Run(_)));
    // Un échec bloque toujours.
    assert!(matches!(plan(&lax, true, Some(VerifyStatus::Failed), true), Plan::Kept(_)));
}

#[test]
fn plan_keeps_when_output_is_missing_and_nothing_when_disabled() {
    let j = job("movie", "Dune", "2021", "");
    assert!(matches!(plan(&j, false, None, false), Plan::Kept(_)));
    let mut off = j.clone();
    off.config.enabled = false;
    assert_eq!(plan(&off, true, Some(VerifyStatus::Failed), false), Plan::Nothing);
}

#[test]
fn hold_if_interrupted_only_neutralises_run() {
    let run_plan = Plan::Run(PathBuf::from("x"));
    assert!(matches!(hold_if_interrupted(run_plan.clone(), true), Plan::Kept(_)));
    assert_eq!(hold_if_interrupted(run_plan.clone(), false), run_plan);
    assert_eq!(hold_if_interrupted(Plan::Nothing, true), Plan::Nothing);
}

// ── Exécution (disque temporaire) ──────────────────────────────────────────

fn write(path: &Path, content: &[u8]) {
    if let Some(d) = path.parent() {
        fs::create_dir_all(d).unwrap();
    }
    fs::write(path, content).unwrap();
}

#[test]
fn run_moves_the_file_and_creates_the_folders() {
    let tmp = tempfile::tempdir().unwrap();
    let out = tmp.path().join("out").join("Dark S02E05.mkv");
    write(&out, b"video");
    let dest = tmp.path().join("Biblio").join("Séries").join("Dark").join("Saison 02");

    let r = run(&out, &dest, "number", "Dark S02E05.mkv");
    assert_eq!(r.outcome, "moved", "{}", r.message);
    let target = PathBuf::from(r.target.unwrap());
    assert_eq!(target, dest.join("Dark S02E05.mkv"));
    assert_eq!(fs::read(&target).unwrap(), b"video");
    assert!(!out.exists(), "le fichier a bien été déplacé");
}

#[test]
fn run_never_overwrites_and_numbers_by_default() {
    let tmp = tempfile::tempdir().unwrap();
    let out = tmp.path().join("out").join("Film.mkv");
    write(&out, b"new");
    let dest = tmp.path().join("Biblio");
    write(&dest.join("Film.mkv"), b"old");

    let r = run(&out, &dest, "number", "Film.mkv");
    assert_eq!(r.outcome, "moved", "{}", r.message);
    assert_eq!(fs::read(dest.join("Film.mkv")).unwrap(), b"old", "l'existant est intact");
    let target = PathBuf::from(r.target.unwrap());
    assert_ne!(target, dest.join("Film.mkv"));
    assert_eq!(fs::read(target).unwrap(), b"new");
}

#[test]
fn run_skip_policy_leaves_the_file_in_place() {
    let tmp = tempfile::tempdir().unwrap();
    let out = tmp.path().join("out").join("Film.mkv");
    write(&out, b"new");
    let dest = tmp.path().join("Biblio");
    write(&dest.join("Film.mkv"), b"old");

    let r = run(&out, &dest, "skip", "Film.mkv");
    assert_eq!(r.outcome, "kept");
    assert!(r.target.is_none());
    assert_eq!(fs::read(&out).unwrap(), b"new");
    assert_eq!(fs::read(dest.join("Film.mkv")).unwrap(), b"old");
}

#[test]
fn run_is_a_noop_when_already_in_the_right_folder() {
    let tmp = tempfile::tempdir().unwrap();
    let dest = tmp.path().join("Biblio").join("Films");
    let out = dest.join("Film.mkv");
    write(&out, b"video");

    let r = run(&out, &dest, "number", "Film.mkv");
    assert_eq!(r.outcome, "kept");
    assert_eq!(fs::read(&out).unwrap(), b"video", "pas de renumérotation d'un fichier déjà rangé");
    assert_eq!(fs::read_dir(&dest).unwrap().count(), 1);
}

#[test]
fn run_fails_cleanly_when_the_output_is_missing() {
    let tmp = tempfile::tempdir().unwrap();
    let r = run(&tmp.path().join("absent.mkv"), &tmp.path().join("B"), "number", "absent.mkv");
    assert_eq!(r.outcome, "failed");
    assert!(!tmp.path().join("B").exists(), "aucun dossier créé pour rien");
}

#[test]
fn run_fails_cleanly_when_the_destination_is_a_file() {
    let tmp = tempfile::tempdir().unwrap();
    let out = tmp.path().join("Film.mkv");
    write(&out, b"video");
    let blocker = tmp.path().join("Biblio");
    write(&blocker, b"je suis un fichier, pas un dossier");

    let r = run(&out, &blocker.join("Films"), "number", "Film.mkv");
    assert_eq!(r.outcome, "failed");
    assert_eq!(fs::read(&out).unwrap(), b"video", "la sortie reste en place");
}


// ── Fusion avec les dossiers existants ─────────────────────────────────────

#[test]
fn title_key_ignores_case_accents_punctuation_and_trailing_year() {
    let k = |s: &str| title_key(s, false);
    assert_eq!(k("Dark"), "dark");
    assert_eq!(k("dark"), k("Dark"));
    assert_eq!(k("Dark (2017)"), k("Dark"));
    assert_eq!(k("Dark [2017]"), k("Dark"));
    assert_eq!(k("Amélie"), k("amelie"));
    assert_eq!(k("Œuvre"), k("oeuvre"));
    assert_eq!(k("Spider-Man"), k("Spider Man"));
    assert_eq!(k("Grey's Anatomy"), k("Greys Anatomy"));
    assert_eq!(k("Re:Zero"), k("Re Zero"));
    assert_eq!(k("  Dark  "), "dark");
}

#[test]
fn title_key_keeps_what_distinguishes_titles() {
    // Une année NON entre parenthèses fait partie du titre.
    assert_ne!(title_key("Blade Runner 2049", false), title_key("Blade Runner", false));
    // Seule une année finale à 4 chiffres plausible est retirée.
    assert_ne!(title_key("Dark (1234)", false), title_key("Dark", false));
    assert_ne!(title_key("Dark (Version)", false), title_key("Dark", false));
    // Avec keep_year, l'année distingue deux films.
    assert_ne!(title_key("Dune (2021)", true), title_key("Dune (1984)", true));
    assert_eq!(title_key("DUNE (2021)", true), title_key("Dune (2021)", true));
    // Pas de lettre ni de chiffre : clé vide (jamais de fusion).
    assert_eq!(title_key("---", false), "");
}

#[test]
fn pick_variant_is_deterministic() {
    let c = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    // L'année du fichier départage.
    let both = c(&["Dark (2017)", "Dark (2020)"]);
    assert_eq!(pick_variant("Dark", "2020", &both).unwrap(), "Dark (2020)");
    // Sans année : ordre alphabétique stable, indépendant de l'ordre de lecture.
    let rev = c(&["Dark (2020)", "Dark (2017)"]);
    assert_eq!(pick_variant("Dark", "", &both), pick_variant("Dark", "", &rev));
    // Même nom à la casse près : préféré.
    let cased = c(&["Aaa dark", "DARK"]);
    assert_eq!(pick_variant("dark", "", &cased).unwrap(), "DARK");
    assert!(pick_variant("x", "", &[]).is_none());
}

fn library_job(root: &Path, title: &str) -> LibrarySortJob {
    let mut j = job("series", title, "", "S02E05");
    j.config.root = root.to_string_lossy().into_owned();
    j
}

fn mkdirs(root: &Path, rel: &str) {
    fs::create_dir_all(root.join(rel)).unwrap();
}

#[test]
fn resolved_reuses_an_existing_folder_with_another_spelling() {
    let tmp = tempfile::tempdir().unwrap();
    mkdirs(tmp.path(), "Séries/Dark");
    for title in ["dark", "DARK", "Dark (2017)"] {
        let d = destination_dir_resolved(&library_job(tmp.path(), title)).unwrap().unwrap();
        assert_eq!(d, tmp.path().join("Séries").join("Dark").join("Saison 02"), "{title}");
    }
}

#[test]
fn resolved_reuses_a_folder_that_carries_the_year() {
    let tmp = tempfile::tempdir().unwrap();
    mkdirs(tmp.path(), "Séries/Dark (2017)");
    let d = destination_dir_resolved(&library_job(tmp.path(), "Dark")).unwrap().unwrap();
    assert_eq!(d, tmp.path().join("Séries").join("Dark (2017)").join("Saison 02"));
}

#[test]
fn resolved_matches_across_accents() {
    let tmp = tempfile::tempdir().unwrap();
    mkdirs(tmp.path(), "Séries/Amélie");
    let d = destination_dir_resolved(&library_job(tmp.path(), "amelie")).unwrap().unwrap();
    assert_eq!(d, tmp.path().join("Séries").join("Amélie").join("Saison 02"));
}

#[test]
fn resolved_picks_the_folder_matching_the_file_year() {
    let tmp = tempfile::tempdir().unwrap();
    mkdirs(tmp.path(), "Séries/Dark (2017)");
    mkdirs(tmp.path(), "Séries/Dark (2020)");
    let mut j = library_job(tmp.path(), "Dark");
    j.year = "2020".into();
    let d = destination_dir_resolved(&j).unwrap().unwrap();
    assert_eq!(d, tmp.path().join("Séries").join("Dark (2020)").join("Saison 02"));
}

#[test]
fn resolved_exact_name_always_wins() {
    let tmp = tempfile::tempdir().unwrap();
    mkdirs(tmp.path(), "Séries/Dark");
    mkdirs(tmp.path(), "Séries/Dark (2017)");
    let d = destination_dir_resolved(&library_job(tmp.path(), "Dark")).unwrap().unwrap();
    assert_eq!(d, tmp.path().join("Séries").join("Dark").join("Saison 02"));
}

#[test]
fn resolved_without_match_or_folder_falls_back_to_the_wanted_name() {
    let tmp = tempfile::tempdir().unwrap();
    // Dossier parent absent : rien à lire, le nom voulu est conservé.
    let d = destination_dir_resolved(&library_job(tmp.path(), "Dark")).unwrap().unwrap();
    assert_eq!(d, tmp.path().join("Séries").join("Dark").join("Saison 02"));
    // Dossier parent présent mais autre série : pas de fusion.
    mkdirs(tmp.path(), "Séries/Darker");
    let d = destination_dir_resolved(&library_job(tmp.path(), "Dark")).unwrap().unwrap();
    assert_eq!(d, tmp.path().join("Séries").join("Dark").join("Saison 02"));
}

#[test]
fn resolved_ignores_files_named_like_the_title() {
    let tmp = tempfile::tempdir().unwrap();
    write(&tmp.path().join("Séries").join("dark"), b"je suis un fichier");
    let d = destination_dir_resolved(&library_job(tmp.path(), "Dark")).unwrap().unwrap();
    assert_eq!(d, tmp.path().join("Séries").join("Dark").join("Saison 02"));
}

#[test]
fn resolved_never_merges_movies_of_different_years() {
    let tmp = tempfile::tempdir().unwrap();
    mkdirs(tmp.path(), "Films/Dune (1984)");
    let mut j = job("movie", "Dune", "2021", "");
    j.config.root = tmp.path().to_string_lossy().into_owned();
    let d = destination_dir_resolved(&j).unwrap().unwrap();
    assert_eq!(d, tmp.path().join("Films").join("Dune (2021)"), "autre année : nouveau dossier");

    mkdirs(tmp.path(), "Films/DUNE (2021)");
    let d = destination_dir_resolved(&j).unwrap().unwrap();
    assert_eq!(d, tmp.path().join("Films").join("DUNE (2021)"), "même année : fusion");
}

#[test]
fn resolved_only_touches_title_folders() {
    let tmp = tempfile::tempdir().unwrap();
    // « Séries » existe sous une autre graphie, mais ce n'est pas un dossier de titre : pas de fusion.
    mkdirs(tmp.path(), "series/Dark");
    let d = destination_dir_resolved(&library_job(tmp.path(), "Dark")).unwrap().unwrap();
    assert_eq!(d, tmp.path().join("Séries").join("Dark").join("Saison 02"));
}

#[test]
fn resolved_is_off_when_disabled_and_for_custom_folders() {
    let tmp = tempfile::tempdir().unwrap();
    mkdirs(tmp.path(), "Séries/Dark");
    let mut j = library_job(tmp.path(), "dark");
    j.config.merge_variants = false;
    let d = destination_dir_resolved(&j).unwrap().unwrap();
    assert_eq!(d, tmp.path().join("Séries").join("dark").join("Saison 02"));

    let mut c = library_job(tmp.path(), "dark");
    c.file_mode = "custom".into();
    c.custom_dir = tmp.path().join("Divers").to_string_lossy().into_owned();
    assert_eq!(destination_dir_resolved(&c).unwrap().unwrap(), tmp.path().join("Divers"));
}

#[test]
fn resolved_agrees_with_the_pure_version_when_nothing_exists() {
    for (p, t, y, se) in [("series", "Dark", "2017", "S02E05"), ("movie", "Dune", "2021", ""), ("anime", "X", "", "E5")] {
        let tmp = tempfile::tempdir().unwrap();
        let mut j = job(p, t, y, se);
        j.config.root = tmp.path().to_string_lossy().into_owned();
        assert_eq!(destination_dir_resolved(&j), destination_dir(&j), "{p}");
    }
}

#[test]
fn plan_uses_the_merged_folder() {
    let tmp = tempfile::tempdir().unwrap();
    mkdirs(tmp.path(), "Séries/Dark");
    match plan(&library_job(tmp.path(), "dark"), false, None, true) {
        Plan::Run(d) => assert_eq!(d, tmp.path().join("Séries").join("Dark").join("Saison 02")),
        other => panic!("{other:?}"),
    }
}

#[test]
fn merge_variants_is_on_by_default_and_for_legacy_json() {
    assert!(LibrarySortConfig::default().merge_variants);
    let c: LibrarySortConfig = serde_json::from_str(r#"{"enabled":true}"#).unwrap();
    assert!(c.merge_variants);
}


// ── Validation (`review`) et rangement différé ─────────────────────────────

#[test]
fn review_defaults_to_before_and_legacy_json_keeps_it() {
    assert_eq!(LibrarySortConfig::default().review, "before");
    let c: LibrarySortConfig = serde_json::from_str(r#"{"enabled":true}"#).unwrap();
    assert_eq!(c.review, "before");
}

#[test]
fn only_review_after_defers_the_move() {
    let mut j = job("movie", "Dune", "2021", "");
    for (review, deferred) in [("before", false), ("off", false), ("after", true), ("n'importe quoi", false)] {
        j.config.review = review.into();
        assert_eq!(defers(&j), deferred, "{review}");
    }
}

#[test]
fn pending_result_moves_nothing_and_names_the_destination() {
    let r = pending_result("Dune.mkv", Path::new("/biblio/Films/Dune (2021)"));
    assert_eq!(r.outcome, "pending");
    assert!(r.target.is_none());
    assert_eq!(r.dir.as_deref(), Some("/biblio/Films/Dune (2021)"));
}

#[test]
fn run_reports_the_destination_dir() {
    let tmp = tempfile::tempdir().unwrap();
    let out = tmp.path().join("out").join("Film.mkv");
    write(&out, b"v");
    let dest = tmp.path().join("Biblio");
    let r = run(&out, &dest, "number", "Film.mkv");
    assert_eq!(r.dir.as_deref(), Some(dest.to_string_lossy().as_ref()));
}

#[test]
fn apply_moves_using_a_fresh_decision_from_the_job() {
    let tmp = tempfile::tempdir().unwrap();
    let out = tmp.path().join("out").join("Dark S02E05.mkv");
    write(&out, b"video");
    let mut j = library_job(&tmp.path().join("Biblio"), "dark");
    j.config.review = "after".into();
    // Un dossier « Dark » créé entre-temps (par un fichier précédent du lot) est bien réutilisé.
    mkdirs(&tmp.path().join("Biblio"), "Séries/Dark");

    let r = apply(&j, &out, "Dark S02E05.mkv");
    assert_eq!(r.outcome, "moved", "{}", r.message);
    let target = PathBuf::from(r.target.unwrap());
    assert_eq!(target, tmp.path().join("Biblio").join("Séries").join("Dark").join("Saison 02").join("Dark S02E05.mkv"));
    assert!(!out.exists());
}

#[test]
fn apply_keeps_in_place_when_nothing_can_be_done() {
    let tmp = tempfile::tempdir().unwrap();
    let out = tmp.path().join("Film.mkv");
    write(&out, b"video");
    // Tri désactivé pour ce fichier
    let mut off = job("movie", "Dune", "2021", "");
    off.file_mode = "off".into();
    assert_eq!(apply(&off, &out, "Film.mkv").outcome, "kept");
    // Réglage incomplet : racine absente
    let mut broken = job("movie", "Dune", "2021", "");
    broken.config.root = String::new();
    assert_eq!(apply(&broken, &out, "Film.mkv").outcome, "kept");
    // Sortie disparue entre-temps
    let gone = tmp.path().join("disparu.mkv");
    let j = library_job(&tmp.path().join("B"), "Dune");
    assert_eq!(apply(&j, &gone, "disparu.mkv").outcome, "kept");
    assert!(out.exists(), "rien n'a bougé");
}
