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
    render_template, run, sanitize_segment, stage, staged_result, title_key, unstage, deferred_target, prune_empty_dirs, LibraryRule, LibrarySortConfig, LibrarySortJob, Plan,
    clamp_type_name, custom_types_from_value, is_custom_type_id, is_legacy_library_sort, migrate_library_sort,
    new_custom_type_id, normalize_type_name, preview_path, sanitize_attachment_rule, sanitize_custom_types,
    type_name_key, validate_type_name, LibraryAttachmentRule, LibraryCustomType, TypeNameError, ATTACHMENT_RULES_MAX,
    ATTACHMENT_VALUE_MAX, CUSTOM_TYPES_MAX, DEFAULT_CUSTOM_TYPE_TEMPLATE, TYPE_NAME_MAX,
};
use serde_json::{json, Value};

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


// ═══════════════════════════════════════════════════════════════════════════
// Types de contenu personnalisés (miroir de `librarySort.ts`)
// ═══════════════════════════════════════════════════════════════════════════

fn ct(id: &str, name: &str) -> LibraryCustomType {
    LibraryCustomType { id: id.into(), name: name.into(), ..Default::default() }
}

/// Config d'AVANT la fonctionnalité : 5 règles fixes, aucune clé `custom_types` (même valeurs que le test TS).
fn legacy_config_json() -> Value {
    json!({
        "enabled": true, "root": r"D:\Bibliothèque",
        "movie": { "enabled": true, "root": "", "template": "Films/{title} ({year})" },
        "series": { "enabled": false, "root": r"E:\Séries", "template": "{title}/S{season_n}" },
        "anime": { "enabled": true, "root": r"F:\Animés", "template": "Animés/{title}" },
        "animation_movie": { "enabled": true, "root": "", "template": "Films d'animation/{title} ({year})" },
        "animation_series": { "enabled": true, "root": "", "template": "Séries d'animation/{title}/Saison {season}" },
        "no_season": "season1", "if_exists": "skip", "only_if_verified": false,
        "title_source": "tmdb_exact", "merge_variants": false, "review": "after"
    })
}

// ── Défauts et migration ───────────────────────────────────────────────────

#[test]
fn default_config_has_no_custom_type_and_builtin_defaults_are_unchanged() {
    let c = LibrarySortConfig::default();
    assert!(c.custom_types.is_empty());
    assert_eq!(c.movie.template, "Films/{title} ({year})");
    assert_eq!(c.series.template, "Séries/{title}/Saison {season}");
    assert_eq!(c.animation_series.template, "Séries d'animation/{title}/Saison {season}");
    assert_eq!(DEFAULT_CUSTOM_TYPE_TEMPLATE, "{kind}/{title}/Saison {season}");
}

#[test]
fn a_config_from_before_loads_without_any_loss() {
    let old = legacy_config_json();
    assert!(is_legacy_library_sort(&old));
    let c: LibrarySortConfig = serde_json::from_value(old.clone()).unwrap();
    assert!(c.custom_types.is_empty());
    assert!(c.enabled && c.root == r"D:\Bibliothèque");
    assert_eq!(c.movie, LibraryRule { enabled: true, root: String::new(), template: "Films/{title} ({year})".into() });
    assert_eq!(c.series, LibraryRule { enabled: false, root: r"E:\Séries".into(), template: "{title}/S{season_n}".into() });
    assert_eq!(c.anime.root, r"F:\Animés");
    assert_eq!((c.no_season.as_str(), c.if_exists.as_str()), ("season1", "skip"));
    assert!(!c.only_if_verified && !c.merge_variants);
    assert_eq!((c.title_source.as_str(), c.review.as_str()), ("tmdb_exact", "after"));
    // sérialisée, elle redonne le fichier d'avant + `custom_types: []` : rien d'autre n'a bougé
    let mut back = serde_json::to_value(&c).unwrap();
    assert_eq!(back["custom_types"], json!([]));
    back.as_object_mut().unwrap().remove("custom_types");
    assert_eq!(back, old);
    // `migrate_library_sort` et la désérialisation sont la même chose ; idempotent ; plus « d'avant » ensuite
    assert_eq!(migrate_library_sort(&old), c);
    let again = serde_json::to_value(&c).unwrap();
    assert!(!is_legacy_library_sort(&again));
    assert_eq!(migrate_library_sort(&again), c);
}

