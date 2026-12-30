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

use std::borrow::Cow;
use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};

use once_cell::sync::Lazy;
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use unicode_normalization::UnicodeNormalization;

use crate::models::VerifyStatus;
use crate::naming::clean_filename;

/// Types de contenu INTÉGRÉS reconnus (clés de `LibrarySortConfig`), dans l'ordre d'affichage. Les types
/// personnalisés (`LibrarySortConfig::custom_types`) s'y ajoutent, identifiés par leur id stable `ct_…`.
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

// ── Types de contenu personnalisés (miroir de `librarySort.ts`) ────────────
// MÊMES valeurs, MÊMES défauts, MÊMES règles de nettoyage que le front : un fichier de préférences relu ici
// donne exactement ce que `sanitizeLibrarySortConfig` donnerait côté TypeScript.

/// Longueur maximale du nom d'un type personnalisé (en caractères).
pub const TYPE_NAME_MAX: usize = 40;
/// Nombre maximal de types personnalisés.
pub const CUSTOM_TYPES_MAX: usize = 50;
/// Nombre maximal de règles de rattachement par type.
pub const ATTACHMENT_RULES_MAX: usize = 20;
/// Longueur maximale de la valeur d'une règle de rattachement (en caractères).
pub const ATTACHMENT_VALUE_MAX: usize = 200;
/// Champs examinés par une règle de rattachement.
pub const ATTACHMENT_FIELDS: [&str; 3] = ["title", "filename", "path"];
/// Comparaisons d'une règle de rattachement.
pub const ATTACHMENT_OPS: [&str; 4] = ["contains", "equals", "starts_with", "ends_with"];
/// Modèle d'un type personnalisé neuf (schéma « Par catégorie »).
pub const DEFAULT_CUSTOM_TYPE_TEMPLATE: &str = "{kind}/{title}/Saison {season}";

/// Règle de rattachement d'un type personnalisé : « `field` `op` `value` » (phase 2 : forme et nettoyage seulement,
/// l'évaluation vient avec la détection). Un fichier est rattaché dès qu'UNE règle est satisfaite.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct LibraryAttachmentRule {
    /// `"title"` | `"filename"` | `"path"`.
    pub field: String,
    /// `"contains"` | `"equals"` | `"starts_with"` | `"ends_with"` (casse ignorée).
    pub op: String,
    /// Texte comparé, jamais vide, 200 caractères au plus.
    pub value: String,
    /// Restreint la règle aux fichiers déjà rangés par la détection dans ce type intégré. `None` = aucun filtre.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base: Option<String>,
}

/// Type de contenu PERSONNALISÉ : règle (`enabled`, `root`, `template`) + identité + règles de rattachement.
/// Dans `template`, `{kind}` vaut `name`.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(default)]
pub struct LibraryCustomType {
    /// Id stable `ct_` + 8 à 32 caractères `[a-z0-9]` ; identifie le type dans `LibrarySortJob::profile`.
    pub id: String,
    /// Nom unique (casse ignorée, y compris face aux 5 intégrés), non vide, 40 caractères au plus.
    pub name: String,
    pub enabled: bool,
    pub root: String,
    pub template: String,
    pub rules: Vec<LibraryAttachmentRule>,
}

impl Default for LibraryCustomType {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            enabled: true,
            root: String::new(),
            template: DEFAULT_CUSTOM_TYPE_TEMPLATE.into(),
            rules: Vec::new(),
        }
    }
}

impl LibraryCustomType {
    /// La règle de tri de ce type (mêmes champs qu'un type intégré).
    pub fn rule(&self) -> LibraryRule {
        LibraryRule { enabled: self.enabled, root: self.root.clone(), template: self.template.clone() }
    }
}

/// Espace au sens de `\s` en JavaScript (≠ `char::is_whitespace` : U+0085 en moins, U+FEFF en plus).
fn is_js_space(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{feff}'
}

fn is_name_control(c: char) -> bool {
    c <= '\u{1f}' || c == '\u{7f}'
}

fn clamp_chars(s: &str, max: usize) -> String {
    if s.chars().count() > max { s.chars().take(max).collect() } else { s.to_string() }
}

