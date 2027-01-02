//! Expressions régulières pré-compilées pour l'analyse de noms de fichiers

pub use regex::Regex;
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::sync::RwLock;
use regex::Regex as InnerRegex;

// ── Patterns saison/épisode ───────────────────────────────────────────────

/// S01E01 ou S01E01E02 (multi-épisodes)
pub static S_E: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)[Ss](\d{1,2})[\.\- ]?[Ee](\d{2,})").unwrap()
);
pub static S_E_MULTI: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)[Ss](\d{1,2})[\.\- ]?[Ee](\d{2,})[\.\- ]?[Ee](\d{2,})").unwrap()
);
/// Plage abrégée : « S01E01-03 » (le second nombre n'a pas de « E »).
pub static S_E_RANGE: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)[Ss](\d{1,2})[\.\- ]?[Ee](\d{2,})-(\d{2,3})\b").unwrap()
);
/// Épisode à un seul chiffre : « S1E5 ».
pub static S_E_SHORT: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bS(\d{1,2})[\s._-]?E(\d)\b").unwrap()
);
/// « Episode 5 » en toutes lettres. Jamais pour un film daté (« Star Wars Episode 4 1977 »).
pub static EPISODE_WORD: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\b[EÉ]pisode[\s._-]?(\d{1,4})\b").unwrap()
);
pub static NUM_X: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)(?:^|\s)(\d{1,2})[xX](\d{2,})").unwrap()
);
pub static SAISON_EP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\b(?:Saison|Season)[ ._]?(\d+)[ ._-]+(?:[EÉ]pisode|Ep)[ ._]?(\d+)\b").unwrap()
);
pub static E_LONG: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bE(\d{2,})\b").unwrap()
);
/// "EP1180", "EP 1180", "EP.1180", "EP-1180" — format anime/scan courant,
/// distinct de E_LONG car le "E" n'est pas immédiatement suivi d'un chiffre.
pub static EP_LONG: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bEP[\s._-]?(\d{2,4})\b").unwrap()
);
/// Format "S3 - 01" ou "S3 – 01" (saison sans padding + tiret + épisode)
/// Typique des releases anime fansub : "[Group] Show S3 - 01 [...]"
pub static S_DASH_EP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bS(\d{1,2})\s*[-–]\s*(\d{2,3})\b").unwrap()
);
/// Numéro isolé en fin de titre (ex: " - 12" pour l'épisode 12)
pub static EP_TRAIL: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)[-\s](\d{1,4})\s*$").unwrap()
);
pub static OVA_SPECIAL: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\s*[-–]?\s*\b(OVA|OAD|ONA)[\s._-]?(\d*)\b|\bSpecial[\s._-](\d+)\b").unwrap()
);

// ── Résolution ────────────────────────────────────────────────────────────

/// Mots-clés standards de résolution (insensible à la casse)
pub static RESOLUTION: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\b(4320p|8K|2160p|4K|UHD|1440p|1080[pi]|FHD|720p|HD|576[pi]|540p|480[pi]|SD|360p)\b").unwrap()
);
/// Dimensions numériques ex: 1920x1080
pub static RESOLUTION_NUM: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)(\d{3,4})x(\d{3,4})").unwrap()
);

// ── Sources vidéo ─────────────────────────────────────────────────────────
// IMPORTANT : SRC_WEB doit être testé EN DERNIER (score le plus bas) car
// "\bWEB\b" est très générique et pourrait consommer des titres contenant "Web".

pub static SRC_WEBDL: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bWEB[-\s]?DL\b").unwrap()     // Couvre WEB-DL et WEBDL
);
pub static SRC_WEBRIP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bWEB[-\s]?(?:DL)?Rip\b").unwrap()    // Couvre WEBRip, WEB-Rip et WEB-DLRip
);
pub static SRC_BLURAY: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bBlu[-\s]?Ray\b|\bBDMV\b|\bBD(?:25|50|66|100)\b").unwrap()    // BluRay, Blu-Ray, Blu Ray et disques complets
);
pub static SRC_BDRIP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bBD[-\s]?Rip\b").unwrap()
);
pub static SRC_BRRIP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bBR[-\s]?Rip\b").unwrap()
);
/// "BD" seul en tant que source (= BluRay) — Score faible, testé après
/// SRC_BDRIP/SRC_BLURAY pour éviter de tronquer "BDRip" ou de matcher
/// dans des tokens type "BDxxx". On exige des bornes espace/début/fin.
pub static SRC_BD: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)(?:^|[\s._\-\[\(])BD(?:[\s._\-\]\)]|$)").unwrap()
);
pub static SRC_HDTV: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bHDTV\b").unwrap()
);
pub static SRC_DVDRIP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bDVD[-\s]?Rip\b").unwrap()
);
pub static SRC_HDRIP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bHD[-\s]?Rip\b").unwrap()
);
/// "WEB" seul en tant que source — Score faible, testé en dernier dans detect_source.
/// On matche " WEB " ou "^WEB " ou " WEB$" pour éviter "Webmaster", "WEBDL", etc.
/// La crate `regex` de Rust ne supporte pas les lookahead/lookbehind, donc on
/// contrôle le contexte via des espaces/début-fin de chaîne.
pub static SRC_WEB: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)(?:^|\s)WEB(?:\s|$)").unwrap()
);

/// Remux : score 11 pour l'emporter sur BluRay (`Film.BluRay.REMUX` → « Remux »).
/// Pour obtenir « BluRay Remux », il suffit de changer `label` dans `BUILTIN_SOURCES`.
pub static SRC_REMUX: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\b(?:(?:BD|UHD|DVD|WEB)[-\s]?)?Remux\b").unwrap()
);

/// DCP (Digital Cinema Package, copie de cinéma) et DCPRip. Score 11 : plus précis
/// qu'un `WEB` ou `BluRay` présent dans le même nom.
pub static SRC_DCP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bDCP(?:[-.\s]?Rip)?\b").unwrap()
);

// Captations, diffusions et supports plus rares.
pub static SRC_UHDRIP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bUHD[-\s]?Rip\b").unwrap()
);
pub static SRC_HDTVRIP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bHDTV[-\s]?Rip\b").unwrap()
);
pub static SRC_UHDTV: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bUHDTV\b").unwrap()
);
pub static SRC_VODRIP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bVOD[-\s]?Rip\b").unwrap()
);
pub static SRC_WEBCAP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bWEB[-\s]?Cap\b").unwrap()
);
pub static SRC_TVRIP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bTV[-\s]?Rip\b").unwrap()
);
pub static SRC_PDTV: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bPDTV\b").unwrap()
);
pub static SRC_SATRIP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bSAT[-\s]?Rip\b").unwrap()
);
pub static SRC_HDDVD: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bHDDVD(?:[-\s]?Rip)?\b").unwrap()
);
pub static SRC_LASERDISC: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bLaserDisc\b|\bLD[-\s]?Rip\b").unwrap()
);
pub static SRC_VHSRIP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bVHS[-\s]?Rip\b").unwrap()
);
pub static SRC_SCR: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\b(?:DVD|BD|WEB)[-\s]?SCR(?:EENER)?\b").unwrap()
);
pub static SRC_TELECINE: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bTelecine\b|\bHD[-\s]?TC\b").unwrap()
);
pub static SRC_TELESYNC: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bTelesync\b|\bHD[-\s]?TS\b").unwrap()
);
pub static SRC_CAMRIP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bCAM[-\s]?Rip\b|\bHD[-\s]?CAM\b").unwrap()
);
/// « DVD », « DVD5 », « DVD9 » et « Screener » : mots courants, lus seulement dans la zone technique.
pub static SRC_DVD: Lazy<InnerRegex> = Lazy::new(|| tail_pattern("DVD[59]?"));
pub static SRC_SCREENER: Lazy<InnerRegex> = Lazy::new(|| tail_pattern("Screener"));

// ── Sources : table intégrée + sources personnalisées ─────────────────────
//
// Les regex `SRC_*` ci-dessus restent inchangées. `detect_source` /
// `strip_sources` / `has_source_hint` les combinent avec :
//   1. `BUILTIN_SOURCES` : table figée (libellé de sortie, priorité, alias
//      affichés en lecture seule, indice « année suivie de tags techniques ») ;
//   2. les alias ajoutés par l'utilisateur à une source intégrée ;
//   3. les sources personnalisées (libellé normalisé + alias).
// Sans `sources.json`, le comportement est celui d'origine (hors Remux).

/// Une source vidéo intégrée.
pub struct BuiltinSource {
    /// Forme normalisée en sortie.
    pub label: &'static str,
    /// Priorité : le score le plus haut gagne (à égalité, la première de la table).
    pub score: i32,
    /// Graphies reconnues, pour affichage dans l'UI (lecture seule).
    pub aliases: &'static [&'static str],
    /// `true` si la source, placée après l'année, signale un millésime de série
    /// (remplace les tests en dur de `looks_technical`).
    pub year_hint: bool,
    /// `true` : lue seulement dans la zone technique du nom (voir `take_tail_tags`).
    pub tail: bool,
    re: &'static Lazy<InnerRegex>,
}

/// Score des sources génériques (`WEB`, `BD`) : retirées en dernier.
const GENERIC_SOURCE_SCORE: i32 = 4;

/// Score des sources personnalisées : au-dessus des génériques (WEB/BD = 4),
/// sous WEB-DL/BluRay.
pub const CUSTOM_SOURCE_SCORE: i32 = 7;