#[test]
fn a_config_with_custom_types_round_trips_through_json() {
    let mut c = LibrarySortConfig::default();
    c.custom_types = vec![
        LibraryCustomType {
            rules: vec![LibraryAttachmentRule { field: "path".into(), op: "contains".into(), value: "Docs".into(), base: Some("movie".into()) }],
            ..ct("ct_abcdefgh12", "Documentaire")
        },
        LibraryCustomType { enabled: false, root: r"G:\Sport".into(), template: "{title}".into(), ..ct("ct_zyxwvuts98", "Sport") },
    ];
    let back: LibrarySortConfig = serde_json::from_str(&serde_json::to_string(&c).unwrap()).unwrap();
    assert_eq!(back, c);
}

#[test]
fn loading_never_fails_a_wrong_typed_field_falls_back_to_its_default_only() {
    let d = LibrarySortConfig::default();
    for v in [Value::Null, json!(5), json!("x"), json!([]), json!({})] {
        assert_eq!(migrate_library_sort(&v), d, "{v}");
    }
    let c: LibrarySortConfig = serde_json::from_value(json!({
        "enabled": true, "if_exists": 42, "no_season": "bidon", "review": "bidon", "title_source": "bidon",
        "series": { "template": 7, "root": "E:\\S" }, "movie": null, "custom_types": "x"
    }))
    .unwrap();
    assert!(c.enabled);
    assert_eq!((c.if_exists.as_str(), c.no_season.as_str(), c.review.as_str(), c.title_source.as_str()), ("number", "omit", "before", "file"));
    assert_eq!(c.series, LibraryRule { enabled: true, root: "E:\\S".into(), template: d.series.template.clone() });
    assert_eq!(c.movie, d.movie);
    assert!(c.custom_types.is_empty());
    assert!(!is_legacy_library_sort(&json!({ "custom_types": "x" })));
    assert!(custom_types_from_value(Some(&json!({ "a": 1 }))).is_empty());
    assert!(custom_types_from_value(None).is_empty());
}

// ── Noms ───────────────────────────────────────────────────────────────────

#[test]
fn type_names_are_clamped_to_40_characters_without_splitting_an_emoji() {
    assert_eq!(TYPE_NAME_MAX, 40);
    assert_eq!(clamp_type_name(&"x".repeat(60)).chars().count(), 40);
    assert_eq!(clamp_type_name(&"🎬".repeat(45)), "🎬".repeat(40));
    assert_eq!(normalize_type_name("  a   b  "), "a b");
    assert_eq!(normalize_type_name(&"y".repeat(60)), "y".repeat(40));
    // espaces de tête retirés, de fin conservés (saisie en cours) ; contrôles retirés
    assert_eq!(clamp_type_name("   Mon type "), "Mon type ");
    assert_eq!(clamp_type_name("a\nb\tc"), "abc");
}

#[test]
fn name_keys_ignore_case_spaces_and_unicode_composition() {
    assert_eq!(type_name_key("  Docu   Mentaire "), "docu mentaire");
    assert_eq!(type_name_key("Caf\u{e9}"), type_name_key("Cafe\u{301}"));
    assert_eq!(type_name_key("DOCUMENTAIRE"), "documentaire");
    assert_eq!(type_name_key("   "), "");
}

#[test]
fn validate_type_name_rejects_empty_duplicates_and_builtin_names() {
    let list = vec![ct("ct_aaaaaaaa11", "Documentaire")];
    assert_eq!(validate_type_name("  Docu  mentaire ", &[], None), Ok("Docu mentaire".to_string()));
    assert_eq!(validate_type_name("   ", &list, None), Err(TypeNameError::Empty));
    assert!(matches!(validate_type_name("documentaire", &list, None), Err(TypeNameError::Duplicate(_))));
    assert!(matches!(validate_type_name("DOCUMENTAIRE ", &list, None), Err(TypeNameError::Duplicate(_))));
    assert_eq!(validate_type_name("documentaire", &list, Some("ct_aaaaaaaa11")), Ok("documentaire".to_string()));
    for builtin in ["film", "Série", "ANIMÉ", "film d'animation", "Série d'animation"] {
        assert!(matches!(validate_type_name(builtin, &[], None), Err(TypeNameError::Duplicate(_))), "{builtin}");
    }
    assert_eq!(validate_type_name(&"w".repeat(70), &[], None).unwrap().chars().count(), 40);
    assert_eq!(TypeNameError::Empty.message(), "Le nom du type ne peut pas être vide.");
    assert_eq!(TypeNameError::Duplicate("Docs".into()).message(), "Un type nommé « Docs » existe déjà.");
}