/// Nom tel que conservé par le nettoyage : sans espaces au début ni caractères de contrôle, 40 caractères au plus.
/// Les espaces de FIN sont gardés (saisie en cours). Miroir de `clampLibraryTypeName`.
pub fn clamp_type_name(raw: &str) -> String {
    let no_ctl: String = raw.chars().filter(|c| !is_name_control(*c)).collect();
    clamp_chars(no_ctl.trim_start_matches(is_js_space), TYPE_NAME_MAX)
}

/// Nom final : espaces rognés et réduits à un seul, 40 caractères au plus. Miroir de `normalizeLibraryTypeName`.
pub fn normalize_type_name(raw: &str) -> String {
    let spaced: String = raw.chars().map(|c| if is_name_control(c) { ' ' } else { c }).collect();
    let joined = spaced.split(is_js_space).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ");
    clamp_chars(&joined, TYPE_NAME_MAX)
}

/// Clé de comparaison de deux noms : casse et espaces de bord ignorés (NFC puis minuscules). Miroir de `libraryTypeNameKey`.
pub fn type_name_key(name: &str) -> String {
    normalize_type_name(name).nfc().collect::<String>().to_lowercase()
}

/// Noms réservés : les étiquettes des 5 types intégrés.
fn builtin_name_keys() -> HashSet<String> {
    PROFILES.iter().map(|p| type_name_key(kind_label(p))).collect()
}

/// Pourquoi un nom est refusé (miroir de `LibraryTypeNameValidation`).
#[allow(dead_code)] // miroir Rust du contrat TS, exercé par tests/tests_library_sort.rs (pas encore appelé par l'appli)
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum TypeNameError {
    Empty,
    /// Nom déjà pris (autre type personnalisé ou type intégré) ; contient le nom normalisé.
    Duplicate(String),
}

impl TypeNameError {
    #[allow(dead_code)]
    pub fn message(&self) -> String {
        match self {
            Self::Empty => "Le nom du type ne peut pas être vide.".to_string(),
            Self::Duplicate(n) => format!("Un type nommé « {n} » existe déjà."),
        }
    }
}

/// Valide un nom saisi ; `Ok(nom normalisé)`. `self_id` = le type en cours de renommage. Miroir de `validateLibraryTypeName`.
#[allow(dead_code)] // miroir Rust du contrat TS, exercé par tests/tests_library_sort.rs (pas encore appelé par l'appli)
pub fn validate_type_name(raw: &str, existing: &[LibraryCustomType], self_id: Option<&str>) -> Result<String, TypeNameError> {
    let name = normalize_type_name(raw);
    if name.is_empty() {
        return Err(TypeNameError::Empty);
    }
    let key = type_name_key(&name);
    let clash = builtin_name_keys().contains(&key)
        || existing.iter().any(|t| Some(t.id.as_str()) != self_id && type_name_key(&t.name) == key);
    if clash { Err(TypeNameError::Duplicate(name)) } else { Ok(name) }
}

/// Id de type personnalisé valide ? (`^ct_[a-z0-9]{8,32}$`).
pub fn is_custom_type_id(id: &str) -> bool {
    match id.strip_prefix("ct_") {
        Some(rest) => (8..=32).contains(&rest.len()) && rest.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()),
        None => false,
    }
}

/// Nouvel id stable (`ct_` + 10 caractères `[a-z0-9]`), absent de `taken`. Aléa de la bibliothèque standard
/// (graine aléatoire de `RandomState`) : pas de dépendance en plus.
pub fn new_custom_type_id(taken: &HashSet<String>) -> String {
    use std::collections::hash_map::RandomState;
    use std::hash::{BuildHasher, Hasher};
    const ALPHABET: &[u8; 36] = b"abcdefghijklmnopqrstuvwxyz0123456789";
    let state = RandomState::new();
    let mut counter = 0u64;
    loop {
        let mut id = String::from("ct_");
        let mut bits = 0u64;
        for i in 0..10 {
            if i % 5 == 0 {
                let mut h = state.build_hasher();
                h.write_u64(counter);
                counter += 1;
                bits = h.finish();
            }
            id.push(ALPHABET[(bits % 36) as usize] as char);
            bits /= 36;
        }
        if !taken.contains(&id) {
            return id;
        }
    }
}