/// Table intégrée, dans l'ordre historique de `strip_sources`.
pub static BUILTIN_SOURCES: &[BuiltinSource] = &[
    BuiltinSource { label: "Remux",  score: 11, aliases: &["REMUX", "BDRemux"],                       year_hint: false, tail: false, re: &SRC_REMUX },
    BuiltinSource { label: "DCP",    score: 11, aliases: &["DCP", "DCPRip", "DCP-Rip"],    year_hint: true,  tail: false, re: &SRC_DCP },
    BuiltinSource { label: "WEB-DL", score: 10, aliases: &["WEB-DL", "WEBDL", "WEB DL"],   year_hint: true,  tail: false, re: &SRC_WEBDL },
    BuiltinSource { label: "WEBRip", score: 9,  aliases: &["WEBRip", "WEB-Rip", "WEB-DLRip"],           year_hint: true,  tail: false, re: &SRC_WEBRIP },
    BuiltinSource { label: "BluRay", score: 10, aliases: &["BluRay", "Blu-Ray", "Blu Ray", "BDMV", "BD50"], year_hint: true,  tail: false, re: &SRC_BLURAY },
    BuiltinSource { label: "BDRip",  score: 8,  aliases: &["BDRip", "BD-Rip"],             year_hint: false, tail: false, re: &SRC_BDRIP },
    BuiltinSource { label: "BRRip",  score: 7,  aliases: &["BRRip", "BR-Rip"],             year_hint: false, tail: false, re: &SRC_BRRIP },
    BuiltinSource { label: "HDTV",   score: 6,  aliases: &["HDTV"],                        year_hint: false, tail: false, re: &SRC_HDTV },
    BuiltinSource { label: "DVDRip", score: 5,  aliases: &["DVDRip", "DVD-Rip"],           year_hint: false, tail: false, re: &SRC_DVDRIP },
    BuiltinSource { label: "HDRip",  score: 5,  aliases: &["HDRip", "HD-Rip"],             year_hint: false, tail: false, re: &SRC_HDRIP },
    BuiltinSource { label: "UHDRip", score: 8, aliases: &["UHDRip"], year_hint: true, tail: false, re: &SRC_UHDRIP },
    BuiltinSource { label: "HDTV", score: 6, aliases: &["HDTVRip"], year_hint: true, tail: false, re: &SRC_HDTVRIP },
    BuiltinSource { label: "UHDTV", score: 6, aliases: &["UHDTV"], year_hint: true, tail: false, re: &SRC_UHDTV },
    BuiltinSource { label: "VODRip", score: 6, aliases: &["VODRip"], year_hint: true, tail: false, re: &SRC_VODRIP },
    BuiltinSource { label: "WEBCap", score: 6, aliases: &["WEBCap"], year_hint: true, tail: false, re: &SRC_WEBCAP },
    BuiltinSource { label: "TVRip", score: 5, aliases: &["TVRip"], year_hint: true, tail: false, re: &SRC_TVRIP },
    BuiltinSource { label: "PDTV", score: 5, aliases: &["PDTV"], year_hint: true, tail: false, re: &SRC_PDTV },
    BuiltinSource { label: "SATRip", score: 5, aliases: &["SATRip"], year_hint: true, tail: false, re: &SRC_SATRIP },
    BuiltinSource { label: "HDDVD", score: 8, aliases: &["HDDVD"], year_hint: true, tail: false, re: &SRC_HDDVD },
    BuiltinSource { label: "LaserDisc", score: 5, aliases: &["LaserDisc", "LDRip"], year_hint: true, tail: false, re: &SRC_LASERDISC },
    BuiltinSource { label: "VHSRip", score: 5, aliases: &["VHSRip"], year_hint: true, tail: false, re: &SRC_VHSRIP },
    BuiltinSource { label: "Screener", score: 5, aliases: &["DVDSCR", "BDSCR", "WEBSCR"], year_hint: true, tail: false, re: &SRC_SCR },
    BuiltinSource { label: "Telecine", score: 5, aliases: &["Telecine", "HDTC"], year_hint: true, tail: false, re: &SRC_TELECINE },
    BuiltinSource { label: "Telesync", score: 5, aliases: &["Telesync", "HDTS"], year_hint: true, tail: false, re: &SRC_TELESYNC },
    BuiltinSource { label: "CAMRip", score: 5, aliases: &["CAMRip", "HDCAM"], year_hint: true, tail: false, re: &SRC_CAMRIP },
    // Zone technique seulement (voir `take_tail_tags`).
    BuiltinSource { label: "DVD", score: 5, aliases: &["DVD", "DVD5", "DVD9"], year_hint: true, tail: true, re: &SRC_DVD },
    BuiltinSource { label: "Screener", score: 5, aliases: &["Screener"], year_hint: true, tail: true, re: &SRC_SCREENER },
    // Génériques : toujours en dernier.
    BuiltinSource { label: "BluRay", score: 4,  aliases: &["BD"],                          year_hint: false, tail: false, re: &SRC_BD },
    BuiltinSource { label: "WEB",    score: 4,  aliases: &["WEB"],                         year_hint: true,  tail: false, re: &SRC_WEB },
];

/// Contenu éditable d'une source personnalisée (format de `sources.json`).
/// Le libellé est toujours reconnu ; `aliases` liste les graphies en plus.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct SourceDef {
    pub label: String,
    #[serde(default)]
    pub aliases: Vec<String>,
}

struct CompiledSource {
    def: SourceDef,
    /// Libellé + alias compilés.
    patterns: Vec<InnerRegex>,
}

struct ExtraAlias {
    name: String,
    pattern: InnerRegex,
}

static CUSTOM_SOURCES: Lazy<RwLock<Vec<CompiledSource>>> = Lazy::new(|| RwLock::new(Vec::new()));

/// Sources intégrées désactivées (clés = libellé en minuscules).
static DISABLED_SOURCES: Lazy<RwLock<HashSet<String>>> = Lazy::new(|| RwLock::new(HashSet::new()));

/// Alias ajoutés à des sources intégrées (clé = libellé en minuscules).
static EXTRA_ALIASES: Lazy<RwLock<BTreeMap<String, Vec<ExtraAlias>>>> =
    Lazy::new(|| RwLock::new(BTreeMap::new()));

pub const MAX_SOURCE_LABEL_LEN: usize = 20;
pub const MAX_SOURCE_ALIAS_LEN: usize = 30;

/// Nettoie et valide un libellé de source : lettres, chiffres, `-`, `+`, `.`
/// et espace, 20 caractères max. Ne vérifie pas les doublons.
pub fn normalize_source_label(raw: &str) -> Result<String, String> {
    let name = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() {
        return Err("Le libellé est vide.".into());
    }
    if name.chars().count() > MAX_SOURCE_LABEL_LEN {
        return Err(format!("Libellé trop long ({MAX_SOURCE_LABEL_LEN} caractères maximum)."));
    }
    if !name.chars().all(|c| c.is_alphanumeric() || matches!(c, '-' | '+' | '.' | ' ')) {
        return Err("Caractères autorisés : lettres, chiffres, « - », « + », « . » et espace.".into());
    }
    if !name.chars().any(|c| c.is_alphanumeric()) {
        return Err("Le libellé doit contenir au moins une lettre ou un chiffre.".into());
    }
    Ok(name)
}

/// Nettoie et valide un alias de source (mêmes règles que `normalize_tech_tag`).
pub fn normalize_source_alias(raw: &str) -> Result<String, String> {
    let name = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() {
        return Err("L'alias est vide.".into());
    }
    if name.chars().count() > MAX_SOURCE_ALIAS_LEN {
        return Err(format!("Alias trop long ({MAX_SOURCE_ALIAS_LEN} caractères maximum)."));
    }
    if name.chars().any(|c| c.is_control() || c == '/' || c == '\\') {
        return Err("Caractères non autorisés (contrôle, / ou \\).".into());
    }
    if !name.chars().any(|c| c.is_alphanumeric()) {
        return Err("L'alias doit contenir au moins une lettre ou un chiffre.".into());
    }
    Ok(name)
}

/// Clé de comparaison : minuscules, sans séparateurs (`WEB-HR` = `web hr` = `WEBHR`).
fn source_key(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_alphanumeric() || *c == '+')
        .flat_map(|c| c.to_lowercase())
        .collect()
}

/// Motif d'un libellé/alias : découpé sur `.` `_` `-` et espace, morceaux
/// rejoints par `[\s._-]*`. `WEB-HR` matche donc `WEB.HR`, `WEB HR` et `WEBHR` :
/// plusieurs graphies en entrée, un seul libellé en sortie. `\b` n'est posé que
/// là où l'alias commence / finit par un caractère de mot.
pub fn source_alias_pattern(alias: &str) -> Option<InnerRegex> {
    let is_word = |c: char| c.is_alphanumeric() || c == '_';
    let parts: Vec<&str> = alias
        .split(|c: char| c == '.' || c == '_' || c == '-' || c.is_whitespace())
        .filter(|p| !p.is_empty())
        .collect();
    if parts.is_empty() {
        return None;
    }
    let left  = if parts.first().and_then(|p| p.chars().next()).is_some_and(is_word)     { r"\b" } else { "" };
    let right = if parts.last().and_then(|p| p.chars().next_back()).is_some_and(is_word) { r"\b" } else { "" };
    let body = parts.iter().map(|p| regex::escape(p)).collect::<Vec<_>>().join(r"[\s._-]*");
    InnerRegex::new(&format!(r"(?i){left}{body}{right}")).ok()
}

fn key_in_builtin(key: &str) -> Option<String> {
    BUILTIN_SOURCES
        .iter()
        .find(|s| source_key(s.label) == key || s.aliases.iter().any(|a| source_key(a) == key))
        .map(|s| s.label.to_string())
}

fn key_in_defs(key: &str, defs: &[CompiledSource]) -> Option<String> {
    defs.iter()
        .find(|c| {
            source_key(&c.def.label) == key || c.def.aliases.iter().any(|a| source_key(a) == key)
        })
        .map(|c| c.def.label.clone())
}