#[test]
fn sanitize_drops_empty_and_duplicate_names_keeping_the_first() {
    let out = sanitize_custom_types(vec![
        ct("ct_aaaaaaaa11", "Docs"),
        ct("ct_bbbbbbbb22", "docs"),
        ct("ct_cccccccc33", " DOCS "),
        ct("ct_dddddddd44", "Animé"),
        ct("ct_eeeeeeee55", ""),
        ct("ct_gggggggg77", "   "),
        ct("ct_ffffffff66", "Sport"),
    ]);
    assert_eq!(out.iter().map(|t| t.name.as_str()).collect::<Vec<_>>(), ["Docs", "Sport"]);
    assert_eq!(out.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(), ["ct_aaaaaaaa11", "ct_ffffffff66"]);
    // même règle de bout en bout, par la config
    let c: LibrarySortConfig = serde_json::from_value(json!({
        "custom_types": [ { "id": "ct_aaaaaaaa11", "name": "Docs" }, { "id": "ct_zzzzzzzz99", "name": "docs" } ]
    }))
    .unwrap();
    assert_eq!(c.custom_types.len(), 1);
}

#[test]
fn sanitize_keeps_at_most_50_types() {
    let many: Vec<_> = (0..80).map(|i| ct(&format!("ct_id{i:08}"), &format!("Type {i}"))).collect();
    assert_eq!(sanitize_custom_types(many).len(), CUSTOM_TYPES_MAX);
}

// ── Ids stables ────────────────────────────────────────────────────────────

#[test]
fn custom_type_ids_are_stable_valid_and_unique() {
    for ok in ["ct_abcdefgh", "ct_abcdefgh12", &format!("ct_{}", "a".repeat(32))] {
        assert!(is_custom_type_id(ok), "{ok}");
    }
    for bad in ["", "ct_", "ct_court", "ct_ABCDEFGH12", "xx_abcdefgh12", "ct_abcdefg-12", &format!("ct_{}", "a".repeat(33)), "movie", "series"] {
        assert!(!is_custom_type_id(bad), "{bad}");
    }
    let mut taken = std::collections::HashSet::new();
    for _ in 0..300 {
        let id = new_custom_type_id(&taken);
        assert!(is_custom_type_id(&id), "{id}");
        assert!(taken.insert(id));
    }
}

#[test]
fn a_missing_invalid_or_duplicate_id_is_regenerated_a_valid_one_is_kept() {
    let out = sanitize_custom_types(vec![
        ct("", "Sans id"),
        ct("pas valide", "Id invalide"),
        ct("ct_dupdupdup1", "Un"),
        ct("ct_dupdupdup1", "Deux"),
    ]);
    assert_eq!(out.len(), 4);
    assert!(out.iter().all(|t| is_custom_type_id(&t.id)));
    assert_eq!(out.iter().map(|t| t.id.as_str()).collect::<std::collections::HashSet<_>>().len(), 4);
    assert_eq!(out[2].id, "ct_dupdupdup1");
    // re-nettoyer ne change plus rien
    assert_eq!(sanitize_custom_types(out.clone()), out);
}

// ── Règles de rattachement ─────────────────────────────────────────────────

#[test]
fn attachment_rules_keep_known_fields_ops_and_non_blank_values() {
    let r = |f: &str, o: &str, v: &str, b: Option<&str>| LibraryAttachmentRule { field: f.into(), op: o.into(), value: v.into(), base: b.map(Into::into) };
    assert_eq!(sanitize_attachment_rule(r("path", "contains", "Docs", None)), Some(r("path", "contains", "Docs", None)));
    assert_eq!(sanitize_attachment_rule(r("title", "equals", "X", Some("series"))), Some(r("title", "equals", "X", Some("series"))));
    assert_eq!(sanitize_attachment_rule(r("title", "equals", "X", Some("custom"))).unwrap().base, None);
    for bad in [r("genre", "contains", "a", None), r("path", "regex", "a", None), r("path", "contains", "", None), r("path", "contains", "  ", None)] {
        assert_eq!(sanitize_attachment_rule(bad.clone()), None, "{bad:?}");
    }
    assert_eq!(sanitize_attachment_rule(r("path", "contains", &"v".repeat(500), None)).unwrap().value.chars().count(), ATTACHMENT_VALUE_MAX);
    let many: Vec<_> = (0..40).map(|i| r("title", "contains", &format!("v{i}"), None)).collect();
    let t = sanitize_custom_types(vec![LibraryCustomType { rules: many, ..ct("ct_abcdefgh12", "X") }]);
    assert_eq!(t[0].rules.len(), ATTACHMENT_RULES_MAX);
}

