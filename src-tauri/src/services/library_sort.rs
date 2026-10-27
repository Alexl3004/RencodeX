//! Tri automatique du fichier ENCODÉ dans une bibliothèque (Windows-only, comme le reste).
//!
//! Une fois la sortie écrite (et vérifiée, si la vérification est activée), le fichier est rangé
//! dans `{racine}/{modèle}` où le modèle dépend du TYPE de contenu (film, série, animé, film /
//! série d'animation) et utilise le titre, l'année et la saison du fichier :
//!
//! ```text
//! Séries/{title}/Saison {season}   →  D:\Biblio\Séries\Dark\Saison 02\Dark S02E05.mkv
//! Films/{title} ({year})           →  D:\Biblio\Films\Dune (2021)\Dune (2021).mkv
//! ```
//!
//! Le NOM du fichier n'est jamais modifié : il vient du nommage (onglet Nommage). Seul le dossier
//! change. Tout est réglable : interrupteur global, règle par type (activée, racine propre,
//! modèle), comportement sans saison, comportement si le fichier existe, et surcharge par fichier
//! (« auto » / « off » / « custom » : dossier imposé).
//!
//! Même découpage que `source_action` :
//!   - la DÉCISION (`plan`, `destination_dir`) : fonctions pures, testables sans disque ;
//!   - l'EXÉCUTION (`run`) : touche au disque, ne panique jamais.
//!
//! Garde-fous : jamais d'écrasement (numérotation ou saut), jamais de `..` (le dossier reste sous
//! la racine), caractères / noms réservés Windows neutralisés, et un échec ne fait JAMAIS échouer
//! l'encodage : la sortie reste où elle a été écrite et l'utilisateur est prévenu.

use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::models::VerifyStatus;

/// Types de contenu reconnus (clés de `LibrarySortConfig`), dans l'ordre d'affichage.
#[allow(dead_code)] // utilisé par la lib et les tests d'intégration, pas par le binaire
pub const PROFILES: [&str; 5] = ["movie", "series", "anime", "animation_movie", "animation_series"];

pub const DEFAULT_MOVIE: &str = "Films/{title} ({year})";
pub const DEFAULT_SERIES: &str = "Séries/{title}/Saison {season}";
pub const DEFAULT_ANIME: &str = "Animés/{title}/Saison {season}";
pub const DEFAULT_ANIMATION_MOVIE: &str = "Films d'animation/{title} ({year})";
pub const DEFAULT_ANIMATION_SERIES: &str = "Séries d'animation/{title}/Saison {season}";

/// Règle d'un type de contenu.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct LibraryRule {
    /// `false` = les fichiers de ce type ne sont pas triés (ils restent dans le dossier de sortie).
    pub enabled: bool,
    /// Racine propre à ce type (absolue). Vide = racine globale.
    pub root: String,
    /// Modèle de dossier, relatif à la racine. Séparateurs `/` ou `\`.
    /// Jetons : `{title}` `{year}` `{season}` (2 chiffres) `{season_n}` (sans zéro) `{kind}`.
    pub template: String,
}

impl LibraryRule {
    fn with(template: &str) -> Self {
        Self { enabled: true, root: String::new(), template: template.to_string() }
    }
}

impl Default for LibraryRule {
    fn default() -> Self {
        Self::with("")
    }
}