/// Libellé de la source qui utilise déjà ce libellé/alias (comparaison sans
/// casse ni séparateurs), en ignorant `except` (la source en cours d'édition).
pub fn source_owner(name: &str, except: Option<&str>) -> Option<String> {
    let key = source_key(name);
    if key.is_empty() {
        return None;
    }
    let except = except.map(|e| e.trim().to_lowercase());
    let is_except = |label: &str| except.as_deref() == Some(label.to_lowercase().as_str());

    if let Some(l) = BUILTIN_SOURCES.iter().find(|s| {
        !is_except(s.label)
            && (source_key(s.label) == key || s.aliases.iter().any(|a| source_key(a) == key))
    }) {
        return Some(l.label.to_string());
    }
    {
        let custom = CUSTOM_SOURCES.read().unwrap_or_else(|e| e.into_inner());
        let others: Vec<&CompiledSource> =
            custom.iter().filter(|c| !is_except(&c.def.label)).collect();
        if let Some(c) = others.iter().find(|c| {
            source_key(&c.def.label) == key || c.def.aliases.iter().any(|a| source_key(a) == key)
        }) {
            return Some(c.def.label.clone());
        }
    }
    let extra = EXTRA_ALIASES.read().unwrap_or_else(|e| e.into_inner());
    for (label, list) in extra.iter() {
        if is_except(label) {
            continue;
        }
        if list.iter().any(|a| source_key(&a.name) == key) {
            return Some(
                BUILTIN_SOURCES
                    .iter()
                    .find(|s| s.label.to_lowercase() == *label)
                    .map(|s| s.label.to_string())
                    .unwrap_or_else(|| label.clone()),
            );
        }
    }
    None
}

/// `true` si `label` est un libellé de source intégrée (insensible à la casse).
pub fn is_builtin_source(label: &str) -> bool {
    BUILTIN_SOURCES.iter().any(|s| s.label.eq_ignore_ascii_case(label.trim()))
}

/// Sources personnalisées, dans l'ordre d'ajout.
pub fn custom_source_defs() -> Vec<SourceDef> {
    CUSTOM_SOURCES
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .map(|c| c.def.clone())
        .collect()
}

/// Remplace l'ensemble des sources personnalisées. Libellés/alias invalides,
/// en doublon entre eux ou avec la table intégrée : ignorés silencieusement.
pub fn set_custom_sources(defs: &[SourceDef]) {
    let mut out: Vec<CompiledSource> = Vec::new();
    for d in defs {
        let Ok(label) = normalize_source_label(&d.label) else { continue };
        let key = source_key(&label);
        if key_in_builtin(&key).is_some() || key_in_defs(&key, &out).is_some() {
            continue;
        }
        let mut seen = vec![key];
        let mut aliases: Vec<String> = Vec::new();
        for a in &d.aliases {
            let Ok(alias) = normalize_source_alias(a) else { continue };
            let k = source_key(&alias);
            if seen.contains(&k) || key_in_builtin(&k).is_some() || key_in_defs(&k, &out).is_some() {
                continue;
            }
            seen.push(k);
            aliases.push(alias);
        }
        let patterns: Vec<InnerRegex> = std::iter::once(&label)
            .chain(aliases.iter())
            .filter_map(|s| source_alias_pattern(s))
            .collect();
        if patterns.is_empty() {
            continue;
        }
        out.push(CompiledSource { def: SourceDef { label, aliases }, patterns });
    }
    *CUSTOM_SOURCES.write().unwrap_or_else(|e| e.into_inner()) = out;
}

/// Clés (libellés en minuscules) des sources intégrées désactivées, triées.
pub fn disabled_source_names() -> Vec<String> {
    let mut v: Vec<String> = DISABLED_SOURCES
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .cloned()
        .collect();
    v.sort();
    v
}

/// Remplace l'ensemble des sources intégrées désactivées. Les noms absents de
/// la table intégrée sont ignorés.
pub fn set_disabled_sources(names: &[String]) {
    let set: HashSet<String> = names
        .iter()
        .map(|n| n.trim().to_lowercase())
        .filter(|n| BUILTIN_SOURCES.iter().any(|s| s.label.to_lowercase() == *n))
        .collect();
    *DISABLED_SOURCES.write().unwrap_or_else(|e| e.into_inner()) = set;
}

/// Alias ajoutés aux sources intégrées (clé = libellé en minuscules).
pub fn extra_alias_map() -> BTreeMap<String, Vec<String>> {
    EXTRA_ALIASES
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .map(|(k, v)| (k.clone(), v.iter().map(|a| a.name.clone()).collect()))
        .collect()
}

/// Remplace l'ensemble des alias ajoutés aux sources intégrées. À appeler
/// APRÈS `set_custom_sources` : un alias déjà pris (intégré, personnalisé ou
/// doublon) est ignoré silencieusement, comme un libellé inconnu.
pub fn set_extra_aliases(map: &BTreeMap<String, Vec<String>>) {
    let mut out: BTreeMap<String, Vec<ExtraAlias>> = BTreeMap::new();
    let mut seen: HashSet<String> = HashSet::new();
    {
        let custom = CUSTOM_SOURCES.read().unwrap_or_else(|e| e.into_inner());
        for (label, list) in map {
            let lower = label.trim().to_lowercase();
            if !BUILTIN_SOURCES.iter().any(|s| s.label.to_lowercase() == lower) {
                continue;
            }
            for a in list {
                let Ok(name) = normalize_source_alias(a) else { continue };
                let k = source_key(&name);
                if seen.contains(&k) || key_in_builtin(&k).is_some() || key_in_defs(&k, &custom).is_some() {
                    continue;
                }
                let Some(pattern) = source_alias_pattern(&name) else { continue };
                seen.insert(k);
                out.entry(lower.clone()).or_default().push(ExtraAlias { name, pattern });
            }
        }
    }
    *EXTRA_ALIASES.write().unwrap_or_else(|e| e.into_inner()) = out;
}

fn builtin_hit(s: &BuiltinSource, text: &str, extra: &BTreeMap<String, Vec<ExtraAlias>>) -> bool {
    s.re.is_match(text)
        || extra
            .get(&s.label.to_lowercase())
            .is_some_and(|v| v.iter().any(|a| a.pattern.is_match(text)))
}

/// Détecte la meilleure source de `text` (score le plus haut ; à égalité, la
/// première de la table). Retourne le libellé normalisé, ou une chaîne vide.
pub fn detect_source(text: &str) -> String {
    let disabled = DISABLED_SOURCES.read().unwrap_or_else(|e| e.into_inner());
    let extra = EXTRA_ALIASES.read().unwrap_or_else(|e| e.into_inner());
    let mut best: (String, i32) = (String::new(), 0);
    for s in BUILTIN_SOURCES {
        if s.tail || s.score <= best.1 || disabled.contains(&s.label.to_lowercase()) {
            continue;
        }
        if builtin_hit(s, text, &extra) {
            best = (s.label.to_string(), s.score);
        }
    }
    for c in CUSTOM_SOURCES.read().unwrap_or_else(|e| e.into_inner()).iter() {
        if CUSTOM_SOURCE_SCORE > best.1 && c.patterns.iter().any(|r| r.is_match(text)) {
            best = (c.def.label.clone(), CUSTOM_SOURCE_SCORE);
        }
    }
    best.0
}

fn strip_builtin(
    out: &mut String,
    s: &BuiltinSource,
    disabled: &HashSet<String>,
    extra: &BTreeMap<String, Vec<ExtraAlias>>,
) {
    let key = s.label.to_lowercase();
    if s.tail || disabled.contains(&key) {
        return;
    }
    let next = s.re.replace_all(&*out, " ").into_owned();
    *out = next;
    if let Some(v) = extra.get(&key) {
        for a in v {
            let next = a.pattern.replace_all(&*out, " ").into_owned();
            *out = next;
        }
    }
}

/// Supprime les sources de `text`, en trois passes : intégrées non génériques
/// (score > 4), personnalisées, puis génériques (BD, WEB). L'ordre compte :
/// `WEB` ne doit jamais être retiré avant `WEB DL`.
pub fn strip_sources(text: &str) -> String {
    let disabled = DISABLED_SOURCES.read().unwrap_or_else(|e| e.into_inner());
    let extra = EXTRA_ALIASES.read().unwrap_or_else(|e| e.into_inner());
    let mut out = text.to_string();
    for s in BUILTIN_SOURCES.iter().filter(|s| s.score > GENERIC_SOURCE_SCORE) {
        strip_builtin(&mut out, s, &disabled, &extra);
    }
    for c in CUSTOM_SOURCES.read().unwrap_or_else(|e| e.into_inner()).iter() {
        for re in &c.patterns {
            let next = re.replace_all(&out, " ").into_owned();
            out = next;
        }
    }
    for s in BUILTIN_SOURCES.iter().filter(|s| s.score <= GENERIC_SOURCE_SCORE) {
        strip_builtin(&mut out, s, &disabled, &extra);
    }
    out
}

/// `true` si une source active avec `year_hint` matche `text` (sources
/// personnalisées incluses). Remplace les tests en dur de `looks_technical`.
pub fn has_source_hint(text: &str) -> bool {
    let disabled = DISABLED_SOURCES.read().unwrap_or_else(|e| e.into_inner());
    let extra = EXTRA_ALIASES.read().unwrap_or_else(|e| e.into_inner());
    if BUILTIN_SOURCES
        .iter()
        .any(|s| s.year_hint && !disabled.contains(&s.label.to_lowercase()) && builtin_hit(s, text, &extra))
    {
        return true;
    }
    CUSTOM_SOURCES
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .any(|c| c.patterns.iter().any(|r| r.is_match(text)))
}

// ── HDR ───────────────────────────────────────────────────────────────────