/// Règle de rattachement nettoyée, ou `None` (champ / opérateur inconnu, valeur vide). Miroir de `sanitizeLibraryAttachmentRule`.
pub fn sanitize_attachment_rule(r: LibraryAttachmentRule) -> Option<LibraryAttachmentRule> {
    if !ATTACHMENT_FIELDS.contains(&r.field.as_str()) || !ATTACHMENT_OPS.contains(&r.op.as_str()) {
        return None;
    }
    if r.value.trim_matches(is_js_space).is_empty() {
        return None;
    }
    let base = r.base.filter(|b| PROFILES.contains(&b.as_str()));
    Some(LibraryAttachmentRule { field: r.field, op: r.op, value: clamp_chars(&r.value, ATTACHMENT_VALUE_MAX), base })
}

/// Liste de règles nettoyée : inexploitables écartées, 20 au plus, ordre conservé.
pub fn sanitize_attachment_rules(rules: Vec<LibraryAttachmentRule>) -> Vec<LibraryAttachmentRule> {
    let mut out = Vec::new();
    for r in rules {
        if let Some(r) = sanitize_attachment_rule(r) {
            out.push(r);
        }
        if out.len() >= ATTACHMENT_RULES_MAX {
            break;
        }
    }
    out
}

/// Type personnalisé nettoyé, ou `None` si le nom est vide. Un id invalide est régénéré (le doublon d'id est traité
/// par `sanitize_custom_types`). Miroir de `sanitizeLibraryCustomType`.
pub fn sanitize_custom_type(t: LibraryCustomType) -> Option<LibraryCustomType> {
    let name = clamp_type_name(&t.name);
    if name.trim_matches(is_js_space).is_empty() {
        return None;
    }
    Some(LibraryCustomType {
        id: if is_custom_type_id(&t.id) { t.id } else { new_custom_type_id(&HashSet::new()) },
        name,
        enabled: t.enabled,
        root: t.root,
        template: t.template,
        rules: sanitize_attachment_rules(t.rules),
    })
}

/// Liste de types nettoyée, ordre conservé. Écartés : noms vides, doublons de nom (casse ignorée, le PREMIER gagne),
/// noms des 5 types intégrés, surplus au-delà de 50. Un id déjà pris est régénéré. Miroir de `sanitizeLibraryCustomTypes`.
pub fn sanitize_custom_types(list: Vec<LibraryCustomType>) -> Vec<LibraryCustomType> {
    let mut names = builtin_name_keys();
    let mut ids: HashSet<String> = HashSet::new();
    let mut out = Vec::new();
    for raw in list {
        if out.len() >= CUSTOM_TYPES_MAX {
            break;
        }
        let Some(mut t) = sanitize_custom_type(raw) else { continue };
        let key = type_name_key(&t.name);
        if names.contains(&key) {
            continue;
        }
        if ids.contains(&t.id) {
            t.id = new_custom_type_id(&ids);
        }
        names.insert(key);
        ids.insert(t.id.clone());
        out.push(t);
    }
    out
}

// Lecture tolérante champ par champ (comme `sanitize*` côté TypeScript) : un champ du mauvais type retombe sur son
// défaut au lieu de faire échouer tout le chargement.

fn str_field(o: &Map<String, Value>, k: &str, d: &str) -> String {
    o.get(k).and_then(Value::as_str).unwrap_or(d).to_string()
}

fn bool_field(o: &Map<String, Value>, k: &str, d: bool) -> bool {
    o.get(k).and_then(Value::as_bool).unwrap_or(d)
}

fn one_of_field(o: &Map<String, Value>, k: &str, allowed: &[&str], d: &str) -> String {
    match o.get(k).and_then(Value::as_str) {
        Some(v) if allowed.contains(&v) => v.to_string(),
        _ => d.to_string(),
    }
}

fn rule_from_value(v: Option<&Value>, d: &LibraryRule) -> LibraryRule {
    let Some(o) = v.and_then(Value::as_object) else { return d.clone() };
    LibraryRule {
        enabled: bool_field(o, "enabled", d.enabled),
        root: str_field(o, "root", &d.root),
        template: str_field(o, "template", &d.template),
    }
}

