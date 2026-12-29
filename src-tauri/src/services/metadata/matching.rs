//! Rapprochement entre le titre d'un fichier et les candidats de la base.
//!
//! Verdict d'un candidat = (animation ?, origine japonaise ?). Deux homonymes dont le verdict
//! diffère et qu'on ne sait pas départager (année absente ou non discriminante) → `ambiguous`.

use super::normalize::normalize_title;
use super::tmdb::Candidate;
use crate::models::RemoteConfidence;
use std::collections::HashSet;

pub const CLOSE_THRESHOLD: f32 = 0.85;
/// Tolérance sur l'année (dates de sortie locales vs production).
pub const YEAR_TOLERANCE: u16 = 1;

#[derive(Debug, Clone, PartialEq)]
pub struct MatchOutcome {
    pub confidence: RemoteConfidence,
    /// Meilleur candidat (informatif pour `ambiguous`, `None` pour `none`).
    pub best: Option<Candidate>,
    /// Raison lisible, pour le debug uniquement.
    pub reason: String,
}

fn tokens(s: &str) -> Vec<&str> {
    s.split_whitespace().collect()
}

fn is_numeric(t: &str) -> bool {
    t.chars().all(|c| c.is_ascii_digit())
}

/// Similarité de Dice sur les jetons. Si les jetons numériques diffèrent (« Toy Story » vs
/// « Toy Story 4 », « 2 » vs « 3 »), c'est une autre œuvre : 0.
pub fn token_similarity(a: &str, b: &str) -> f32 {
    let (ta, tb) = (tokens(a), tokens(b));
    if ta.is_empty() || tb.is_empty() {
        return 0.0;
    }
    let sa: HashSet<&str> = ta.iter().copied().collect();
    let sb: HashSet<&str> = tb.iter().copied().collect();
    let na: HashSet<&str> = sa.iter().copied().filter(|t| is_numeric(t)).collect();
    let nb: HashSet<&str> = sb.iter().copied().filter(|t| is_numeric(t)).collect();
    if na != nb {
        return 0.0;
    }
    let inter = sa.intersection(&sb).count() as f32;
    2.0 * inter / (sa.len() + sb.len()) as f32
}

fn best_similarity(q: &str, c: &Candidate) -> f32 {
    let t = token_similarity(q, &normalize_title(&c.title));
    let o = token_similarity(q, &normalize_title(&c.original_title));
    c.aliases.iter().map(|a| token_similarity(q, &normalize_title(a))).fold(t.max(o), f32::max)
}

/// Translated title, original title or any alternative title equals the query.
pub fn name_equals(q: &str, c: &Candidate) -> bool {
    normalize_title(&c.title) == q
        || normalize_title(&c.original_title) == q
        || c.aliases.iter().any(|a| normalize_title(a) == q)
}

pub fn year_ok(year: u16, c: &Candidate) -> bool {
    c.year.is_some_and(|y| y.abs_diff(year) <= YEAR_TOLERANCE)
}

/// Rang d'un résultat proposé à l'utilisateur : titre et année identiques, titre identique, année proche, puis le reste.
/// À trier de façon stable : l'ordre de pertinence de la base est gardé à rang égal.
pub fn choice_rank(title: &str, year: Option<u16>, c: &Candidate) -> u8 {
    let same_year = year.is_none_or(|y| year_ok(y, c));
    match (name_equals(&normalize_title(title), c), same_year) {
        (true, true) => 0,
        (true, false) => 1,
        (false, true) => 2,
        (false, false) => 3,
    }
}

fn verdict(c: &Candidate) -> (bool, bool) {
    (c.is_animation(), c.is_japanese())
}

fn most_popular(list: &[&Candidate]) -> Candidate {
    list.iter()
        .max_by(|a, b| a.popularity.partial_cmp(&b.popularity).unwrap_or(std::cmp::Ordering::Equal))
        .map(|c| (*c).clone())
        .expect("liste non vide")
}

fn contradictory(list: &[&Candidate]) -> bool {
    let first = verdict(list[0]);
    list.iter().any(|c| verdict(c) != first)
}

/// Rapproche `title` (brut, normalisé ici) et `year` des `candidates`.
pub fn match_candidates(title: &str, year: Option<u16>, candidates: &[Candidate]) -> MatchOutcome {
    let q = normalize_title(title);
    let none = |reason: &str| MatchOutcome { confidence: RemoteConfidence::NoMatch, best: None, reason: reason.into() };
    if q.is_empty() || candidates.is_empty() {
        return none("aucun candidat");
    }

    // 1. Titre (traduit ou original) identique.
    let equal: Vec<&Candidate> = candidates.iter().filter(|c| name_equals(&q, c)).collect();
    if !equal.is_empty() {
        let pool: Vec<&Candidate> = match year {
            Some(y) => equal.iter().copied().filter(|c| year_ok(y, c)).collect(),
            None => equal.clone(),
        };
        if pool.is_empty() {
            // Même titre mais année contradictoire : pas assez sûr pour « exact ».
            let best = most_popular(&equal);
            return MatchOutcome {
                confidence: RemoteConfidence::Close,
                best: Some(best),
                reason: "titre identique, année différente".into(),
            };
        }
        if pool.len() == 1 {
            return MatchOutcome {
                confidence: RemoteConfidence::Exact,
                best: Some(pool[0].clone()),
                reason: if year.is_some() { "titre + année".into() } else { "titre, candidat unique".into() },
            };
        }
        let best = most_popular(&pool);
        if contradictory(&pool) {
            return MatchOutcome {
                confidence: RemoteConfidence::Ambiguous,
                best: Some(best),
                reason: format!("{} homonymes aux verdicts contraires", pool.len()),
            };
        }
        return MatchOutcome {
            confidence: RemoteConfidence::Exact,
            best: Some(best),
            reason: format!("{} homonymes, même verdict", pool.len()),
        };
    }

    // 2. Similarité par jetons.
    let scored: Vec<(f32, &Candidate)> = candidates.iter().map(|c| (best_similarity(&q, c), c)).collect();
    let top = scored.iter().map(|(s, _)| *s).fold(0.0f32, f32::max);
    if top < CLOSE_THRESHOLD {
        return none(&format!("meilleure similarité {top:.2} < {CLOSE_THRESHOLD}"));
    }
    let group: Vec<&Candidate> = scored.iter().filter(|(s, _)| (*s - top).abs() < 1e-6).map(|(_, c)| *c).collect();
    let best = most_popular(&group);
    if group.len() > 1 && contradictory(&group) {
        return MatchOutcome {
            confidence: RemoteConfidence::Ambiguous,
            best: Some(best),
            reason: format!("{} candidats à égalité (similarité {top:.2}), verdicts contraires", group.len()),
        };
    }
    MatchOutcome { confidence: RemoteConfidence::Close, best: Some(best), reason: format!("similarité {top:.2}") }
}