/// Regex de détection individuelle des tokens HDR.
///
/// Stratégie : on utilise `find_iter` pour collecter TOUS les tokens HDR
/// présents dans le nom de fichier, puis `normalize_hdr_tags` les combine
/// en un tag canonique unique (ex: ["DV", "HDR10"] → "DV HDR10").
///
/// Pourquoi pas une alternance combinée ?
/// Un seul `find` retourne le *premier* match — sur "DV HDR10" il renvoie
/// "DV" et s'arrête. `find_iter` collecte les deux indépendamment de leur
/// ordre dans la chaîne, ce qui gère aussi "HDR10 DV" ou "HLG DV".
///
/// Tokens reconnus (du plus spécifique au plus générique) :
///   HDR10+, HDR10, HLG, DV, DoVi, Dolby Vision, HDR, SDR
///
/// Le suffix `(?:[^A-Za-z0-9]|$)` empêche de matcher "HDR" dans "HDRip".
pub static HDR: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(
        r"(?i)\b(HDR10\+|HDR10Plus|HDR10P|HDR10|HLG|DV|DoVi|Dolby[\s.]?Vision|HDR|SDR)(?:[^A-Za-z0-9]|$)"
    ).unwrap()
);

/// Collecte tous les tokens HDR d'un nom de fichier et retourne un tag
/// canonique normalisé.
///
/// Exemples :
/// ```text
/// "DV HDR10"        → "DV HDR10"
/// "HDR10 DV"        → "DV HDR10"   (ordre normalisé : DV toujours en premier)
/// "Dolby Vision"    → "DV"
/// "DoVi HDR10+"     → "DV HDR10+"
/// "HLG"             → "HLG"
/// "HDR10"           → "HDR10"
/// "SDR"             → ""           (SDR = pas de tag)
/// ""                → ""
/// ```
pub fn normalize_hdr_tags(name: &str) -> String {
    // Collecte tous les tokens bruts trouvés par find_iter
    let raw_tags: Vec<String> = HDR
        .captures_iter(name)
        .filter_map(|cap| cap.get(1))
        .map(|m| m.as_str().to_string())
        .collect();

    if raw_tags.is_empty() {
        return String::new();
    }

    // Normalise chaque token vers une forme canonique
    let mut has_dv      = false;
    let mut has_hdr10p  = false;
    let mut has_hdr10   = false;
    let mut has_hlg     = false;
    let mut has_hdr     = false;
    // SDR et tokens inconnus sont ignorés (pas de tag dans le nom de sortie)

    for raw in &raw_tags {
        let up = raw.to_uppercase().replace([' ', '.'], "");
        match up.as_str() {
            "DV" | "DOVI" | "DOLBYVISION" => has_dv     = true,
            "HDR10+" | "HDR10PLUS" | "HDR10P" => has_hdr10p = true,
            "HDR10"                        => has_hdr10  = true,
            "HLG"                          => has_hlg    = true,
            "HDR"                          => has_hdr    = true,
            _                              => {}   // SDR ou inconnu → ignoré
        }
    }

    // Combinaisons canoniques — ordre : DV d'abord, puis le format de base
    match (has_dv, has_hdr10p, has_hdr10, has_hlg, has_hdr) {
        (true,  true,  _,     _,     _    ) => "DV HDR10+".to_string(),
        (true,  _,     true,  _,     _    ) => "DV HDR10".to_string(),
        (true,  _,     _,     true,  _    ) => "DV HLG".to_string(),
        (true,  _,     _,     _,     true ) => "DV HDR".to_string(),
        (true,  _,     _,     _,     _    ) => "DV".to_string(),
        (_,     true,  _,     _,     _    ) => "HDR10+".to_string(),
        (_,     _,     true,  _,     _    ) => "HDR10".to_string(),
        (_,     _,     _,     true,  _    ) => "HLG".to_string(),
        (_,     _,     _,     _,     true ) => "HDR".to_string(),
        _                                   => String::new(),
    }
}

// ── Édition spéciale ─────────────────────────────────────────────────────

pub static EDITION: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(
        concat!(
            r"(?i)\b(Extended(?:[.\s](?:Cut|Edition|Version))?",
            r"|Director(?:['’]s|s['’]?|')?(?:[.\s]Cut)?",
            r"|IMAX(?:[.\s](?:Enhanced|Edition))?",
            r"|Theatrical(?:[.\s](?:Cut|Edition|Version))?",
            r"|Unrated(?:[.\s](?:Cut|Edition|Version))?",
            r"|REMASTERED(?:[.\s]Edition)?",
            r"|Criterion(?:[.\s](?:Collection|Edition))?",
            r"|Anniversary(?:[.\s]Edition)?",
            r"|Ultimate[.\s](?:Cut|Edition)",
            r"|(?:Special|Deluxe|Collector(?:['’]?s)?)[.\s]Edition",
            r"|Open[.\s]Matte|Version[.\s](?:Longue|Restaur[ée]e)",
            r"|Uncensored|Non[.\s-]Censur[ée]e?)\b",
        )
    ).unwrap()
);

/// Éditions qui sont aussi des mots de titre (« Uncut Gems », « The Final Cut ») :
/// lues seulement dans la zone technique.
static TAIL_EDITION: Lazy<InnerRegex> = Lazy::new(||
    tail_pattern(r"Uncut|Final[\s._]Cut|Redux|Restored")
);
/// Relief, avec sa disposition éventuelle (« 3D.Half-SBS », « HSBS », « HOU »).
static TAIL_3D: Lazy<InnerRegex> = Lazy::new(||
    tail_pattern(r"3D(?:[\s._-]?(?:H(?:alf)?[\s._-]?|Full[\s._-]?)?(?:SBS|OU|TAB))?|H(?:alf)?-?SBS|H(?:alf)?-?OU")
);

// ── Zone technique ───────────────────────────────────────────────────────
//
// Partie du nom qui suit l'année du film ou la résolution. Un titre n'y figure
// jamais : des mots courants (« Complete », « Paramount », « Uncut »…) peuvent
// donc y être lus comme des tags sans risque pour le titre.

/// Motif d'un tag de zone technique. Jamais juste après un tiret : ce serait le
/// groupe de release (« x264-STARZ »).
fn tail_pattern(body: &str) -> InnerRegex {
    InnerRegex::new(&format!(r"(?i)(^|[\s._\[(])({body})($|[\s._\])-])")).unwrap()
}

/// Ce que la zone technique a donné.
#[derive(Default, Debug)]
pub struct TailTags {
    pub source: String,
    pub provider: String,
    pub edition: String,
}

/// Lit puis retire de `tail` (zone technique seulement) les sources, plateformes,
/// éditions et tags réservés à cette zone. Les éléments désactivés restent.
pub fn take_tail_tags(tail: &str) -> (String, TailTags) {
    let mut out = tail.to_string();
    let mut found = TailTags::default();
    let strip = |text: &str, re: &InnerRegex| re.replace_all(text, "${1} ${3}").into_owned();

    // Une source plus précise (DVDRip, Remux…) l'emporte sur « DVD ».
    if detect_source(&out.replace(['.', '_'], " ")).is_empty() {
        let disabled = DISABLED_SOURCES.read().unwrap_or_else(|e| e.into_inner());
        for s in BUILTIN_SOURCES.iter().filter(|s| s.tail && !disabled.contains(&s.label.to_lowercase())) {
            if s.re.is_match(&out) {
                found.source = s.label.to_string();
                out = strip(&out, s.re);
                break;
            }
        }
    }
    {
        let disabled = DISABLED_PROVIDERS.read().unwrap_or_else(|e| e.into_inner());
        for (name, re) in TAIL_PROVIDER_NAMES.iter().zip(TAIL_PROVIDERS.iter()) {
            if !disabled.contains(&name.to_lowercase()) && re.is_match(&out) {
                if found.provider.is_empty() {
                    found.provider = name.to_string();
                }
                out = strip(&out, re);
            }
        }
    }
    let mut editions: Vec<String> = Vec::new();
    if let Some(c) = TAIL_EDITION.captures(&out) {
        editions.push(c[2].replace(['.', '_'], " "));
        out = strip(&out, &TAIL_EDITION);
    }
    if TAIL_3D.is_match(&out) {
        editions.push("3D".into());
        out = strip(&out, &TAIL_3D);
    }
    found.edition = editions.join(" ");
    {
        let disabled = DISABLED_TECH_TAGS.read().unwrap_or_else(|e| e.into_inner());
        for (name, re) in TAIL_TECH_TAG_NAMES.iter().zip(TAIL_TECH_TAGS.iter()) {
            if !disabled.contains(&name.to_lowercase()) {
                out = strip(&out, re);
            }
        }
    }
    (out, found)
}

/// Plateformes lues seulement dans la zone technique (noms courants ou récents).
pub const TAIL_PROVIDER_NAMES: &[&str] = &[
    "HBO", "NETFLIX", "CRUNCHYROLL", "DISNEY+", "APPLETV", "PARAMOUNT+", "PARAMOUNT",
    "CANAL+", "CANALPLUS", "MYCANAL", "OCS", "SALTO", "TF1", "6PLAY", "FRTV", "MUBI",
    "BBC", "ITV", "STARZ", "STZ", "SYFY", "ROKU", "TUBI", "SKST", "RKTN",
    "VIKI", "IQIYI", "WETV", "KOCOWA", "BILIBILI", "BILI", "FUNI", "KNPY", "U-NEXT",
];
static TAIL_PROVIDERS: Lazy<Vec<InnerRegex>> = Lazy::new(||
    TAIL_PROVIDER_NAMES.iter().map(|n| tail_pattern(&regex::escape(n))).collect()
);

/// Mentions de version qui sont aussi des mots de titre.
pub const TAIL_TECH_TAG_NAMES: &[&str] = &["COMPLETE", "INTEGRALE", "CUSTOM", "SUBBED", "DUBBED"];
static TAIL_TECH_TAGS: Lazy<Vec<InnerRegex>> = Lazy::new(||
    TAIL_TECH_TAG_NAMES.iter().map(|n| tail_pattern(n)).collect()
);