/// Réglages globaux (onglet Paramètres › Bibliothèque).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct LibrarySortConfig {
    /// Interrupteur général. `false` (défaut) = comportement historique : aucun tri.
    pub enabled: bool,
    /// Racine de la bibliothèque (chemin absolu).
    pub root: String,
    pub movie: LibraryRule,
    pub series: LibraryRule,
    pub anime: LibraryRule,
    pub animation_movie: LibraryRule,
    pub animation_series: LibraryRule,
    /// Saison introuvable (épisode absolu `EP1180`, nom sans marqueur) et modèle avec `{season}` :
    /// `"omit"` (défaut : le dossier de saison est omis) | `"season1"` (Saison 1) | `"skip"` (pas de tri).
    pub no_season: String,
    /// Fichier déjà présent à destination : `"number"` (défaut : `Nom (1).mkv`) | `"skip"` (pas de tri).
    pub if_exists: String,
    /// Si la vérification est activée, ne trier que si son rapport est OK (défaut `true`).
    pub only_if_verified: bool,
    /// Origine du titre, mêmes valeurs que le réglage de nommage : `"file"` (nom de fichier nettoyé,
    /// défaut) | `"tmdb_exact"` | `"tmdb_close"` (titre officiel de la base si la confiance suffit,
    /// sinon nom). Résolu côté front : Rust reçoit le titre final dans `LibrarySortJob::title`.
    pub title_source: String,
    /// Réutiliser un dossier de titre DÉJÀ présent dans la bibliothèque quand son nom n'en diffère que par
    /// la casse, les accents, la ponctuation ou une année entre parenthèses (`dark` / `Dark (2017)` →
    /// le dossier `Dark` existant). Défaut `true`. Les films dont le modèle contient `{year}` ne sont
    /// jamais fusionnés avec une autre année.
    pub merge_variants: bool,
    /// Validation avant de déplacer : `"before"` (défaut : tableau « fichier → destination » au lancement du
    /// lot, les cases décochées restent dans le dossier de sortie) | `"after"` (tout est encodé d'abord ; le
    /// tableau s'ouvre en fin de lot et le déplacement n'a lieu qu'après validation : le résultat est alors
    /// `pending`) | `"off"` (pas de validation ; un récapitulatif s'ouvre en fin de lot). Tout est géré côté
    /// front sauf `"after"`, qui diffère le déplacement ici.
    pub review: String,
}

impl Default for LibrarySortConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            root: String::new(),
            movie: LibraryRule::with(DEFAULT_MOVIE),
            series: LibraryRule::with(DEFAULT_SERIES),
            anime: LibraryRule::with(DEFAULT_ANIME),
            animation_movie: LibraryRule::with(DEFAULT_ANIMATION_MOVIE),
            animation_series: LibraryRule::with(DEFAULT_ANIMATION_SERIES),
            no_season: "omit".into(),
            if_exists: "number".into(),
            only_if_verified: true,
            title_source: "file".into(),
            merge_variants: true,
            review: "before".into(),
        }
    }
}

impl LibrarySortConfig {
    /// Règle d'un type de contenu (`None` = type inconnu).
    pub fn rule(&self, profile: &str) -> Option<&LibraryRule> {
        match profile {
            "movie" => Some(&self.movie),
            "series" => Some(&self.series),
            "anime" => Some(&self.anime),
            "animation_movie" => Some(&self.animation_movie),
            "animation_series" => Some(&self.animation_series),
            _ => None,
        }
    }
}

/// Tout ce qu'il faut au tri d'UN fichier : réglages globaux + faits propres au fichier.
/// Valeur par défaut = tri désactivé (anciens jobs / file persistée : comportement inchangé).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct LibrarySortJob {
    pub config: LibrarySortConfig,
    /// Type de contenu effectif : `movie` | `series` | `anime` | `animation_movie` | `animation_series`.
    pub profile: String,
    /// Titre final (nettoyé du nom, ou officiel TMDB selon `config.title_source`).
    pub title: String,
    pub year: String,
    /// `S02E05`, `S01E01-E02`, `E1180`… (vide = film). La saison en est extraite ici.
    pub season_episode: String,
    /// Surcharge du fichier (onglet Configuration) : `"auto"` (règles globales, défaut) |
    /// `"off"` (jamais trié) | `"custom"` (dossier imposé, `custom_dir`).
    pub file_mode: String,
    pub custom_dir: String,
}

impl Default for LibrarySortJob {
    fn default() -> Self {
        Self {
            config: LibrarySortConfig::default(),
            profile: "movie".into(),
            title: String::new(),
            year: String::new(),
            season_episode: String::new(),
            file_mode: "auto".into(),
            custom_dir: String::new(),
        }
    }
}