// ── Parité avec le front : mêmes cas, mêmes résultats ──────────────────────

const CASES: &str = include_str!("../../shared/library_custom_type_cases.json");

#[test]
fn shared_cases_give_exactly_what_the_typescript_sanitize_gives() {
    let f: Value = serde_json::from_str(CASES).expect("shared/library_custom_type_cases.json : JSON invalide");
    let cases = f["sanitize"].as_array().expect("sanitize");
    assert!(cases.len() >= 15, "le jeu de cas partagé ne doit pas se vider");
    for c in cases {
        let name = c["name"].as_str().unwrap();
        let got = custom_types_from_value(Some(&c["input"]));
        let mut got_json = serde_json::to_value(&got).unwrap();
        let want = c["expected"].as_array().unwrap();
        assert_eq!(got.len(), want.len(), "{name}");
        let ids: std::collections::HashSet<_> = got.iter().map(|t| t.id.clone()).collect();
        assert_eq!(ids.len(), got.len(), "{name} : ids uniques");
        for (i, w) in want.iter().enumerate() {
            if w["id"] == "<generated>" {
                assert!(is_custom_type_id(&got[i].id), "{name} : id régénéré valide");
                got_json[i]["id"] = json!("<generated>");
            }
        }
        assert_eq!(got_json, Value::Array(want.clone()), "{name}");
    }
}

#[test]
fn shared_name_keys_match_the_typescript_ones() {
    let f: Value = serde_json::from_str(CASES).unwrap();
    for n in f["name_keys"].as_array().unwrap() {
        assert_eq!(type_name_key(n["raw"].as_str().unwrap()), n["key"].as_str().unwrap(), "{}", n["raw"]);
    }
}

// ── Tri avec un type personnalisé ──────────────────────────────────────────

const DOC_ID: &str = "ct_docdocdoc1";

fn docs_root() -> &'static str {
    if cfg!(windows) { r"E:\Docs" } else { "/docs" }
}

/// « Documentaire », racine propre, modèle `{title} ({year})`.
fn custom_job(title: &str, year: &str, se: &str) -> LibrarySortJob {
    let mut j = job(DOC_ID, title, year, se);
    j.config.custom_types = vec![LibraryCustomType {
        root: docs_root().into(),
        template: "{title} ({year})".into(),
        ..ct(DOC_ID, "Documentaire")
    }];
    j
}

#[test]
fn custom_type_is_resolved_by_its_id_builtin_by_its_key() {
    let j = custom_job("Nom", "2020", "");
    assert_eq!(j.config.resolve_rule(DOC_ID).unwrap().template, "{title} ({year})");
    assert_eq!(j.config.resolve_rule("movie"), j.config.rule("movie").cloned());
    assert!(j.config.resolve_rule("ct_inconnu0001").is_none());
    assert!(j.config.rule(DOC_ID).is_none(), "`rule` reste réservé aux 5 types intégrés");
    assert_eq!(j.config.kind_name(DOC_ID), "Documentaire");
    assert_eq!(j.config.kind_name("series"), "Série");
    assert_eq!(j.config.kind_name("ct_inconnu0001"), "");
}

#[test]
fn preview_of_a_custom_type_uses_its_own_root_and_template() {
    let j = custom_job("Nom", "2020", "");
    let p = preview_path(&j, "Nom (2020).mkv").unwrap().expect("tri prévu");
    assert_eq!(p.dir, Path::new(docs_root()).join("Nom (2020)"));
    assert_eq!(p.path, Some(Path::new(docs_root()).join("Nom (2020)").join("Nom (2020).mkv")));
    // la décision réelle (encodage) est la même
    assert_eq!(destination_dir_resolved(&j).unwrap(), Some(p.dir));
    // nom de fichier vide : dossier seul
    assert_eq!(preview_path(&j, "  ").unwrap().unwrap().path, None);
}

#[cfg(windows)]
#[test]
fn documentaire_on_windows_lands_in_e_docs() {
    let p = preview_path(&custom_job("Nom", "2020", ""), "Nom (2020).mkv").unwrap().unwrap();
    assert_eq!(p.path.unwrap().to_string_lossy(), r"E:\Docs\Nom (2020)\Nom (2020).mkv");
}

#[test]
fn custom_type_without_own_root_uses_the_global_root() {
    let mut j = custom_job("Nom", "2020", "");
    j.config.custom_types[0].root = String::new();
    assert_eq!(dest(&j), Path::new(root()).join("Nom (2020)"));
}