/// `true` si ce tag n'est retiré que dans la zone technique : l'utilisateur peut
/// alors l'ajouter aux siens pour le retirer partout.
pub fn is_tail_tech_tag(name: &str) -> bool {
    TAIL_TECH_TAG_NAMES.iter().any(|t| t.eq_ignore_ascii_case(name))
}
/// Même chose pour une plateforme.
pub fn is_tail_provider(name: &str) -> bool {
    TAIL_PROVIDER_NAMES.iter().any(|t| t.eq_ignore_ascii_case(name))
}

// ── Année ────────────────────────────────────────────────────────────────
// FIX : couverture étendue jusqu'à 2099 (au lieu de 2029 dans l'original)
// Exige des word-boundaries pour éviter de matcher dans 1920x1080 etc.
/// Année de production/sortie — word-boundary simple.
/// La logique film/série est gérée dans filename.rs.
pub static YEAR: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"\b(19[0-9]{2}|20[0-9]{2})\b").unwrap()
);

/// Année entre parenthèses — signal fort que c'est un film.
pub static YEAR_PAREN: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"\((19[0-9]{2}|20[0-9]{2})\)").unwrap()
);

// ── Fournisseurs de streaming ─────────────────────────────────────────────

/// Identifiants connus des plateformes de streaming (sigles)
#[allow(dead_code)]
pub static PROVIDER: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(
        r"(?i)\b(ADN|WKN|AMZN|NF|CR|DSNP|DNSP|HMAX|PCOK|ATVP|SHO|STAN|BCORE|HULU|PMTP|TVNZ|CRAV|TVING|WOWOW|ABEMA|HIDIVE|DRTV|RTBF|ARTE)\b"
    ).unwrap()
);

// ── Providers personnalisés (ajoutés / désactivés depuis l'UI) ────────────
//
// `PROVIDER` (ci-dessus) reste la regex historique, figée, utilisée telle
// quelle par les tests et par tout code externe qui l'importerait encore.
// Le pipeline de nettoyage (`filename.rs`) passe désormais par
// `detect_provider` / `strip_providers`, qui combinent :
//   1. `BUILTIN_PROVIDER_NAMES` : les mêmes sigles que `PROVIDER`, mais un
//      par un (pour permettre la désactivation individuelle) ;
//   2. `CUSTOM_PROVIDERS`       : sigles ajoutés par l'utilisateur.
// Comportement par défaut (aucun fichier `providers.json`) : strictement
// identique à l'ancien comportement, tous les sigles intégrés actifs.

/// Sigles intégrés, dans le même ordre que l'alternance de `PROVIDER`.
pub const BUILTIN_PROVIDER_NAMES: &[&str] = &[
    "ADN", "WKN", "AMZN", "NF", "CR", "DSNP", "DNSP", "HMAX", "PCOK", "ATVP",
    "SHO", "STAN", "BCORE", "HULU", "PMTP", "TVNZ", "CRAV", "TVING", "WOWOW",
    "ABEMA", "HIDIVE", "DRTV", "RTBF", "ARTE",
];

/// Regex individuelles des sigles intégrés, un par un (index aligné avec
/// `BUILTIN_PROVIDER_NAMES`), pour pouvoir désactiver un sigle à la fois.
pub static PROVIDER_TAGS: Lazy<Vec<InnerRegex>> = Lazy::new(|| {
    BUILTIN_PROVIDER_NAMES
        .iter()
        .map(|tag| InnerRegex::new(&format!(r"(?i)\b{}\b", regex::escape(tag))).unwrap())
        .collect()
});

/// Longueur maximale (en caractères) d'un sigle de provider personnalisé.
pub const MAX_CUSTOM_PROVIDER_LEN: usize = 15;

struct CustomProvider {
    name: String,
    pattern: InnerRegex,
}

static CUSTOM_PROVIDERS: Lazy<RwLock<Vec<CustomProvider>>> = Lazy::new(|| RwLock::new(Vec::new()));

/// Sigles intégrés désactivés par l'utilisateur (clés en minuscules).
static DISABLED_PROVIDERS: Lazy<RwLock<HashSet<String>>> = Lazy::new(|| RwLock::new(HashSet::new()));

/// Nettoie et valide un sigle de provider saisi par l'utilisateur.
///
/// - espaces de bord retirés ;
/// - refuse : vide, trop long, espaces internes, caractères non
///   alphanumériques (hors `-` et `+`, utiles pour des sigles type
///   `MAX+` ou `DISNEY-STAR`).
pub fn normalize_provider(raw: &str) -> Result<String, String> {
    let name = raw.trim().to_string();
    if name.is_empty() {
        return Err("Le provider est vide.".into());
    }
    if name.chars().count() > MAX_CUSTOM_PROVIDER_LEN {
        return Err(format!("Provider trop long ({MAX_CUSTOM_PROVIDER_LEN} caractères maximum)."));
    }
    if name.chars().any(char::is_whitespace) {
        return Err("Le sigle ne doit pas contenir d'espace.".into());
    }
    if !name.chars().all(|c| c.is_alphanumeric() || c == '-' || c == '+') {
        return Err("Caractères autorisés : lettres, chiffres, « - » et « + ».".into());
    }
    if !name.chars().any(|c| c.is_alphanumeric()) {
        return Err("Le provider doit contenir au moins une lettre ou un chiffre.".into());
    }
    Ok(name)
}

/// `true` si `name` existe déjà (insensible à la casse) dans la liste
/// intégrée ou parmi les providers personnalisés.
pub fn is_provider_known(name: &str) -> bool {
    (is_builtin_provider(name) && !is_tail_provider(name))
        || custom_provider_names().iter().any(|t| t.to_lowercase() == name.to_lowercase())
}

/// `true` si `name` fait partie de la liste intégrée (insensible à la casse).
pub fn is_builtin_provider(name: &str) -> bool {
    BUILTIN_PROVIDER_NAMES.iter().any(|t| t.eq_ignore_ascii_case(name)) || is_tail_provider(name)
}

fn custom_provider_pattern(name: &str) -> Option<InnerRegex> {
    if name.is_empty() {
        return None;
    }
    InnerRegex::new(&format!(r"(?i)\b{}\b", regex::escape(name))).ok()
}

/// Noms des providers personnalisés, dans l'ordre d'ajout.
pub fn custom_provider_names() -> Vec<String> {
    CUSTOM_PROVIDERS
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .map(|t| t.name.clone())
        .collect()
}

/// Remplace l'ensemble des providers personnalisés. Les entrées invalides ou
/// en doublon (y compris avec la liste intégrée) sont ignorées silencieusement.
pub fn set_custom_providers(names: &[String]) {
    let mut out: Vec<CustomProvider> = Vec::new();
    for raw in names {
        let Ok(name) = normalize_provider(raw) else { continue };
        let lower = name.to_lowercase();
        let dup = (is_builtin_provider(&name) && !is_tail_provider(&name))
            || out.iter().any(|t| t.name.to_lowercase() == lower);
        if dup { continue; }
        let Some(pattern) = custom_provider_pattern(&name) else { continue };
        out.push(CustomProvider { name, pattern });
    }
    *CUSTOM_PROVIDERS.write().unwrap_or_else(|e| e.into_inner()) = out;
}

/// Clés (minuscules) des sigles intégrés désactivés, triées.
pub fn disabled_provider_names() -> Vec<String> {
    let mut v: Vec<String> = DISABLED_PROVIDERS
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .cloned()
        .collect();
    v.sort();
    v
}

/// Remplace l'ensemble des sigles intégrés désactivés. Les noms absents de
/// la liste intégrée sont ignorés.
pub fn set_disabled_providers(names: &[String]) {
    let set: HashSet<String> = names
        .iter()
        .map(|n| n.trim().to_lowercase())
        .filter(|n| is_builtin_provider(n))
        .collect();
    *DISABLED_PROVIDERS.write().unwrap_or_else(|e| e.into_inner()) = set;
}

/// Détecte le premier provider reconnu dans `text` (sigles intégrés actifs
/// d'abord, dans l'ordre historique, puis providers personnalisés).
/// Retourne le sigle en majuscules, ou une chaîne vide si aucun ne matche.
pub fn detect_provider(text: &str) -> String {
    {
        let disabled = DISABLED_PROVIDERS.read().unwrap_or_else(|e| e.into_inner());
        for (name, re) in BUILTIN_PROVIDER_NAMES.iter().zip(PROVIDER_TAGS.iter()) {
            if !disabled.is_empty() && disabled.contains(&name.to_lowercase()) {
                continue;
            }
            if re.is_match(text) {
                return name.to_uppercase();
            }
        }
    }
    let custom = CUSTOM_PROVIDERS.read().unwrap_or_else(|e| e.into_inner());
    for p in custom.iter() {
        if p.pattern.is_match(text) {
            return p.name.to_uppercase();
        }
    }
    String::new()
}

/// Supprime les providers de `text` : d'abord les sigles intégrés encore
/// actifs, puis les providers personnalisés. Point d'entrée unique utilisé
/// par le pipeline de `clean_filename`.
pub fn strip_providers(text: &str) -> String {
    let mut out = text.to_string();
    {
        let disabled = DISABLED_PROVIDERS.read().unwrap_or_else(|e| e.into_inner());
        for (name, re) in BUILTIN_PROVIDER_NAMES.iter().zip(PROVIDER_TAGS.iter()) {
            if !disabled.is_empty() && disabled.contains(&name.to_lowercase()) {
                continue;
            }
            out = re.replace_all(&out, " ").to_string();
        }
    }
    let custom = CUSTOM_PROVIDERS.read().unwrap_or_else(|e| e.into_inner());
    for p in custom.iter() {
        out = p.pattern.replace_all(&out, " ").to_string();
    }
    out
}