/// Issue du tri, exposée au front (journal, rapport).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct LibrarySortResult {
    /// `"moved"` (rangé) · `"kept"` (volontairement non fait, la sortie reste en place) ·
    /// `"failed"` (tenté, impossible : la sortie reste en place) · `"pending"` (validation en fin de lot
    /// demandée : rien n'a bougé, `dir` donne la destination prévue).
    pub outcome: String,
    /// Dossier de destination (rangé, déjà en place, ou prévu pour `pending`) ; sinon `None`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dir: Option<String>,
    /// Chemin final du fichier après un déplacement ; sinon `None`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    pub message: String,
}

/// Décision prise pour un fichier.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Plan {
    /// Rien à faire, rien à dire (tri désactivé, fichier exclu, type désactivé).
    Nothing,
    /// Tri voulu mais NON exécuté : la sortie reste en place. `String` = la raison.
    Kept(String),
    /// Conditions réunies : déplacer vers ce dossier.
    Run(PathBuf),
}

// ── Saison ────────────────────────────────────────────────────────────────

/// Saison d'un marqueur `S02E05` / `S01E01-E02` / `S3E01`. `None` pour `E1180`, `EP1180`, vide.
/// Fonction pure. Le format est celui produit par `naming::filename` (`S{:02}E{:02}`), mais on
/// reste tolérant (`s2e5`, `S2 E5`) : le nom peut avoir été édité à la main.
pub fn parse_season(season_episode: &str) -> Option<u32> {
    let s = season_episode.trim();
    let mut chars = s.chars();
    match chars.next() {
        Some('S') | Some('s') => {}
        _ => return None,
    }
    let digits: String = chars.take_while(|c| c.is_ascii_digit()).collect();
    if digits.is_empty() {
        return None;
    }
    // Un marqueur de saison est suivi d'un épisode (`E`), sinon ce n'est pas un marqueur
    // (ex. « Special », « SP01 »).
    let rest = &s[1 + digits.len()..];
    if !rest.trim_start().to_ascii_uppercase().starts_with('E') {
        return None;
    }
    digits.parse::<u32>().ok().filter(|n| *n <= 99)
}

// ── Nettoyage de chemin Windows ────────────────────────────────────────────

const RESERVED: [&str; 22] = [
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Longueur maximale d'un segment (Windows limite le chemin entier à 260 caractères).
const MAX_SEGMENT: usize = 100;

/// Rend `raw` utilisable comme nom de dossier Windows. Vide / `.` / `..` → chaîne vide (le
/// segment sera abandonné : c'est ce qui empêche toute remontée hors de la racine). Pure.
pub fn sanitize_segment(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    for c in raw.chars() {
        match c {
            ':' => out.push_str(" -"),
            '/' | '\\' | '|' => out.push('-'),
            '"' | '?' | '*' | '<' | '>' => {}
            c if c.is_control() => {}
            c => out.push(c),
        }
    }
    // Espaces multiples → un seul ; pas d'espace / point en fin ni d'espace en tête (interdit sous Windows).
    let collapsed = out.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut s = collapsed.trim_end_matches(['.', ' ']).trim_start().to_string();
    if s.is_empty() {
        return String::new();
    }
    if s.chars().count() > MAX_SEGMENT {
        s = s.chars().take(MAX_SEGMENT).collect::<String>().trim_end_matches(['.', ' ']).to_string();
    }
    // Nom réservé (avec ou sans extension) : `CON`, `con.txt`…
    let stem = s.split('.').next().unwrap_or("").to_ascii_uppercase();
    if RESERVED.contains(&stem.as_str()) {
        s.push('_');
    }
    s
}

/// Retire les parenthèses / crochets vides laissés par un jeton vide (`Dune ()` → `Dune`).
fn tidy_segment(s: &str) -> String {
    let mut out = s.to_string();
    // Plusieurs passes : `( )` après suppression d'un espace, `[ ]`…
    for _ in 0..3 {
        let before = out.clone();
        for empty in ["()", "[]", "{}", "( )", "[ ]"] {
            out = out.replace(empty, "");
        }
        if out == before {
            break;
        }
    }
    out
}

// ── Modèle ─────────────────────────────────────────────────────────────────

/// Jeton de saison présent dans un segment ?
fn needs_season(segment: &str) -> bool {
    segment.contains("{season}") || segment.contains("{season_n}")
}

/// Étiquette lisible du type (jeton `{kind}`).
pub fn kind_label(profile: &str) -> &'static str {
    match profile {
        "movie" => "Film",
        "series" => "Série",
        "anime" => "Animé",
        "animation_movie" => "Film d'animation",
        "animation_series" => "Série d'animation",
        _ => "",
    }
}

