//! Critères pistes : langues et ordre, drapeaux « par défaut » / « forcé » / attributs, titres, chapitres.

use super::*;

pub(super) fn join_or_none(v: &[String]) -> String {
    if v.is_empty() { "aucune".into() } else { v.join(", ") }
}

/// Langues (multi-ensemble) puis ordre. Langue manquante → `Failed` ; langue en trop ou même
/// langues dans un autre ordre → `Warning`. Rien d'attendu ni de constaté → pas de critère.
pub(super) fn languages_check(id: &str, label: &str, expected: &[String], actual: &[String]) -> Option<VerifyCheck> {
    if expected.is_empty() && actual.is_empty() {
        return None;
    }
    let mut rest: Vec<&String> = actual.iter().collect();
    let mut missing: Vec<String> = Vec::new();
    for e in expected {
        match rest.iter().position(|a| *a == e) {
            Some(p) => {
                rest.remove(p);
            }
            None => missing.push(e.clone()),
        }
    }
    let extra: Vec<String> = rest.into_iter().cloned().collect();
    let (status, message) = if !missing.is_empty() {
        (VerifyStatus::Failed, format!("{label} : langue(s) manquante(s) ({})", missing.join(", ")))
    } else if !extra.is_empty() {
        (VerifyStatus::Warning, format!("{label} : langue(s) en trop ({})", extra.join(", ")))
    } else if expected != actual {
        (
            VerifyStatus::Warning,
            format!("{label} : ordre différent (attendu {}, constaté {})", expected.join(", "), actual.join(", ")),
        )
    } else {
        (VerifyStatus::Ok, format!("{label} : langues et ordre conformes ({})", expected.join(", ")))
    };
    Some(check(id, status, join_or_none(expected), join_or_none(actual), message))
}

pub(super) fn out_lang(t: &TrackProbe) -> String {
    normalize_lang(&t.language)
}

/// Drapeaux « par défaut » / « forcé » demandés par le job (règles auto + corrections manuelles).
/// `strict_default` : faux → un écart sur « par défaut » n'est qu'un avertissement (MP4).
/// Pas de critère si le job n'impose rien, ou si le nombre de pistes diffère (rangs non alignés :
/// le critère « nombre de pistes » le signale déjà).
pub(super) fn flags_check(
    id: &str,
    label: &str,
    planned: &[PlannedTrack],
    actual: &[TrackProbe],
    strict_default: bool,
) -> Option<VerifyCheck> {
    if planned.len() != actual.len()
        || !planned.iter().any(|p| p.default.is_some() || p.forced.is_some() || !p.attrs.is_empty())
    {
        return None;
    }
    let name = |i: usize| format!("n°{} ({})", i + 1, planned[i].lang);
    let yn = |b: bool| if b { "oui" } else { "non" };
    let (mut default_bad, mut forced_bad) = (Vec::new(), Vec::new());
    for (i, (p, a)) in planned.iter().zip(actual).enumerate() {
        if let Some(d) = p.default.filter(|d| *d != a.default) {
            default_bad.push(format!("{} « par défaut » : {} attendu, {} constaté", name(i), yn(d), yn(a.default)));
        }
        if let Some(f) = p.forced.filter(|f| *f != a.forced) {
            forced_bad.push(format!("{} « forcé » : {} attendu, {} constaté", name(i), yn(f), yn(a.forced)));
        }
    }
    // Attributs (SDH, audiodescription…) : le MP4 ne les porte pas toujours → simple avertissement.
    let mut attr_bad = Vec::new();
    for (i, (p, a)) in planned.iter().zip(actual).enumerate() {
        for (n, on) in p.attrs.iter().filter(|(n, on)| attr_actual(a, n) != *on) {
            attr_bad.push(format!("{} « {} » : {} attendu, {} constaté", name(i), attr_label(n), yn(*on), yn(attr_actual(a, n))));
        }
    }
    let list = |flags: Vec<String>| if flags.is_empty() { "aucune".to_string() } else { flags.join(", ") };
    let which = |pred: &dyn Fn(usize) -> bool, langs: &dyn Fn(usize) -> String| {
        list((0..planned.len()).filter(|i| pred(*i)).map(|i| format!("n°{} ({})", i + 1, langs(i))).collect())
    };
    let mut expected = Vec::new();
    let mut observed = Vec::new();
    if planned.iter().any(|p| p.default.is_some()) {
        expected.push(format!("défaut : {}", which(&|i| planned[i].default == Some(true), &|i| planned[i].lang.clone())));
        observed.push(format!("défaut : {}", which(&|i| actual[i].default, &|i| out_lang(&actual[i]))));
    }
    if planned.iter().any(|p| p.forced.is_some()) {
        expected.push(format!("forcé : {}", which(&|i| planned[i].forced == Some(true), &|i| planned[i].lang.clone())));
        observed.push(format!("forcé : {}", which(&|i| actual[i].forced, &|i| out_lang(&actual[i]))));
    }
    for n in ATTR_DISPOSITIONS {
        if planned.iter().any(|p| p.attrs.iter().any(|(a, _)| *a == n)) {
            let on = |p: &PlannedTrack| p.attrs.iter().any(|(a, v)| *a == n && *v);
            expected.push(format!("{} : {}", attr_label(n), which(&|i| on(&planned[i]), &|i| planned[i].lang.clone())));
            observed.push(format!("{} : {}", attr_label(n), which(&|i| attr_actual(&actual[i], n), &|i| out_lang(&actual[i]))));
        }
    }
    let bad: Vec<String> = default_bad.iter().chain(&forced_bad).chain(&attr_bad).cloned().collect();
    let (status, message) = if bad.is_empty() {
        (VerifyStatus::Ok, format!("{label} : drapeaux conformes à la demande"))
    } else {
        let status = if !default_bad.is_empty() && strict_default { VerifyStatus::Failed } else { VerifyStatus::Warning };
        (status, format!("{label} : {}", bad.join(" ; ")))
    };
    Some(check(id, status, expected.join(" · "), observed.join(" · "), message))
}