// ── Codecs audio ─────────────────────────────────────────────────────────

/// AAC avec éventuellement canal (ex: AAC 2.0, AAC5.1)
pub static AUDIO_CODEC_NUM: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bAAC[\s._]?\d+(?:[.\s]\d+)?").unwrap()
);
/// Dolby Digital (DD/DDP/DD+) avec éventuel canal
pub static AUDIO_DD: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bDDP?[\s._]?\d+(?:[.\s]\d+)?|\bDDP?\+").unwrap()
);
/// DTS et ses variantes (DTS-HD, DTS-MA, DTS:X)
pub static AUDIO_DTS: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bDTS(?:[-:\s]?(?:HD|MA|X))?(?:[-\s](?:HRA|HR))?\b").unwrap()
);

/// Codec audio COMPLET + canaux éventuels, à retirer AVANT la détection
/// d'épisode (sinon "AC3 5 1" ou "E-AC-3" laissent un chiffre en fin de nom
/// que EP_TRAIL prend pour un épisode).
/// Les points sont déjà devenus des espaces à ce stade ("5.1" → "5 1").
/// FLAC/OPUS/MP2/MP3 ne sont retirés ici qu'avec des canaux (« Opus » peut
/// être un titre de film) ; sans canaux, TECH_TAGS s'en charge plus tard.
pub static AUDIO_FULL: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(concat!(
        r"(?i)\b(?:HE-?AAC|AAC|ACC|E-?AC-?3|EAC3|AC-?3|TrueHD",
        r"|DTS(?:-?HD)?(?:[ -]?(?:MA|HRA|HR))?(?:-?X)?)\b",
        r"(?:[ ._]?Atmos\b)?(?:[ ._]?[1-9][ ._][0-9]\b)?",
        r"|\b(?:FLAC|OPUS|MP[23]|L?PCM|AC-?4)[ ._]?[1-9][ ._][0-9]\b",
        r"|\bDDP?A?\+?[ ._]?[1-9][ ._][0-9]\b",
        r"|\bDDP?\+",
    )).unwrap()
);

/// « HDLight » / « HD-Light » / « HD.Light » : modificateur de release, pas
/// une résolution. À retirer avant RESOLUTION (sinon `\bHD\b` → 720P).
pub static HDLIGHT: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bHD[ ._-]?Light\b").unwrap()
);

/// Versions allégées : le mot « Light » part, la source ou la résolution reste (« 4KLight » → « 4K »).
pub static LIGHT_SUFFIX: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\b(4K|UHD|WEB|BluRay)[._-]?Light\b").unwrap()
);
/// « mHD » / « microHD » : casse exacte pour mHD, trop court sinon.
pub static MINI_HD: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"\b(?:mHD|(?i:microHD))\b").unwrap()
);

/// Numéro d'épisode en fin de nom précédé d'un tiret explicite (" - 12").
/// Seule forme acceptée pour un épisode trailing quand le fichier ressemble
/// à un film (année détectée).
pub static EP_TRAIL_DASH: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\s[-–]\s*(\d{1,3})\s*$").unwrap()
);

/// Numéro d'épisode encadré de tirets, suivi du titre de l'épisode
/// (format fansub : "Show - 01 - Welcome, Commoner"). Version optionnelle "01v2".
pub static EP_MID_DASH: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\s[-–]\s+(\d{1,3})(?:v\d)?\s+[-–]\s+\S").unwrap()
);

// ── H.264 / H.265 — espaces parasites ────────────────────────────────────

pub static H264_SPACE: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bH\s+264\b").unwrap()
);
pub static H265_SPACE: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bH\s+265\b").unwrap()
);

// ── Nettoyage titre ───────────────────────────────────────────────────────

/// Suppression contenu entre crochets/parenthèses (non-greedy pour éviter
/// de supprimer deux groupes distincts en un seul match).
pub static BRACKETS: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"[\[\(][^\]\)]*?[\]\)]").unwrap()
);
/// Groupe de release en fin de nom (ex: " - SubsPlease" ou " -RARBG")
/// Groupe de release classique en fin de nom : " - SubsPlease" ou " -RARBG"
pub static TRAIL_GROUP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\s*-\s*([A-Za-z0-9][A-Za-z0-9_.]{2,})\s*$").unwrap()
);
/// Groupe de release collé à un tag codec connu en fin de nom.
/// Exemples : "x264-Tsundere-Raws", "x265-SubsPlease", "HEVC-Judas"
///
/// Ancré sur une liste de codecs explicites pour éviter de matcher des
/// titres composés légitimes comme "Spider-Man" ou "Man-Thing".
/// Le pattern antérieur `[A-Za-z0-9]+-…` était trop large : tout token
/// alphanumérique suivi d'un tiret pouvait consommer la fin d'un titre.
pub static TRAIL_GROUP_STUCK: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(
        r"(?i)\b(?:x264|x265|H264|H265|HEVC|AVC|AV1|XviD|DivX|VP9|VC-1)-([A-Za-z][A-Za-z0-9_.-]{2,})\s*$"
    ).unwrap()
);
/// Tirets/tirets cadratins résiduels en fin de chaîne
pub static TRAIL_DASH: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"\s*[-–]+\s*$").unwrap()
);
/// Espaces multiples consécutifs
pub static MULTI_SP: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"\s{2,}").unwrap()
);
/// Présence du tag MULTI dans le nom original
pub static MULTI_TAG: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\bMULTI\b").unwrap()
);
/// Contexte OVA/Spécial pour ne pas confondre un numéro d'épisode trailing
pub static OVA_CONTEXT: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"(?i)\b(Special|OVA|OAD|ONA)\s+\d{1,4}\s*$").unwrap()
);
/// Apostrophes typographiques normalisées
pub static APOSTROPHE: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new("['\u{2018}\u{2019}`\u{00B4}]").unwrap()
);
/// Caractères interdits dans les noms de fichiers Windows
pub static INVALID_CHARS: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r#"[<>:"/\\|?*\x00-\x1F]"#).unwrap()
);

// ── Progression ffmpeg (progress pipe) ───────────────────────────────────

/// Numéro de frame courant dans la sortie progress de ffmpeg (`frame=<n>`)
pub static FFMPEG_FRAME: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"^frame=(\d+)$").unwrap()
);

/// Temps de sortie en microsecondes (`out_time_us=<n>`)
pub static FFMPEG_OUT_TIME: Lazy<InnerRegex> = Lazy::new(||
    InnerRegex::new(r"^out_time_us=(\d+)$").unwrap()
);

// ── Tags techniques à supprimer ───────────────────────────────────────────
// FIX : les doublons (sources, providers) ont été retirés — ils sont déjà
// gérés par leurs propres regex. Cela évite des suppressions prématurées.

/// Liste intégrée des tags techniques à supprimer du titre.
///
/// Comportement historique inchangé : tous ces tags sont actifs par défaut.
/// Depuis l'UI, l'utilisateur peut en désactiver certains (`set_disabled_tech_tags`)
/// et en ajouter d'autres (`set_custom_tech_tags`).
pub const BUILTIN_TECH_TAG_NAMES: &[&str] = &[
    // Langue / multi
    "MULTI", "MULTi", "MULTi4", "MULTi9", "Multi4", "Multi9",
    "VOSTFR", "VOSTKR", "VOSTCH", "VFF", "VFQ", "FRENCH", "TRUEFRENCH",
    "SUBFRENCH", "SUBFR", "VOSTA", "VOST", "FASTSUB", "SUBFORCED", "Dual Audio", "Dual-Audio", "VO", "VF", "VF2", "VFi",
    // Codecs vidéo
    "x264", "x265", "H265", "H264", "H.264", "H.265",
    "HEVC", "AVC", "AV1", "VP9", "VC-1", "XviD", "DivX",
    "H 264", "H 265", "x266", "H266", "H.266", "H 266", "VVC", "VC1", "MPEG2", "MPEG-2",
    // Profondeur colorimétrique
    "10BIT", "10bit", "10bits", "8bit", "12bit", "12bits", "Hi10P",
    // Codecs audio
    "E-AC-3", "EAC3", "TrueHD", "Atmos", "Dolby Atmos", "Dolby",
    "FLAC", "LPCM", "PCM", "AC4", "AC-4", "OPUS", "MP3", "MP2", "AC3", "AAC",
    // Canaux audio (isolés après suppression des codecs)
    "5 1", "7 1", "2 0",
    // Méta release
    "REPACK", "REPACK2", "PROPER", "PROPER2", "READNFO", "NFOFIX", "DIRFIX", "60fps", "HFR", "RERIP", "REMUX", "INTERNAL",
    "FANSUB",
    // NOTE : "END" et "Special" intentionnellement absents —
    // ce sont des mots communs présents dans des titres légitimes
    // ("The End", "Special Ops", etc.). "Special" est géré par
    // OVA_SPECIAL (avec numéro) et OVA_CONTEXT. "END" était un
    // artefact d'une ancienne liste de groupes release.
    // SDR (HDR géré séparément)
    "SDR",
];

/// Tags intégrés compilés, dans le même ordre que `BUILTIN_TECH_TAG_NAMES`
/// (l'index `i` de l'un correspond à l'index `i` de l'autre).
pub static TECH_TAGS: Lazy<Vec<InnerRegex>> = Lazy::new(|| {
    BUILTIN_TECH_TAG_NAMES
        .iter()
        .map(|tag| InnerRegex::new(&format!(r"(?i)\b{}\b", regex::escape(tag))).unwrap())
        .collect()
});

// ── Tags techniques personnalisés (ajoutés / désactivés depuis l'UI) ──────

/// Longueur maximale (en caractères) d'un tag technique personnalisé.
pub const MAX_CUSTOM_TECH_TAG_LEN: usize = 40;