/// Un dossier du chemin produit. `is_title` : le segment contient `{title}` (candidat à la fusion avec un
/// dossier existant) ; `keep_year` : il contient aussi `{year}` (l'année distingue alors deux titres).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Segment {
    pub name: String,
    pub is_title: bool,
    pub keep_year: bool,
}

/// Dossier relatif produit par `template`. `Err(raison)` quand le tri doit être abandonné
/// (saison absente avec `no_season == "skip"`). Fonction pure.
#[allow(dead_code)] // utilisé par la lib et les tests d'intégration, pas par le binaire
pub fn render_template(
    template: &str,
    profile: &str,
    title: &str,
    year: &str,
    season: Option<u32>,
    no_season: &str,
) -> Result<PathBuf, String> {
    let mut path = PathBuf::new();
    for seg in render_segments(template, profile, title, year, season, no_season)? {
        path.push(seg.name);
    }
    Ok(path)
}

/// Comme `render_template`, mais segment par segment (avec leurs drapeaux). Fonction pure.
pub fn render_segments(
    template: &str,
    profile: &str,
    title: &str,
    year: &str,
    season: Option<u32>,
    no_season: &str,
) -> Result<Vec<Segment>, String> {
    let season = match (season, no_season) {
        (Some(n), _) => Some(n),
        (None, "season1") => Some(1),
        _ => None,
    };
    let mut out: Vec<Segment> = Vec::new();
    for raw in template.split(['/', '\\']) {
        let raw = raw.trim();
        if raw.is_empty() {
            continue;
        }
        if needs_season(raw) && season.is_none() {
            if no_season == "skip" {
                return Err("saison introuvable dans le nom du fichier".to_string());
            }
            continue; // « omit » : le dossier de saison est simplement absent
        }
        let seg = raw
            .replace("{title}", &sanitize_segment(title))
            .replace("{year}", &sanitize_segment(year))
            .replace("{kind}", kind_label(profile))
            .replace("{season}", &season.map(|n| format!("{n:02}")).unwrap_or_default())
            .replace("{season_n}", &season.map(|n| n.to_string()).unwrap_or_default());
        let seg = sanitize_segment(&tidy_segment(&seg));
        if !seg.is_empty() {
            out.push(Segment {
                name: seg,
                is_title: raw.contains("{title}"),
                keep_year: raw.contains("{year}"),
            });
        }
    }
    Ok(out)
}

// ── Fusion avec un dossier existant ────────────────────────────────────────

/// Lettre sans accent (minuscule). Couvre le latin courant ; le reste est conservé tel quel.
fn fold_char(c: char, out: &mut String) {
    match c {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' => out.push('a'),
        'ç' | 'ć' | 'č' => out.push('c'),
        'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ė' | 'ę' => out.push('e'),
        'ì' | 'í' | 'î' | 'ï' | 'ī' => out.push('i'),
        'ñ' | 'ń' => out.push('n'),
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ø' | 'ō' => out.push('o'),
        'ù' | 'ú' | 'û' | 'ü' | 'ū' => out.push('u'),
        'ý' | 'ÿ' => out.push('y'),
        'š' | 'ś' => out.push('s'),
        'ž' | 'ź' | 'ż' => out.push('z'),
        'œ' => out.push_str("oe"),
        'æ' => out.push_str("ae"),
        'ß' => out.push_str("ss"),
        c => out.push(c),
    }
}

/// Retire une année finale entre parenthèses ou crochets (`Dark (2017)` → `Dark`). Pure.
fn strip_trailing_year(s: &str) -> &str {
    let t = s.trim_end();
    let (open, close) = match t.chars().last() {
        Some(')') => ('(', ')'),
        Some(']') => ('[', ']'),
        _ => return s,
    };
    let Some(start) = t.rfind(open) else { return s };
    let inner = &t[start + 1..t.len() - close.len_utf8()];
    let is_year = inner.len() == 4
        && inner.chars().all(|c| c.is_ascii_digit())
        && (inner.starts_with("19") || inner.starts_with("20"));
    if is_year { t[..start].trim_end() } else { s }
}