#[test]
fn kind_token_is_the_type_name_and_is_made_safe() {
    let mut j = custom_job("Planète Terre", "2006", "S01E03");
    j.config.custom_types[0].template = "{kind}/{title}/Saison {season}".into();
    assert_eq!(rel_to(&j, docs_root()), PathBuf::from("Documentaire").join("Planète Terre").join("Saison 01"));
    // caractères interdits Windows neutralisés ; accolades du nom jamais prises pour un jeton ; `/` ne crée pas de niveau
    j.config.custom_types[0].name = r#"Do<c>:s {season}/x"#.into();
    let r = rel_to(&j, docs_root());
    assert_eq!(r.components().count(), 3, "{r:?}");
    let first = r.components().next().unwrap().as_os_str().to_string_lossy().into_owned();
    assert!(!first.contains(['<', '>', ':', '{', '}', '/', '\\']), "{first}");
    assert!(first.contains("season"), "le texte du nom est gardé tel quel : {first}");
}

fn rel_to(j: &LibrarySortJob, base: &str) -> PathBuf {
    dest(j).strip_prefix(base).expect("sous la racine").to_path_buf()
}

#[test]
fn custom_type_never_escapes_its_root() {
    for template in ["../../{title}", "{title}/../../x", "..", "../{kind}"] {
        let mut j = custom_job("Nom", "2020", "");
        j.config.custom_types[0].template = template.into();
        if let Ok(Some(d)) = destination_dir(&j) { assert!(d.starts_with(docs_root()), "{template} → {d:?}") }
    }
    let j = { let mut j = custom_job("..", "", ""); j.config.custom_types[0].template = "{title}".into(); j };
    assert!(matches!(destination_dir(&j), Ok(Some(d)) if d.starts_with(docs_root())));
}

#[test]
fn an_incomplete_custom_setting_keeps_the_file_in_place_instead_of_failing() {
    let ok = |j: &LibrarySortJob| plan(j, false, None, true);
    // type supprimé (id inconnu)
    let mut j = custom_job("Nom", "2020", "");
    j.profile = "ct_supprime001".into();
    assert!(matches!(ok(&j), Plan::Kept(w) if w.contains("inconnu")));
    // modèle vidé : la raison nomme le type
    let mut j = custom_job("Nom", "2020", "");
    j.config.custom_types[0].template = "  ".into();
    assert!(matches!(ok(&j), Plan::Kept(w) if w.contains("Documentaire")));
    // ni racine propre ni racine globale
    let mut j = custom_job("Nom", "2020", "");
    j.config.custom_types[0].root = String::new();
    j.config.root = String::new();
    assert!(matches!(ok(&j), Plan::Kept(w) if w.contains("racine")));
    // racine relative
    j.config.custom_types[0].root = "docs".into();
    assert!(matches!(ok(&j), Plan::Kept(w) if w.contains("absolu")));
    // titre introuvable
    assert!(matches!(ok(&custom_job("  ", "2020", "")), Plan::Kept(w) if w.contains("titre")));
    // type désactivé / tri global désactivé : rien à faire, rien à dire
    let mut j = custom_job("Nom", "2020", "");
    j.config.custom_types[0].enabled = false;
    assert_eq!(ok(&j), Plan::Nothing);
    let mut j = custom_job("Nom", "2020", "");
    j.config.enabled = false;
    assert_eq!(ok(&j), Plan::Nothing);
    // saison exigée mais absente avec « skip »
    let mut j = custom_job("Nom", "2020", "E1180");
    j.config.custom_types[0].template = "{title}/Saison {season}".into();
    j.config.no_season = "skip".into();
    assert!(matches!(ok(&j), Plan::Kept(w) if w.contains("saison")));
    // les mêmes réglages incomplets, via l'aperçu : « kept » avec une raison, pas une erreur
    assert!(preview_path(&j, "x.mkv").is_err());
}