struct CustomTechTag {
    name: String,
    pattern: InnerRegex,
}

static CUSTOM_TECH_TAGS: Lazy<RwLock<Vec<CustomTechTag>>> = Lazy::new(|| RwLock::new(Vec::new()));

/// Tags de langue personnalisés (mapping éditable, cf. `naming::lang_tags`) à
/// retirer aussi du titre. Alimenté par `set_lang_tag_strip` ; ne contient que
/// les tags qui diffèrent du mapping par défaut (les tags par défaut comme
/// SPA ou ITA ne sont volontairement pas retirés : ce sont aussi des mots).
static LANG_TAG_STRIP: Lazy<RwLock<Vec<InnerRegex>>> = Lazy::new(|| RwLock::new(Vec::new()));

/// Remplace la liste des tags de langue personnalisés à retirer du titre.
pub fn set_lang_tag_strip(tags: &[String]) {
    let out: Vec<InnerRegex> = tags
        .iter()
        .filter_map(|t| custom_tech_tag_pattern(t))
        .collect();
    *LANG_TAG_STRIP.write().unwrap_or_else(|e| e.into_inner()) = out;
}

/// Tags intégrés désactivés par l'utilisateur (clés en minuscules).
static DISABLED_TECH_TAGS: Lazy<RwLock<HashSet<String>>> = Lazy::new(|| RwLock::new(HashSet::new()));

/// Nettoie et valide un tag technique saisi par l'utilisateur.
///
/// - espaces de bord retirés, espaces internes réduits à un seul ;
/// - refuse : vide, trop long, caractères de contrôle, `/` `\` ;
/// - refuse une saisie sans aucun caractère alphanumérique.
///
/// Ne vérifie PAS les doublons (voir [`is_tech_tag_known`]).
pub fn normalize_tech_tag(raw: &str) -> Result<String, String> {
    let name = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if name.is_empty() {
        return Err("Le tag est vide.".into());
    }
    if name.chars().count() > MAX_CUSTOM_TECH_TAG_LEN {
        return Err(format!("Tag trop long ({MAX_CUSTOM_TECH_TAG_LEN} caractères maximum)."));
    }
    if name.chars().any(|c| c.is_control() || c == '/' || c == '\\') {
        return Err("Caractères non autorisés (contrôle, / ou \\).".into());
    }
    if !name.chars().any(|c| c.is_alphanumeric()) {
        return Err("Le tag doit contenir au moins une lettre ou un chiffre.".into());
    }
    Ok(name)
}

/// `true` si `name` existe déjà (insensible à la casse) dans la liste
/// intégrée ou parmi les tags personnalisés.
pub fn is_tech_tag_known(name: &str) -> bool {
    (is_builtin_tech_tag(name) && !is_tail_tech_tag(name))
        || custom_tech_tag_names().iter().any(|t| t.to_lowercase() == name.to_lowercase())
}

/// `true` si `name` fait partie de la liste intégrée (insensible à la casse).
pub fn is_builtin_tech_tag(name: &str) -> bool {
    BUILTIN_TECH_TAG_NAMES.iter().any(|t| t.eq_ignore_ascii_case(name)) || is_tail_tech_tag(name)
}

/// Compile le motif d'un tag personnalisé.
///
/// - `\b` n'est posé que du côté où le tag commence / finit par un caractère
///   de mot (sinon un tag comme `+HDR` ou `[HD]` ne matcherait jamais) ;
/// - `.`, `_` et espace internes sont interchangeables : le nom de fichier a
///   déjà vu ses `.` et `_` remplacés par des espaces au moment du nettoyage.
fn custom_tech_tag_pattern(name: &str) -> Option<InnerRegex> {
    let is_word = |c: char| c.is_alphanumeric() || c == '_';
    let body = name
        .split([' ', '.', '_'])
        .filter(|part| !part.is_empty())
        .map(regex::escape)
        .collect::<Vec<_>>()
        .join(r"[\s._]+");
    if body.is_empty() {
        return None;
    }
    let left  = if name.chars().next().is_some_and(is_word)      { r"\b" } else { "" };
    let right = if name.chars().next_back().is_some_and(is_word) { r"\b" } else { "" };
    InnerRegex::new(&format!(r"(?i){left}{body}{right}")).ok()
}

/// Noms des tags personnalisés, dans l'ordre d'ajout.
pub fn custom_tech_tag_names() -> Vec<String> {
    CUSTOM_TECH_TAGS
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .map(|t| t.name.clone())
        .collect()
}

/// Remplace l'ensemble des tags personnalisés. Les entrées invalides ou en
/// doublon (y compris avec la liste intégrée) sont ignorées silencieusement.
pub fn set_custom_tech_tags(names: &[String]) {
    let mut out: Vec<CustomTechTag> = Vec::new();
    for raw in names {
        let Ok(name) = normalize_tech_tag(raw) else { continue };
        let lower = name.to_lowercase();
        let dup = (is_builtin_tech_tag(&name) && !is_tail_tech_tag(&name))
            || out.iter().any(|t| t.name.to_lowercase() == lower);
        if dup { continue; }
        let Some(pattern) = custom_tech_tag_pattern(&name) else { continue };
        out.push(CustomTechTag { name, pattern });
    }
    *CUSTOM_TECH_TAGS.write().unwrap_or_else(|e| e.into_inner()) = out;
}

/// Clés (minuscules) des tags intégrés désactivés, triées.
pub fn disabled_tech_tag_names() -> Vec<String> {
    let mut v: Vec<String> = DISABLED_TECH_TAGS
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .cloned()
        .collect();
    v.sort();
    v
}

/// Remplace l'ensemble des tags intégrés désactivés. Insensible à la casse :
/// une clé `multi` désactive à la fois `MULTI` et `MULTi` (même regex).
/// Les noms absents de la liste intégrée sont ignorés.
pub fn set_disabled_tech_tags(names: &[String]) {
    let set: HashSet<String> = names
        .iter()
        .map(|n| n.trim().to_lowercase())
        .filter(|n| is_builtin_tech_tag(n))
        .collect();
    *DISABLED_TECH_TAGS.write().unwrap_or_else(|e| e.into_inner()) = set;
}

/// Supprime les tags techniques de `base` : d'abord les tags intégrés encore
/// actifs (ordre historique), puis les tags personnalisés. Point d'entrée
/// unique utilisé par le pipeline de `clean_filename`.
pub fn strip_tech_tags(base: &str) -> String {
    let mut out = base.to_string();
    {
        let disabled = DISABLED_TECH_TAGS.read().unwrap_or_else(|e| e.into_inner());
        for (name, re) in BUILTIN_TECH_TAG_NAMES.iter().zip(TECH_TAGS.iter()) {
            if !disabled.is_empty() && disabled.contains(&name.to_lowercase()) {
                continue;
            }
            out = re.replace_all(&out, " ").to_string();
        }
    }
    let custom = CUSTOM_TECH_TAGS.read().unwrap_or_else(|e| e.into_inner());
    for t in custom.iter() {
        out = t.pattern.replace_all(&out, " ").to_string();
    }
    let lang_tags = LANG_TAG_STRIP.read().unwrap_or_else(|e| e.into_inner());
    for re in lang_tags.iter() {
        out = re.replace_all(&out, " ").to_string();
    }
    out
}

// ── Groupes de release connus ─────────────────────────────────────────────
//
// Deux sources de groupes, appliquées dans cet ordre par `strip_known_groups` :
//   1. `BUILTIN_GROUP_NAMES` : liste intégrée, figée à la compilation
//      (exposée telle quelle à l'UI pour affichage en lecture seule).
//   2. `CUSTOM_GROUPS`       : groupes ajoutés par l'utilisateur depuis le
//      front, modifiables à chaud (aucun redémarrage nécessaire).

/// Liste intégrée des groupes de release (lecture seule).
pub const BUILTIN_GROUP_NAMES: &[&str] = &[
    // Groupes fansub anime
    "Tsundere-Raws", "TsundereRaws", "SubsPlease", "HorribleSubs",
    "Erai-raws", "EraiRaws", "Judas", "GundamGuy", "LostYears",
    "Aoi-Project", "DameDesuYo", "Asenshi", "Commie", "FFF",
    "Punisher694", "YuiSubs", "Anime-Koi", "DeadFish", "GJM",
    "Reaktor", "Hakata-Ramen", "Nep-Blanc", "Cleo", "Doki",
    "Underwater", "Vivid", "UTW", "Chihiro", "Coalgirls",
    "Beatrice-Raws", "SCY", "Reinforce", "Setsugen", "Nyanpasu",
    "Kaleido-Subs", "Aesenshi", "FLan", "ANE", "Licca",
    "PAS", "Pog42", "GST", "Drag", "Crow",
    // Groupes P2P généralistes
    "YIFY", "YTS", "RARBG", "FGT", "EVO", "SPARKS", "GECKOS",
    "ROVERS", "FLEET", "DRONES", "PSYCHD", "DEFLATE", "CMRG",
    "iFT", "TEPES", "TOMMY", "NTb", "playWEB", "APEX",
    "SMURF", "SUGAR", "KiNGS", "TBS", "FLUX", "GOSSIP",
    "MZABI", "WATCHER", "JETIX", "HONE", "WELP", "GNOME",
    "BONSAI", "HORIZON", "CAKES", "NAISU", "LAZY",
    "TURG", "KOGi", "BLUDV", "YELLO", "VARYG", "KOGI",
    "EDPH", "MIXED", "BLUEFOX", "XZVCD", "BUYMORE", "PLZPROPER",
    "Slay3R", "Slay3r", "EXTREME", "PREM", "ACOOL", "SYNAPSE",
    "BLURAY-GROUP", "FRENSHiCK", "PiMPAND",
    "QCF", "QTZ", "WARPZONE", "STVFRENCH", "TFSERIES", "FRENCH-RELEASE",
    "HARIBO", "STVFR", "FREEFR", "MiXED", "VF2HD",
    "NOTEAM", "TEAM-W4F", "W4F", "ZT", "SH",
    "HDForever", "HDFever", "K7", "PHD", "ATeam", "ATB",
    "THREESOME", "NEMO", "NOTAG",
    "AMIABLE", "BATV", "BiPOLAR", "BRMP",
    "CADAVER", "CHD", "CRiMSON", "CTRLweb", "D-Z0N3",
    "DON", "EbP", "ESiR", "FiHTV", "FLAME",
    "FoV", "FTW-HD", "GHOULS", "GiMCHi", "GROUP",
    "HiDt", "HiSD", "HDS", "INFLATE", "iNK",
    "JYK", "KASHMiR", "KiMCHI", "LCHD", "LEGi0N",
    "LiBRARiANS", "LPCM", "MA", "MaNiAcs", "MBLURAYFR",
    "MCR", "MkvCage", "MLRips", "MTeam", "NTG",
    "NTR", "OMFUG", "ORENJI", "OZL", "PENN",
    "PSA", "QOQ", "RCDiVX", "REGRET", "RENCODE",
    "RightSizeMe", "SADPANDA", "SHITBOX", "SiMPLE",
    "SiNNERS", "SKiDROW", "SLOMO", "SNOW",
    "SPEC", "STRIFE", "STUTTERSHIT", "SUNSCREEN", "SURCODE",
    "SWTYBLZ", "TERMINAL", "THORA", "THRONE",
    "TM", "TRiToN", "TRUSTNO1", "URANiME", "USAViD",
    "VETO", "VietHD", "ViSUM", "VORE", "W4NK3R",
    "WAF", "WiKi", "WMD", "WOMO",
    "ZQ", "dAV1nci", "lvl99",
];