/// Clé de comparaison de deux noms de dossier : minuscules, sans accents, sans apostrophes, toute autre
/// ponctuation → espace unique, année finale entre parenthèses retirée (sauf `keep_year`). Pure.
/// Clé vide (nom sans lettre ni chiffre) → jamais de fusion.
pub fn title_key(name: &str, keep_year: bool) -> String {
    let base = if keep_year { name } else { strip_trailing_year(name) };
    let mut folded = String::with_capacity(base.len());
    for c in base.chars().flat_map(|c| c.to_lowercase()) {
        match c {
            '\'' | '’' | '‘' | '`' => {}
            c if c.is_alphanumeric() => fold_char(c, &mut folded),
            _ => folded.push(' '),
        }
    }
    folded.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Choix parmi plusieurs dossiers équivalents (déterministe) : celui qui contient l'année du fichier,
/// puis celui qui ne diffère que par la casse du nom voulu, puis l'ordre alphabétique. Pure.
pub fn pick_variant<'a>(wanted: &str, year: &str, candidates: &'a [String]) -> Option<&'a String> {
    candidates.iter().min_by_key(|c| {
        let has_year = !year.is_empty() && c.contains(year);
        (!has_year, !c.eq_ignore_ascii_case(wanted), c.to_lowercase(), (*c).clone())
    })
}

/// Dossier de `parent` à réutiliser pour `seg`, ou `None` (rien d'équivalent, `parent` illisible).
/// Un nom IDENTIQUE gagne toujours (sur un disque insensible à la casse, il impose aussi son orthographe).
fn find_existing_variant(parent: &Path, seg: &Segment, year: &str) -> Option<String> {
    let entries: Vec<String> = std::fs::read_dir(parent)
        .ok()?
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().map(|t| t.is_dir()).unwrap_or(false))
        .filter_map(|e| e.file_name().into_string().ok())
        .collect();
    if entries.iter().any(|n| *n == seg.name) {
        return Some(seg.name.clone());
    }
    let want = title_key(&seg.name, seg.keep_year);
    if want.is_empty() {
        return None;
    }
    let same: Vec<String> = entries.into_iter().filter(|n| title_key(n, seg.keep_year) == want).collect();
    pick_variant(&seg.name, year, &same).cloned()
}

/// Retire les guillemets d'un chemin collé depuis l'Explorateur et les espaces autour.
fn clean_path(raw: &str) -> &str {
    raw.trim().trim_matches('"').trim()
}

/// Chemin absolu ? (`Path::is_absolute` sous Windows exige un lecteur : `C:\…` ou UNC `\\srv\…`.)
fn is_abs(raw: &str) -> bool {
    Path::new(raw).is_absolute()
}

/// Destination décomposée : une racine puis des segments (vide pour un dossier imposé).
#[derive(Debug, Clone, PartialEq, Eq)]
struct Dest {
    root: PathBuf,
    segments: Vec<Segment>,
}

/// Dossier de destination d'un fichier. Fonction pure (ne regarde pas le disque : voir
/// `destination_dir_resolved` pour la fusion avec les dossiers existants).
///
/// `Ok(None)` = rien à faire (désactivé / exclu). `Err(raison)` = tri voulu mais impossible.
#[allow(dead_code)] // utilisé par la lib et les tests d'intégration, pas par le binaire
pub fn destination_dir(job: &LibrarySortJob) -> Result<Option<PathBuf>, String> {
    Ok(destination_parts(job)?.map(|d| {
        let mut p = d.root;
        for s in d.segments {
            p.push(s.name);
        }
        p
    }))
}

/// Comme `destination_dir`, mais quand `config.merge_variants` est actif, chaque dossier de titre est remplacé
/// par un dossier ÉQUIVALENT déjà présent (`dark` / `Dark (2017)` → `Dark`). Lit le disque (lecture seule).
pub fn destination_dir_resolved(job: &LibrarySortJob) -> Result<Option<PathBuf>, String> {
    let Some(d) = destination_parts(job)? else { return Ok(None) };
    let merge = job.file_mode != "custom" && job.config.merge_variants;
    let mut cur = d.root;
    for seg in d.segments {
        let name = if merge && seg.is_title {
            find_existing_variant(&cur, &seg, &job.year).unwrap_or(seg.name)
        } else {
            seg.name
        };
        cur.push(name);
    }
    Ok(Some(cur))
}