fn attachment_rule_from_value(v: &Value) -> Option<LibraryAttachmentRule> {
    let o = v.as_object()?;
    sanitize_attachment_rule(LibraryAttachmentRule {
        field: o.get("field")?.as_str()?.to_string(),
        op: o.get("op")?.as_str()?.to_string(),
        value: o.get("value")?.as_str()?.to_string(),
        base: o.get("base").and_then(Value::as_str).map(str::to_string),
    })
}

fn custom_type_from_value(v: &Value) -> Option<LibraryCustomType> {
    let o = v.as_object()?;
    let rules = match o.get("rules") {
        Some(Value::Array(a)) => a.iter().filter_map(attachment_rule_from_value).collect(),
        _ => Vec::new(),
    };
    sanitize_custom_type(LibraryCustomType {
        id: str_field(o, "id", ""),
        name: o.get("name")?.as_str()?.to_string(),
        enabled: bool_field(o, "enabled", true),
        root: str_field(o, "root", ""),
        template: str_field(o, "template", DEFAULT_CUSTOM_TYPE_TEMPLATE),
        rules,
    })
}

/// Types personnalisés lus d'un JSON quelconque (pas un tableau → aucun), puis nettoyés comme une liste.
pub fn custom_types_from_value(v: Option<&Value>) -> Vec<LibraryCustomType> {
    match v {
        Some(Value::Array(a)) => sanitize_custom_types(a.iter().filter_map(custom_type_from_value).collect()),
        _ => Vec::new(),
    }
}

/// Charge une config de n'importe quelle époque, SANS PERTE pour une config d'avant (5 règles fixes, pas de
/// `custom_types` → `[]`) et sans jamais échouer : champ par champ, repli sur le défaut. C'est aussi ce que fait
/// la désérialisation de `LibrarySortConfig`. Miroir de `migrateLibrarySortConfig` / `sanitizeLibrarySortConfig`.
pub fn migrate_library_sort(v: &Value) -> LibrarySortConfig {
    let d = LibrarySortConfig::default();
    let Some(o) = v.as_object() else { return d };
    LibrarySortConfig {
        enabled: bool_field(o, "enabled", d.enabled),
        root: str_field(o, "root", &d.root),
        movie: rule_from_value(o.get("movie"), &d.movie),
        series: rule_from_value(o.get("series"), &d.series),
        anime: rule_from_value(o.get("anime"), &d.anime),
        animation_movie: rule_from_value(o.get("animation_movie"), &d.animation_movie),
        animation_series: rule_from_value(o.get("animation_series"), &d.animation_series),
        custom_types: custom_types_from_value(o.get("custom_types")),
        no_season: one_of_field(o, "no_season", &["omit", "season1", "skip"], &d.no_season),
        if_exists: one_of_field(o, "if_exists", &["number", "skip"], &d.if_exists),
        only_if_verified: bool_field(o, "only_if_verified", d.only_if_verified),
        title_source: one_of_field(o, "title_source", &["file", "tmdb_exact", "tmdb_close"], &d.title_source),
        merge_variants: bool_field(o, "merge_variants", d.merge_variants),
        review: one_of_field(o, "review", &["before", "after", "off"], &d.review),
    }
}

/// `true` pour une config d'avant les types personnalisés : un objet SANS clé `custom_types`.
#[allow(dead_code)] // miroir Rust du contrat TS, exercé par tests/tests_library_sort.rs (pas encore appelé par l'appli)
pub fn is_legacy_library_sort(v: &Value) -> bool {
    v.as_object().is_some_and(|o| !o.contains_key("custom_types"))
}

impl From<Value> for LibrarySortConfig {
    fn from(v: Value) -> Self {
        migrate_library_sort(&v)
    }
}