#[test]
fn a_custom_type_never_overwrites_and_files_go_to_its_folder() {
    let tmp = tempfile::tempdir().unwrap();
    let lib = tmp.path().join("lib");
    let out_dir = tmp.path().join("out");
    fs::create_dir_all(&out_dir).unwrap();
    let mut j = custom_job("Nom", "2020", "");
    j.config.custom_types[0].root = lib.to_string_lossy().into_owned();
    j.config.merge_variants = false;

    let first = out_dir.join("Nom (2020).mkv");
    fs::write(&first, b"un").unwrap();
    let r = apply(&j, &first, "Nom (2020).mkv");
    assert_eq!(r.outcome, "moved", "{}", r.message);
    let dest_file = lib.join("Nom (2020)").join("Nom (2020).mkv");
    assert_eq!(fs::read(&dest_file).unwrap(), b"un");
    assert!(!first.exists());

    // un second fichier de même nom : numéroté, le premier est intact
    fs::write(&first, b"deux").unwrap();
    let r = apply(&j, &first, "Nom (2020).mkv");
    assert_eq!(r.outcome, "moved", "{}", r.message);
    assert_eq!(fs::read(&dest_file).unwrap(), b"un");
    assert_eq!(fs::read(lib.join("Nom (2020)").join("Nom (2020) (1).mkv")).unwrap(), b"deux");

    // « skip » : le fichier reste en place
    fs::write(&first, b"trois").unwrap();
    j.config.if_exists = "skip".into();
    let r = apply(&j, &first, "Nom (2020).mkv");
    assert_eq!(r.outcome, "kept");
    assert_eq!(fs::read(&first).unwrap(), b"trois");

    // type supprimé entre-temps : le fichier reste en place, aucun échec
    j.profile = "ct_supprime001".into();
    let r = apply(&j, &first, "Nom (2020).mkv");
    assert_eq!(r.outcome, "kept");
    assert!(first.exists());
}

#[test]
fn custom_type_titles_still_merge_with_an_existing_variant_folder() {
    let tmp = tempfile::tempdir().unwrap();
    let lib = tmp.path().join("lib");
    fs::create_dir_all(lib.join("Planète Terre")).unwrap();
    let mut j = custom_job("planete terre", "2006", "S01E01");
    j.config.custom_types[0].root = lib.to_string_lossy().into_owned();
    j.config.custom_types[0].template = "{title}/Saison {season}".into();
    assert_eq!(destination_dir_resolved(&j).unwrap().unwrap(), lib.join("Planète Terre").join("Saison 01"));
}

// ── Écriture directe dans la bibliothèque (`stage` / `unstage`) ────────────

fn job_in(root: &Path, title: &str) -> LibrarySortJob {
    let mut j = job("movie", title, "2020", "");
    j.config.root = root.to_string_lossy().into_owned();
    j
}

#[test]
fn stage_creates_the_destination_and_points_inside_it() {
    let tmp = tempfile::tempdir().unwrap();
    let lib = tmp.path().join("Biblio");
    let j = job_in(&lib, "Tenet");
    let out = tmp.path().join("out").join("Tenet.mkv");
    let src = tmp.path().join("src").join("Tenet.mkv");

    let st = stage(&j, &out, &src).expect("écriture directe prévue");
    let expected_dir = destination_dir_resolved(&j).unwrap().unwrap();
    assert_eq!(st.dir, expected_dir);
    assert_eq!(st.target, expected_dir.join("Tenet.mkv"));
    assert!(st.dir.is_dir(), "le dossier de destination est créé avant l'encodage");

    let r = staged_result("Tenet.mkv", &st);
    assert_eq!(r.outcome, "moved");
    assert_eq!(r.target.as_deref(), Some(st.target.to_string_lossy().as_ref()));
}

#[test]
fn stage_is_refused_when_sorting_is_off_deferred_or_the_name_is_taken() {
    let tmp = tempfile::tempdir().unwrap();
    let lib = tmp.path().join("Biblio");
    let out = tmp.path().join("out").join("Tenet.mkv");
    let src = tmp.path().join("src").join("Tenet.mkv");

    assert!(stage(&LibrarySortJob::default(), &out, &src).is_none(), "tri désactivé");

    let mut deferred = job_in(&lib, "Tenet");
    deferred.config.review = "after".into();
    assert!(stage(&deferred, &out, &src).is_none(), "validation après : le fichier attend dans la sortie");
    assert!(!lib.exists(), "rien n'est créé quand on n'écrit pas dans la bibliothèque");

    let j = job_in(&lib, "Tenet");
    let taken = destination_dir_resolved(&j).unwrap().unwrap().join("Tenet.mkv");
    write(&taken, b"old");
    assert!(stage(&j, &out, &src).is_none(), "nom déjà pris : la politique if_exists s'appliquera en fin d'encodage");
}