fn destination_parts(job: &LibrarySortJob) -> Result<Option<Dest>, String> {
    match job.file_mode.as_str() {
        "off" => return Ok(None),
        "custom" => {
            let dir = clean_path(&job.custom_dir);
            if dir.is_empty() {
                return Err("dossier personnalisé vide".to_string());
            }
            if !is_abs(dir) {
                return Err("le dossier personnalisé doit être un chemin absolu".to_string());
            }
            return Ok(Some(Dest { root: PathBuf::from(dir), segments: Vec::new() }));
        }
        _ => {}
    }

    let cfg = &job.config;
    if !cfg.enabled {
        return Ok(None);
    }
    let Some(rule) = cfg.rule(&job.profile) else {
        return Err(format!("type de contenu inconnu « {} »", job.profile));
    };
    if !rule.enabled {
        return Ok(None);
    }

    let root = {
        let own = clean_path(&rule.root);
        if own.is_empty() { clean_path(&cfg.root) } else { own }
    };
    if root.is_empty() {
        return Err("aucune racine de bibliothèque configurée".to_string());
    }
    if !is_abs(root) {
        return Err("la racine de la bibliothèque doit être un chemin absolu".to_string());
    }
    if job.title.trim().is_empty() {
        return Err("titre introuvable dans le nom du fichier".to_string());
    }
    if rule.template.trim().is_empty() {
        return Err(format!("aucun modèle de dossier pour « {} »", kind_label(&job.profile)));
    }

    let segments = render_segments(
        &rule.template,
        &job.profile,
        &job.title,
        &job.year,
        parse_season(&job.season_episode),
        &cfg.no_season,
    )?;
    // Ceinture et bretelles : `sanitize_segment` a déjà éliminé `.` / `..`, mais le chemin final
    // ne doit en aucun cas pouvoir sortir de la racine.
    if segments.iter().any(|s| Path::new(&s.name).components().any(|c| !matches!(c, Component::Normal(_)))) {
        return Err("modèle de dossier invalide".to_string());
    }
    Ok(Some(Dest { root: PathBuf::from(root), segments }))
}

/// Décide quoi faire du fichier encodé. Fonction pure.
///
/// * `verify_enabled` / `verify` : réglage et statut du rapport de vérification ;
/// * `output_has_data` : la sortie existe, est un fichier et n'est pas vide.
pub fn plan(
    job: &LibrarySortJob,
    verify_enabled: bool,
    verify: Option<VerifyStatus>,
    output_has_data: bool,
) -> Plan {
    let dest = match destination_dir_resolved(job) {
        Ok(None) => return Plan::Nothing,
        Ok(Some(d)) => d,
        Err(why) => return Plan::Kept(why),
    };
    if !output_has_data {
        return Plan::Kept("la sortie est introuvable ou vide".to_string());
    }
    // Un fichier imposé à la main (« custom ») est un choix explicite : on ne le retient pas pour
    // un simple avertissement. L'échec de vérification, lui, bloque toujours.
    if verify_enabled {
        match verify {
            None => return Plan::Kept("la vérification n'a pas pu être menée".to_string()),
            Some(VerifyStatus::Failed) => return Plan::Kept("la vérification a échoué".to_string()),
            Some(VerifyStatus::Warning) if job.config.only_if_verified && job.file_mode != "custom" => {
                return Plan::Kept("la vérification est en avertissement".to_string())
            }
            _ => {}
        }
    }
    Plan::Run(dest)
}

/// Neutralise `Run` si l'utilisateur a annulé / ignoré le fichier pendant les contrôles. Pure.
pub fn hold_if_interrupted(plan: Plan, interrupted: bool) -> Plan {
    match plan {
        Plan::Run(_) if interrupted => {
            Plan::Kept("l'encodage a été annulé ou ignoré pendant les contrôles".to_string())
        }
        other => other,
    }
}