/// Réglages globaux (onglet Paramètres › Bibliothèque).
///
/// La désérialisation passe par `migrate_library_sort` (`from = "Value"`) : tolérante champ par champ, comme le
/// `sanitize*` du front, et lit sans perte une config d'avant les types personnalisés.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(from = "serde_json::Value")]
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
    /// Types personnalisés, dans l'ordre d'affichage (après les 5 intégrés). Absent des configs d'avant → vide.
    pub custom_types: Vec<LibraryCustomType>,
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
            custom_types: Vec::new(),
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
    /// Type personnalisé d'id `id` (`None` = type intégré ou id inconnu).
    pub fn custom_type(&self, id: &str) -> Option<&LibraryCustomType> {
        self.custom_types.iter().find(|t| t.id == id)
    }

    /// Règle d'un type, INTÉGRÉ (clé) ou PERSONNALISÉ (id stable). `None` = type inconnu (par ex. supprimé).
    pub fn resolve_rule(&self, profile: &str) -> Option<LibraryRule> {
        self.rule(profile).cloned().or_else(|| self.custom_type(profile).map(LibraryCustomType::rule))
    }

    /// Valeur du jeton `{kind}` : l'étiquette d'un type intégré, le NOM d'un type personnalisé (sans accolades,
    /// pour qu'un nom ne puisse pas fabriquer un jeton). Vide si le type est inconnu.
    pub fn kind_name(&self, profile: &str) -> String {
        match self.custom_type(profile) {
            Some(t) => t.name.replace(['{', '}'], ""),
            None => kind_label(profile).to_string(),
        }
    }

    /// Règle d'un type de contenu intégré (`None` = autre clé).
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
    /// Type de contenu effectif : `movie` | `series` | `anime` | `animation_movie` | `animation_series`, ou l'id
    /// stable (`ct_…`) d'un type personnalisé de `config.custom_types`.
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
    /// Nom de sortie modifié à la main (vide = jamais renommé) : voir `with_manual_name`.
    pub renamed_to: String,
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
            renamed_to: String::new(),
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
    render_segments_with_kind(template, kind_label(profile), title, year, season, no_season)
}