/// Titres de pistes audio imposés (mode « effacer » / « normaliser » ou correction manuelle).
/// Un titre conservé tel quel n'est pas contrôlé (la source n'est pas connue du job).
///
/// MP4 : le titre d'une piste n'y est pas relu par ffprobe (le muxer l'écrit hors du tag `title`,
/// vérifié sur FFmpeg 6.1) ; seuls les titres EFFACÉS y sont donc contrôlables.
pub(super) fn track_titles_check(job: &EncodeJob, planned: &[PlannedTrack], actual: &[TrackProbe]) -> Option<VerifyCheck> {
    let mp4 = job.container == "mp4";
    fn imposed_title(p: &PlannedTrack, mp4: bool) -> Option<&str> {
        p.title.as_deref().filter(|t| !mp4 || t.trim().is_empty())
    }
    let imposed = |p: &PlannedTrack| imposed_title(p, mp4).is_some();
    if planned.len() != actual.len() || !planned.iter().any(imposed) {
        return None;
    }
    let shown = |s: &str| if s.is_empty() { "(aucun)".to_string() } else { format!("« {s} »") };
    let bad: Vec<String> = planned
        .iter()
        .zip(actual)
        .enumerate()
        .filter_map(|(i, (p, a))| {
            let (exp, act) = (imposed_title(p, mp4)?.trim(), a.title.trim());
            (exp != act).then(|| format!("n°{} : {} attendu, {} constaté", i + 1, shown(exp), shown(act)))
        })
        .collect();
    let imposed_count = planned.iter().filter(|p| imposed(p)).count();
    let (status, message) = if bad.is_empty() {
        (VerifyStatus::Ok, format!("Titres audio conformes (mode « {} »)", job.track_title_mode))
    } else {
        (VerifyStatus::Warning, format!("Titres audio non appliqués (mode « {} ») — {}", job.track_title_mode, bad.join(" ; ")))
    };
    Some(check(
        "track_titles",
        status,
        format!("{imposed_count} titre(s) imposé(s)"),
        format!("{} écart(s)", bad.len()),
        message,
    ))
}

/// Titre global : effacé, remplacé par le nom nettoyé, ou limité au titre de la source.
pub(super) fn title_check(job: &EncodeJob, plan: &OutputPlan, actual: &Option<String>) -> Option<VerifyCheck> {
    let exp = plan.title.as_deref()?.trim();
    let act = actual.as_deref().unwrap_or("").trim();
    let shown = |s: &str| if s.is_empty() { "aucun".to_string() } else { format!("« {s} »") };
    let (status, message) = if exp == act {
        (VerifyStatus::Ok, format!("Titre du fichier conforme : {}", shown(exp)))
    } else {
        (
            VerifyStatus::Warning,
            format!(
                "Titre du fichier : {} attendu, {} constaté (titre « {} », tags « {} »)",
                shown(exp), shown(act), job.title_mode, job.metadata_mode
            ),
        )
    };
    Some(check("title", status, shown(exp), shown(act), message))
}

/// Chapitres : « supprimer » doit donner 0 ; une liste éditée à la main doit donner exactement son
/// nombre de chapitres ; « garder » ne peut pas échouer (le nombre de chapitres de la source n'est
/// pas connu du job) mais le nombre conservé est affiché.
pub(super) fn chapters_check(job: &EncodeJob, actual: u32) -> VerifyCheck {
    if let Some(custom) = crate::services::media::active_custom_chapters(&job.chapters_mode, &job.custom_chapters) {
        let expected = custom.len() as u32;
        let (status, message) = if actual == expected {
            (VerifyStatus::Ok, format!("{actual} chapitre(s), comme édité(s)"))
        } else {
            (VerifyStatus::Warning, format!("{actual} chapitre(s) présent(s) au lieu des {expected} édité(s)"))
        };
        return check("chapters", status, expected.to_string(), actual.to_string(), message);
    }
    if crate::services::media::chapters_map_arg(&job.chapters_mode, &job.custom_chapters, 0) == "-1" {
        let (status, message) = if actual == 0 {
            (VerifyStatus::Ok, "Aucun chapitre, comme demandé".to_string())
        } else {
            (VerifyStatus::Warning, format!("{actual} chapitre(s) présent(s) alors que leur suppression était demandée"))
        };
        check("chapters", status, "aucun".into(), actual.to_string(), message)
    } else {
        let message = if actual > 0 {
            format!("{actual} chapitre(s) conservé(s)")
        } else {
            "Aucun chapitre dans le fichier (la source n'en avait peut-être pas)".to_string()
        };
        check("chapters", VerifyStatus::Ok, "conservés".into(), actual.to_string(), message)
    }
}