/// Compile les deux motifs (fin de nom / collé après un codec) d'un groupe
/// intégré. Comportement historique, inchangé.
fn builtin_group_patterns(name: &str) -> Vec<InnerRegex> {
    let escaped = regex::escape(name);
    // Pattern 1 : séparateur OBLIGATOIRE + groupe + séparateur optionnel en fin.
    // Le séparateur évite qu'un groupe court ne mange la fin d'un titre
    // ("ANE" dans « Arcane », "MA" dans « Emma »).
    let p1 = InnerRegex::new(&format!(r"(?i)[\s\-–_]+{}\s*[-–]?\s*$", escaped)).unwrap();
    // Pattern 2 : collé après un token alphanumérique (ex: "x264-Tsundere-Raws")
    // Sans lookbehind : on matche [alnum]-groupe en fin de chaîne
    let p2 = InnerRegex::new(&format!(r"(?i)\b(?:x264|x265|H264|H265|HEVC|AVC|AV1|XviD|DivX|VP9|VC-1)-{}\s*$", escaped)).unwrap();
    vec![p1, p2]
}

/// Groupes intégrés compilés (patterns historiques).
pub static KNOWN_GROUPS: Lazy<Vec<InnerRegex>> = Lazy::new(|| {
    BUILTIN_GROUP_NAMES
        .iter()
        .flat_map(|g| builtin_group_patterns(g))
        .collect()
});

// ── Groupes personnalisés (ajoutés depuis l'UI) ───────────────────────────

/// Longueur maximale (en caractères) d'un nom de groupe personnalisé.
pub const MAX_CUSTOM_GROUP_LEN: usize = 40;

struct CustomGroup {
    name: String,
    patterns: Vec<InnerRegex>,
}

static CUSTOM_GROUPS: Lazy<RwLock<Vec<CustomGroup>>> = Lazy::new(|| RwLock::new(Vec::new()));

/// Nettoie et valide un nom de groupe saisi par l'utilisateur.
///
/// - espaces de bord retirés, espaces internes réduits à un seul ;
/// - `[Group]` / `(Group)` accepté : les délimiteurs englobants sont retirés ;
/// - refuse : vide, trop long, caractères de contrôle, `/` `\` (chemins) ;
/// - refuse un nom ne contenant aucun caractère alphanumérique.
///
/// Ne vérifie PAS les doublons (voir [`is_group_known`]).
pub fn normalize_group_name(raw: &str) -> Result<String, String> {
    let mut name = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    for (open, close) in [('[', ']'), ('(', ')'), ('{', '}')] {
        if name.starts_with(open) && name.ends_with(close) && name.chars().count() >= 2 {
            name = name[open.len_utf8()..name.len() - close.len_utf8()].trim().to_string();
        }
    }
    if name.is_empty() {
        return Err("Le nom du groupe est vide.".into());
    }
    if name.chars().count() > MAX_CUSTOM_GROUP_LEN {
        return Err(format!("Nom trop long ({MAX_CUSTOM_GROUP_LEN} caractères maximum)."));
    }
    if name.chars().any(|c| c.is_control() || c == '/' || c == '\\') {
        return Err("Caractères non autorisés (contrôle, / ou \\).".into());
    }
    if !name.chars().any(|c| c.is_alphanumeric()) {
        return Err("Le nom doit contenir au moins une lettre ou un chiffre.".into());
    }
    Ok(name)
}

/// `true` si `name` existe déjà (insensible à la casse) dans la liste
/// intégrée ou parmi les groupes personnalisés.
pub fn is_group_known(name: &str) -> bool {
    BUILTIN_GROUP_NAMES.iter().any(|g| g.eq_ignore_ascii_case(name))
        || custom_group_names().iter().any(|g| g.to_lowercase() == name.to_lowercase())
}

/// Compile les motifs d'un groupe personnalisé.
///
/// Différences avec [`builtin_group_patterns`] :
/// - le nom est ancré sur une frontière (début de chaîne ou séparateur) pour
///   qu'un groupe court comme « SH » ne mange pas la fin de « Finish » ;
/// - `.`, `_` et espace sont interchangeables (le nom de fichier a déjà vu
///   ses `.` et `_` remplacés par des espaces au moment du nettoyage).
fn custom_group_patterns(name: &str) -> Vec<InnerRegex> {
    let body = name
        .split([' ', '.', '_'])
        .filter(|part| !part.is_empty())
        .map(regex::escape)
        .collect::<Vec<_>>()
        .join(r"[\s._]+");
    // Début : (début de chaîne | un séparateur) puis tous les séparateurs
    // adjacents, pour ne laisser ni « - » ni espace orphelin devant.
    let p1 = InnerRegex::new(&format!(r"(?i)(?:^|[\s\-–_])[\s\-–_]*{}\s*[-–]?\s*$", body)).unwrap();
    let p2 = InnerRegex::new(&format!(r"(?i)\b(?:x264|x265|H264|H265|HEVC|AVC|AV1|XviD|DivX|VP9|VC-1)-{}\s*$", body)).unwrap();
    vec![p1, p2]
}

/// Noms des groupes personnalisés, dans l'ordre d'ajout.
pub fn custom_group_names() -> Vec<String> {
    CUSTOM_GROUPS
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .iter()
        .map(|g| g.name.clone())
        .collect()
}

/// Remplace l'ensemble des groupes personnalisés (utilisé au démarrage et
/// après chaque modification). Les entrées invalides ou en doublon (y compris
/// avec la liste intégrée) sont ignorées silencieusement.
pub fn set_custom_groups(names: &[String]) {
    let mut out: Vec<CustomGroup> = Vec::new();
    for raw in names {
        let Ok(name) = normalize_group_name(raw) else { continue };
        let lower = name.to_lowercase();
        let dup = BUILTIN_GROUP_NAMES.iter().any(|g| g.to_lowercase() == lower)
            || out.iter().any(|g| g.name.to_lowercase() == lower);
        if dup { continue; }
        let patterns = custom_group_patterns(&name);
        out.push(CustomGroup { name, patterns });
    }
    *CUSTOM_GROUPS.write().unwrap_or_else(|e| e.into_inner()) = out;
}

/// Supprime des groupes de release de `base` : d'abord la liste intégrée,
/// puis les groupes personnalisés. C'est le point d'entrée unique utilisé
/// par le pipeline de `clean_filename`.
pub fn strip_known_groups(base: &str) -> String {
    let mut out = base.to_string();
    for re in KNOWN_GROUPS.iter() {
        out = re.replace_all(&out, " ").to_string();
    }
    let custom = CUSTOM_GROUPS.read().unwrap_or_else(|e| e.into_inner());
    for g in custom.iter() {
        for re in &g.patterns {
            out = re.replace_all(&out, " ").to_string();
        }
    }
    out
}

/// Groupes intégrés, variante « tiret obligatoire » : réservée au second
/// passage (le nom ne contient plus que le titre) pour qu'un titre finissant
/// par un nom de groupe séparé d'un espace ("The Crow") ne soit pas amputé.
pub static KNOWN_GROUPS_DASHED: Lazy<Vec<InnerRegex>> = Lazy::new(|| {
    BUILTIN_GROUP_NAMES
        .iter()
        .map(|g| {
            InnerRegex::new(&format!(r"(?i)\s*[-–]\s*{}\s*[-–]?\s*$", regex::escape(g))).unwrap()
        })
        .collect()
});

/// Comme [`strip_known_groups`], mais un groupe intégré n'est retiré que s'il
/// est précédé d'un tiret. Les groupes personnalisés gardent leurs motifs.
pub fn strip_known_groups_dashed(base: &str) -> String {
    let mut out = base.to_string();
    for re in KNOWN_GROUPS_DASHED.iter() {
        out = re.replace_all(&out, " ").to_string();
    }
    let custom = CUSTOM_GROUPS.read().unwrap_or_else(|e| e.into_inner());
    for g in custom.iter() {
        for re in &g.patterns {
            out = re.replace_all(&out, " ").to_string();
        }
    }
    out
}