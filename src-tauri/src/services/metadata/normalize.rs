//! Normalisation des titres et construction des clés de cache.
//!
//! Le TS envoie le titre brut ; seule cette fonction décide de ce qui est « le même titre ».

use crate::models::RemoteMediaType;
use once_cell::sync::Lazy;
use regex::Regex;

/// English contractions (`what's`, `don't`, `we're`…): file names usually drop the apostrophe
/// (`Whats`, `Dont`), so both spellings must give the same tokens. French elisions (`l'âge`,
/// `qu'il`) are not in this list and keep being split.
static CONTRACTION: Lazy<Regex> =
    Lazy::new(|| Regex::new(r"(?i)([a-z])['\u{2019}\u{2018}`\u{00B4}](s|t|re|ve|ll|d|m)\b").expect("valid regex"));

/// Articles initiaux ignorés (FR + EN), uniquement en tête de titre.
const LEADING_ARTICLES: [&str; 11] = ["le", "la", "les", "l", "un", "une", "des", "the", "a", "an", "du"];

fn fold_char(c: char) -> Option<&'static str> {
    Some(match c {
        'à' | 'á' | 'â' | 'ã' | 'ä' | 'å' | 'ā' => "a",
        'ç' | 'ć' | 'č' => "c",
        'è' | 'é' | 'ê' | 'ë' | 'ē' | 'ė' | 'ę' => "e",
        'ì' | 'í' | 'î' | 'ï' | 'ī' => "i",
        'ñ' | 'ń' => "n",
        'ò' | 'ó' | 'ô' | 'õ' | 'ö' | 'ō' | 'ø' => "o",
        'ù' | 'ú' | 'û' | 'ü' | 'ū' => "u",
        'ý' | 'ÿ' => "y",
        'š' | 'ś' => "s",
        'ž' | 'ź' | 'ż' => "z",
        'œ' => "oe",
        'æ' => "ae",
        'ß' => "ss",
        _ => return None,
    })
}

/// Minuscules, accents retirés, ponctuation → espace, espaces réduits, article initial retiré
/// (sauf s'il est le seul mot : « The » reste « the »). `&` devient `and`. Les contractions
/// anglaises sont recollées (« What's » et « Whats » donnent `whats`).
pub fn normalize_title(raw: &str) -> String {
    let raw = CONTRACTION.replace_all(raw, "$1$2");
    let mut s = String::with_capacity(raw.len());
    for ch in raw.chars().flat_map(|c| c.to_lowercase()) {
        if let Some(f) = fold_char(ch) {
            s.push_str(f);
        } else if ch == '&' {
            s.push_str(" and ");
        } else if ch.is_alphanumeric() {
            s.push(ch);
        } else {
            // Apostrophes, tirets, points, deux-points… : séparateurs. « l'âge » → « l age ».
            s.push(' ');
        }
    }
    let mut tokens: Vec<&str> = s.split_whitespace().collect();
    if tokens.len() > 1 && LEADING_ARTICLES.contains(&tokens[0]) {
        tokens.remove(0);
    }
    tokens.join(" ")
}

pub fn media_type_str(mt: Option<RemoteMediaType>) -> &'static str {
    match mt {
        Some(RemoteMediaType::Movie) => "movie",
        Some(RemoteMediaType::Tv) => "tv",
        None => "any",
    }
}

/// `provider|media_type|titre normalisé`, suivi de `|année` quand l'année a servi à la requête.
pub fn cache_key(provider: &str, mt: Option<RemoteMediaType>, normalized: &str, year: Option<u16>) -> String {
    match year {
        Some(y) => format!("{provider}|{}|{normalized}|{y}", media_type_str(mt)),
        None => format!("{provider}|{}|{normalized}", media_type_str(mt)),
    }
}