#[test]
fn prune_removes_only_the_folders_created_and_left_empty() {
    let tmp = tempfile::tempdir().unwrap();
    let lib = tmp.path().join("Biblio");
    fs::create_dir_all(&lib).unwrap();
    let j = job_in(&lib, "Tenet");
    let out = tmp.path().join("out").join("Tenet.mkv");
    let st = stage(&j, &out, &out.with_file_name("src.mkv")).unwrap();

    st.prune_empty_dirs();
    assert!(!st.dir.exists(), "dossier de titre créé pour rien : retiré");
    assert!(lib.is_dir(), "la racine existait avant : jamais retirée");
}

#[test]
fn unstage_brings_the_file_back_to_the_output_folder() {
    let tmp = tempfile::tempdir().unwrap();
    let lib = tmp.path().join("Biblio");
    let j = job_in(&lib, "Tenet");
    let out = tmp.path().join("out").join("Tenet.mkv");
    let st = stage(&j, &out, &out.with_file_name("src.mkv")).unwrap();
    write(&st.target, b"video");

    let back = unstage(&st.target, &out).expect("retour");
    assert_eq!(back, out);
    assert_eq!(fs::read(&out).unwrap(), b"video");
    assert!(!st.target.exists());
    st.prune_empty_dirs();
    assert!(!st.dir.exists());
}

#[test]
fn disk_check_targets_the_volume_actually_written() {
    use rencodex::services::disk_space::DiskCheckJob;
    let tmp = tempfile::tempdir().unwrap();
    let lib = tmp.path().join("Biblio");
    let out = tmp.path().join("out").join("Tenet.mkv");
    let src = tmp.path().join("src").join("Tenet.mkv");
    let mk = |library_sort: Option<&LibrarySortJob>| -> DiskCheckJob {
        let mut v = json!({
            "input_path": src.to_string_lossy(),
            "output_path": out.to_string_lossy(),
        });
        if let Some(ls) = library_sort {
            v["library_sort"] = serde_json::to_value(ls).unwrap();
        }
        serde_json::from_value(v).unwrap()
    };

    // Ancien front (champ absent) : volume du dossier de sortie.
    assert_eq!(mk(None).write_path(), out.to_string_lossy());

    let j = job_in(&lib, "Tenet");
    let expected = destination_dir_resolved(&j).unwrap().unwrap().join("Tenet.mkv");
    assert_eq!(mk(Some(&j)).write_path(), expected.to_string_lossy());
    assert!(!lib.exists(), "le contrôle ne crée aucun dossier");

    let mut deferred = j.clone();
    deferred.config.review = "after".into();
    assert_eq!(mk(Some(&deferred)).write_path(), out.to_string_lossy(), "validation après : sortie");
}

#[test]
fn deferred_target_only_for_review_after() {
    let tmp = tempfile::tempdir().unwrap();
    let lib = tmp.path().join("Biblio");
    let out = tmp.path().join("out").join("Tenet.mkv");
    let mut j = job_in(&lib, "Tenet");
    assert_eq!(deferred_target(&j, &out), None, "validation avant : écriture directe, rien d'écrit plus tard");
    j.config.review = "after".into();
    let expected = destination_dir_resolved(&j).unwrap().unwrap().join("Tenet.mkv");
    assert_eq!(deferred_target(&j, &out), Some(expected));
    assert!(!lib.exists(), "lecture seule : aucun dossier créé");
}

#[test]
fn disk_check_counts_the_library_later_in_review_after_only_on_another_volume() {
    use rencodex::services::disk_space::DiskCheckJob;
    let tmp = tempfile::tempdir().unwrap();
    let out = tmp.path().join("out").join("Tenet.mkv");
    let mut j = job_in(&tmp.path().join("Biblio"), "Tenet");
    j.config.review = "after".into();
    let mk = |ls: &LibrarySortJob| -> DiskCheckJob {
        serde_json::from_value(json!({
            "input_path": tmp.path().join("src.mkv").to_string_lossy(),
            "output_path": out.to_string_lossy(),
            "library_sort": serde_json::to_value(ls).unwrap(),
        }))
        .unwrap()
    };
    // Même volume que la sortie : le rangement final est un simple renommage, rien de plus à écrire.
    let same = mk(&j);
    assert_eq!(same.write_path(), out.to_string_lossy(), "validation après : encodé dans la sortie");
    assert_eq!(same.later_write_path(), None);
    // Bibliothèque sur un autre volume (dossier imposé) : comptée en plus.
    let other = if cfg!(windows) { r"Z:\Films" } else { "/autre-volume/films" };
    let mut c = j.clone();
    c.file_mode = "custom".into();
    c.custom_dir = other.into();
    let later = mk(&c).later_write_path();
    if cfg!(windows) {
        assert_eq!(later.as_deref(), Some(r"Z:\Films\Tenet.mkv"));
    }
}