fn kept(name: &str, why: &str) -> LibrarySortResult {
    LibrarySortResult {
        outcome: "kept".into(),
        dir: None,
        target: None,
        message: format!("{name} : non rangé dans la bibliothèque ({why})."),
    }
}

fn failed(name: &str, why: &str) -> LibrarySortResult {
    LibrarySortResult {
        outcome: "failed".into(),
        dir: None,
        target: None,
        message: format!("{name} : rangement impossible, fichier laissé en place ({why})."),
    }
}

/// Résultat « non exécuté » pour un `Plan::Kept`.
pub fn kept_result(name: &str, why: &str) -> LibrarySortResult {
    kept(name, why)
}

/// Exécute le déplacement. Ne panique jamais ; toute erreur devient un résultat « failed ».
///
/// `if_exists` : `"number"` (numérote) | `"skip"` (laisse en place si le nom est déjà pris).
pub fn run(output: &Path, dest_dir: &Path, if_exists: &str, name: &str) -> LibrarySortResult {
    if !output.is_file() {
        return failed(name, "fichier encodé introuvable");
    }
    let Some(file_name) = output.file_name() else {
        return failed(name, "nom de fichier invalide");
    };

    // Déjà au bon endroit : rien à déplacer.
    let target = dest_dir.join(file_name);
    if same_location(output, &target) {
        return LibrarySortResult {
            outcome: "kept".into(),
            dir: Some(dest_dir.to_string_lossy().into_owned()),
            target: Some(output.to_string_lossy().into_owned()),
            message: format!("{name} : déjà dans le bon dossier de la bibliothèque."),
        };
    }
    if if_exists == "skip" && target.exists() {
        return kept(name, "un fichier du même nom existe déjà à destination");
    }

    match crate::services::source_action::move_into(output, dest_dir) {
        Ok(final_path) => LibrarySortResult {
            outcome: "moved".into(),
            dir: Some(dest_dir.to_string_lossy().into_owned()),
            message: format!("{name} : rangé dans {}.", dest_dir.display()),
            target: Some(final_path.to_string_lossy().into_owned()),
        },
        Err(e) => failed(name, &e),
    }
}

/// Même fichier ? Comparaison insensible à la casse (Windows), sans exiger que `b` existe.
fn same_location(a: &Path, b: &Path) -> bool {
    let norm = |p: &Path| -> Vec<String> {
        p.components()
            .filter(|c| !matches!(c, Component::CurDir))
            .map(|c| c.as_os_str().to_string_lossy().to_lowercase())
            .collect()
    };
    norm(a) == norm(b)
}


// ── Validation différée (`review == "after"`) ──────────────────────────────

/// Le déplacement doit-il attendre la validation de fin de lot ? Pure.
pub fn defers(job: &LibrarySortJob) -> bool {
    job.config.review == "after"
}

/// Résultat d'un fichier dont le déplacement attend la validation : rien n'a bougé.
pub fn pending_result(name: &str, dest_dir: &Path) -> LibrarySortResult {
    LibrarySortResult {
        outcome: "pending".into(),
        dir: Some(dest_dir.to_string_lossy().into_owned()),
        target: None,
        message: format!("{name} : rangement en attente de validation."),
    }
}

/// Exécute un rangement différé : la décision est REPRISE depuis le job (jamais un chemin fourni par
/// l'appelant), donc les mêmes garde-fous que le rangement immédiat s'appliquent, et la fusion de
/// dossiers voit ceux créés entre-temps par les fichiers précédents. La vérification a déjà été
/// contrôlée à la fin de l'encodage (un fichier en échec n'est jamais `pending`).
pub fn apply(job: &LibrarySortJob, output: &Path, name: &str) -> LibrarySortResult {
    let has_data = std::fs::metadata(output).map(|m| m.is_file() && m.len() > 0).unwrap_or(false);
    match plan(job, false, None, has_data) {
        Plan::Nothing => kept(name, "le tri est désactivé pour ce fichier"),
        Plan::Kept(why) => kept(name, &why),
        Plan::Run(dest) => run(output, &dest, &job.config.if_exists, name),
    }
}