/// Comme `render_segments`, avec la valeur du jeton `{kind}` donnée directement (le NOM d'un type personnalisé).
pub fn render_segments_with_kind(
    template: &str,
    kind: &str,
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
            .replace("{kind}", kind)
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
    if entries.contains(&seg.name) {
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

/// Nom sans son extension vidéo ni ses balises entre accolades (`{tmdb-129}`).
fn bare_name(name: &str) -> String {
    let stem = match name.rsplit_once('.') {
        Some((s, ext)) if crate::commands::explorer_menu::VIDEO_EXTENSIONS.iter().any(|e| ext.eq_ignore_ascii_case(e)) => s,
        _ => name,
    };
    let mut depth = 0usize;
    stem.chars()
        .filter(|&c| match c {
            '{' => { depth += 1; false }
            '}' => { depth = depth.saturating_sub(1); false }
            _ => depth == 0,
        })
        .collect()
}

/// `title` tel qu'il est écrit dans `name` (casse de la saisie), sinon `title`.
fn as_typed(name: &str, title: &str) -> String {
    let low = |c: char| c.to_lowercase().next().unwrap_or(c);
    let hay: Vec<char> = name.replace(['.', '_'], " ").chars().collect();
    let needle: Vec<char> = title.chars().map(low).collect();
    hay.windows(needle.len().max(1))
        .find(|w| w.iter().map(|&c| low(c)).eq(needle.iter().copied()))
        .map_or_else(|| title.to_string(), |w| w.iter().collect())
}

/// Première marque qui suit le titre dans un nom de sortie : « (2009) » ou « S02E05 ».
static TITLE_END: Lazy<Regex> = Lazy::new(|| Regex::new(r"(?i)\((?:19|20)\d{2}\)|\bS\d{1,2}E\d{1,4}\b").expect("motif constant"));

/// Texte saisi devant l'année ou l'épisode, s'il y en a un.
fn literal_title(name: &str) -> Option<String> {
    let spaced = name.replace(['.', '_'], " ");
    TITLE_END.find(&spaced).map(|m| spaced[..m.start()].trim().trim_end_matches(['-', '(', '[']).trim().to_string())
}

/// Titre d'un nouveau dossier. Le texte saisi fait foi s'il ne diffère de l'analyse que par des nombres : elle avale
/// « 2.0 » (canaux audio) quand un tag audio suit.
fn typed_title(name: &str, literal: Option<&str>, parsed: &str) -> String {
    if let Some(literal) = literal {
        let extra = title_key(literal, true).strip_prefix(&title_key(parsed, true)).map(str::to_string);
        if extra.is_some_and(|e| e.split_whitespace().all(|w| w.chars().all(|c| c.is_ascii_digit()))) {
            return literal.to_string();
        }
    }
    as_typed(name, parsed)
}

/// Après un renommage à la main, le dossier suit ce qui a CHANGÉ dans le nom : titre, année, saison. Le titre
/// d'origine reste (accents compris) tant qu'il se lit pareil : corriger la langue ou la qualité ne déplace rien.
fn with_manual_name(job: &LibrarySortJob) -> Cow<'_, LibrarySortJob> {
    if job.renamed_to.trim().is_empty() {
        return Cow::Borrowed(job);
    }
    // Même lecture des deux côtés : ce que l'analyse ignore dans un nom est ignoré dans l'ancien comme le nouveau.
    let read = |s: &str| clean_filename(format!("{s}.mkv"), Vec::new(), Vec::new());
    let name = bare_name(job.renamed_to.trim());
    let new = read(&name);
    let literal = literal_title(&name);
    // Titre inchangé : le texte saisi, ou son analyse, redonne celui d'origine. Sans année ni épisode pour le
    // délimiter, l'ancien titre passe par la même analyse, qui peut lui retirer des mots.
    let old = title_key(&job.title, true);
    let unchanged = literal.as_deref().is_some_and(|l| title_key(l, true) == old)
        || title_key(&new.title, true) == old
        || (literal.is_none()
            && title_key(&new.title, true) == title_key(&read(&job.title.replace(['/', '\\', ':'], " ")).title, true));

    let mut out = job.clone();
    if !unchanged && !title_key(&new.title, true).is_empty() {
        // Autre titre, autre œuvre : l'ancienne année ne la concerne plus.
        out.title = typed_title(&name, literal.as_deref(), &new.title);
        out.year = new.year;
    } else if !new.year.is_empty() {
        out.year = new.year;
    }
    if !new.season_episode.is_empty() {
        out.season_episode = new.season_episode;
    }
    Cow::Owned(out)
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
    Ok(destination_parts(&with_manual_name(job))?.map(|d| {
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
    let job = &*with_manual_name(job);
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
    let Some(rule) = cfg.resolve_rule(&job.profile) else {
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
        return Err(format!("aucun modèle de dossier pour « {} »", cfg.kind_name(&job.profile)));
    }

    let segments = render_segments_with_kind(
        &rule.template,
        &cfg.kind_name(&job.profile),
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

/// Destination prévue d'un fichier (aperçu des réglages : commande `preview_library_path`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PreviewPath {
    /// Dossier de destination (fusion avec les dossiers existants comprise).
    pub dir: PathBuf,
    /// `dir` + nom du fichier ; `None` si le nom est vide.
    pub path: Option<PathBuf>,
}

/// Où serait rangé le fichier `file_name` ? Ne touche pas au disque pour décider (hors lecture des dossiers à
/// fusionner), et passe par la MÊME fonction que le rangement réel (`destination_dir_resolved`) : l'aperçu ne peut
/// pas diverger du résultat, pour un type intégré comme pour un type personnalisé (`job.profile` = son id).
///
/// `Ok(None)` = aucun tri prévu ; `Err(raison)` = tri voulu mais impossible (le fichier resterait en place).
pub fn preview_path(job: &LibrarySortJob, file_name: &str) -> Result<Option<PreviewPath>, String> {
    Ok(destination_dir_resolved(job)?.map(|dir| {
        let name = file_name.trim();
        let path = if name.is_empty() { None } else { Some(dir.join(name)) };
        PreviewPath { dir, path }
    }))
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

// ── Écriture directe dans la bibliothèque ──────────────────────────────────

/// Fichier écrit DIRECTEMENT à sa place dans la bibliothèque : FFmpeg y crée son `.part`, renommé sur
/// place au succès. Évite la copie complète de fin d'encodage quand la bibliothèque est sur un autre
/// volume que le dossier de sortie.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Staging {
    /// Dossier de destination dans la bibliothèque.
    pub dir: PathBuf,
    /// Chemin final du fichier (`dir` + nom de la sortie).
    pub target: PathBuf,
    /// Dossiers créés pour l'occasion, du plus profond au moins profond : retirés s'ils restent vides.
    created: Vec<PathBuf>,
}

impl Staging {
    /// Même place dans la bibliothèque, sous un autre nom de fichier.
    pub fn with_target(&self, target: PathBuf) -> Self {
        Self { target, ..self.clone() }
    }

    /// Retire les dossiers créés par `stage` qui sont restés vides (échec, annulation, retour au dossier
    /// de sortie). Un dossier qui existait avant n'est jamais touché ; un dossier non vide arrête tout.
    pub fn prune_empty_dirs(&self) {
        prune_empty_dirs(&self.created);
    }

    /// Dossiers créés par `stage` (du plus profond au moins profond), pour un nettoyage fait ailleurs (annulation).
    pub fn created_dirs(&self) -> &[PathBuf] {
        &self.created
    }
}

/// Retire `dirs` (du plus profond au moins profond) tant qu'ils sont vides ; le premier non vide arrête tout.
/// Renvoie le nombre de dossiers retirés.
pub fn prune_empty_dirs(dirs: &[PathBuf]) -> usize {
    let mut removed = 0;
    for d in dirs {
        if std::fs::remove_dir(d).is_err() {
            break;
        }
        removed += 1;
    }
    removed
}

/// Chemin où l'encodage écrira directement dans la bibliothèque, sans rien créer (lecture seule : fusion
/// de variantes, existence du nom). Mêmes conditions que `stage`, qui s'appuie dessus : le contrôle
/// d'espace disque avant le lot vise ainsi le volume réellement écrit. `None` = dossier de sortie.
pub fn staging_target(job: &LibrarySortJob, output: &Path, source: &Path) -> Option<PathBuf> {
    if defers(job) {
        return None;
    }
    let dir = destination_dir_resolved(job).ok().flatten()?;
    let target = dir.join(output.file_name()?);
    if same_location(output, &target) || same_location(source, &target) || target.exists() {
        return None;
    }
    Some(target)
}

/// Validation « après » : le fichier est encodé dans le dossier de sortie, puis rangé ici après la validation de fin de
/// lot. Renvoie ce chemin final (lecture seule, ne crée rien), pour compter aussi ce volume dans l'espace disque. `None`
/// = pas de validation « après », tri désactivé ou impossible, ou destination identique à la sortie.
pub fn deferred_target(job: &LibrarySortJob, output: &Path) -> Option<PathBuf> {
    if !defers(job) {
        return None;
    }
    let dir = destination_dir_resolved(job).ok().flatten()?;
    let target = dir.join(output.file_name()?);
    if same_location(output, &target) {
        return None;
    }
    Some(target)
}

/// Faut-il écrire directement dans la bibliothèque ? Si oui, crée le dossier de destination et renvoie
/// où écrire. `None` = écriture classique dans le dossier de sortie (puis rangement éventuel en fin
/// d'encodage) : tri désactivé ou impossible, validation « après » (le fichier doit attendre dans le
/// dossier de sortie), nom déjà pris à destination (la politique `if_exists` s'appliquera en fin
/// d'encodage), destination identique à la sortie ou à la source, dossier impossible à créer.
pub fn stage(job: &LibrarySortJob, output: &Path, source: &Path) -> Option<Staging> {
    let target = staging_target(job, output, source)?;
    let dir = target.parent()?.to_path_buf();
    let created: Vec<PathBuf> = dir.ancestors().take_while(|a| !a.exists()).map(Path::to_path_buf).collect();
    std::fs::create_dir_all(&dir).ok()?;
    Some(Staging { dir, target, created })
}

/// Résultat du rangement d'un fichier écrit directement à sa place.
pub fn staged_result(name: &str, staging: &Staging) -> LibrarySortResult {
    LibrarySortResult {
        outcome: "moved".into(),
        dir: Some(staging.dir.to_string_lossy().into_owned()),
        target: Some(staging.target.to_string_lossy().into_owned()),
        message: format!("{name} : rangé dans {}.", staging.dir.display()),
    }
}

/// Le fichier écrit dans la bibliothèque ne doit finalement pas y rester (vérification en échec,
/// annulation pendant les contrôles…) : retour dans le dossier de sortie prévu, sous le nom prévu
/// (numéroté si ce nom a été pris entre-temps). Renvoie le chemin final.
pub fn unstage(staged: &Path, output: &Path) -> Result<PathBuf, String> {
    let dir = output.parent().ok_or_else(|| "dossier de sortie invalide".to_string())?;
    crate::services::source_action::move_into(staged, dir)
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