#[test]
fn prune_empty_dirs_stops_at_the_first_non_empty_folder() {
    let tmp = tempfile::tempdir().unwrap();
    let a = tmp.path().join("A");
    let b = a.join("B");
    fs::create_dir_all(&b).unwrap();
    write(&a.join("garde.txt"), b"x");
    assert_eq!(prune_empty_dirs(&[b.clone(), a.clone()]), 1, "un seul dossier retiré");
    assert!(!b.exists(), "vide : retiré");
    assert!(a.is_dir(), "non vide : gardé");
}

// ── Nom de sortie modifié à la main (le dossier suit ce qui a changé) ──────

fn renamed(title: &str, year: &str, se: &str, profile: &str, name: &str) -> LibrarySortJob {
    LibrarySortJob { renamed_to: name.into(), ..job(profile, title, year, se) }
}

#[test]
fn renamed_movie_folder_takes_the_new_title_and_year() {
    let j = renamed("Ancien Titre", "2009", "", "movie", "Nouveau titre (2011) MULTI 1080P H265 AC3 {tmdb-23154}.mkv");
    assert_eq!(rel(&j), Path::new("Films").join("Nouveau titre (2011)"));
}

#[test]
fn renamed_series_folder_takes_the_new_title_and_season() {
    let j = renamed("Dark", "2017", "S02E05", "series", "Dark Matter S03E05 VOSTFR 1080P.mkv");
    assert_eq!(rel(&j), Path::new("Séries").join("Dark Matter").join("Saison 03"));
}

#[test]
fn editing_only_tags_keeps_the_accented_folder() {
    // Le nom de sortie a perdu les accents et gagné des tags : le titre n'a pas changé, le dossier non plus.
    let j = renamed("Enquête Criminelle", "2009", "", "movie", "Enquete Criminelle (2009) VOSTFR 720P {tmdb-23154}.mkv");
    assert_eq!(rel(&j), Path::new("Films").join("Enquête Criminelle (2009)"));
}

#[test]
fn a_new_name_without_extension_is_read_whole() {
    let j = renamed("Ancien Titre", "2009", "", "movie", "S.W.A.T. (2003)");
    assert_eq!(rel(&j), Path::new("Films").join("S W A T (2003)"));
}

#[test]
fn renaming_gives_a_folder_to_a_file_without_a_readable_title() {
    let j = renamed("", "", "", "movie", "Mon Film (2020).mkv");
    assert_eq!(rel(&j), Path::new("Films").join("Mon Film (2020)"));
}

// L'analyse lit « 2.0 AC3 » comme des canaux audio et avale le numéro : le titre tapé avant l'année fait foi.
#[test]
fn a_number_before_the_year_survives_the_audio_tags() {
    let same = renamed("Enquête Criminelle 2 0", "2009", "", "movie", "Enquete Criminelle 2.0 (2009) MULTI 1080P H265 AC3 {tmdb-23154}.mkv");
    assert_eq!(rel(&same), Path::new("Films").join("Enquête Criminelle 2 0 (2009)"));
    let other = renamed("Enquête Criminelle 1 0", "2009", "", "movie", "Enquete Criminelle 2.0 (2009) MULTI 1080P H265 AC3.mkv");
    assert_eq!(rel(&other), Path::new("Films").join("Enquete Criminelle 2 0 (2009)"));
}

#[test]
fn a_year_inside_the_new_title_stays_in_the_title() {
    let j = renamed("Blade Runner", "1982", "", "movie", "Blade Runner 2049 (2017) MULTI 2160P.mkv");
    assert_eq!(rel(&j), Path::new("Films").join("Blade Runner 2049 (2017)"));
}

#[test]
fn editing_tags_ignores_a_number_the_source_reading_already_dropped() {
    let j = renamed("Enquête Criminelle", "2009", "", "movie", "Enquete Criminelle 2.0 (2009) VOSTFR 1080P H265 AC3 {tmdb-23154}.mkv");
    assert_eq!(rel(&j), Path::new("Films").join("Enquête Criminelle (2009)"));
}

#[test]
fn a_title_word_read_as_a_tag_does_not_move_the_folder() {
    let j = renamed("French Kiss", "1995", "", "movie", "French Kiss (1995) MULTI 1080P.mkv");
    assert_eq!(rel(&j), Path::new("Films").join("French Kiss (1995)"));
}
