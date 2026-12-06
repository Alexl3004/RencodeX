//! Ce que le job demande : nombre de pistes attendu, et pour chaque piste de sortie sa langue, son titre et ses
//! drapeaux, lus dans les arguments réellement passés à ffmpeg (`build_ffmpeg_args`).

use super::*;

/// Nombre de pistes attendu dans la sortie.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ExpectedTracks {
    pub video: u32,
    pub audio: u32,
    pub subtitle: u32,
}

/// Pistes attendues dans la sortie, déduites du job.
///
/// Reflète `services::media::build_ffmpeg_args` (le test `drift::expected_matches_real_mapping`
/// compare les deux : s'il échoue, la sélection de pistes a changé d'un côté seulement) :
///   - vidéo : un seul flux (`-map 0:v:0`) ;
///   - audio : choix manuel par piste (`track_edits[..].included`) sinon langue normalisée +
///     `audio_overrides` gardée si dans `audio_langs` ; si AUCUNE ne correspond ET qu'aucun choix
///     manuel n'existe, fallback `-map 0:a` = toutes ;
///   - sous-titres : langue normalisée + `sub_overrides`, gardée si dans `sub_langs` (pas de
///     fallback), plus tous les sous-titres externes.
pub fn expected_tracks(job: &EncodeJob) -> ExpectedTracks {
    let eff_lang = |index: u32, language: &str, overrides: &std::collections::HashMap<String, String>| {
        overrides
            .get(&index.to_string())
            .cloned()
            .unwrap_or_else(|| normalize_lang(language))
    };

    let video = job.streams.iter().any(|s| s.codec_type == "video") as u32;

    // Choix manuel par piste (panneau « Pistes ») : prioritaire sur le filtre de langue,
    // comme dans `build_ffmpeg_args`.
    let manual = |index: u32| job.track_edits.get(&index.to_string()).and_then(|e| e.included);

    let audio_streams: Vec<_> = job.streams.iter().filter(|s| s.codec_type == "audio").collect();
    let audio_all = audio_streams.len() as u32;
    let audio_kept = audio_streams
        .iter()
        .filter(|s| {
            manual(s.index).unwrap_or_else(|| {
                let lang = eff_lang(s.index, &s.language, &job.audio_overrides);
                job.audio_langs.contains(&lang)
            })
        })
        .count() as u32;
    // Repli « toutes les pistes » seulement si l'utilisateur n'a rien décidé à la main :
    // tout décocher volontairement donne une sortie sans audio.
    let has_manual = audio_streams.iter().any(|s| manual(s.index).is_some());
    let audio = if audio_kept == 0 && !has_manual { audio_all } else { audio_kept };
    // Pistes audio externes (Studio › Ajouter) : toujours ajoutées après celles de la source.
    let audio = audio + job.external_audios.len() as u32;

    let internal_subs = job
        .streams
        .iter()
        .filter(|s| s.codec_type == "subtitle")
        .filter(|s| {
            manual(s.index).unwrap_or_else(|| {
                job.sub_langs.contains(&eff_lang(s.index, &s.language, &job.sub_overrides))
            })
        })
        .count() as u32;

    ExpectedTracks {
        video,
        audio,
        subtitle: internal_subs + job.external_subs.len() as u32,
    }
}

// ─── Ce que le job demande à chaque piste de sortie ─────────────────────────

/// Dispositions « d'attribut » vérifiées en plus de `default` / `forced`.
pub(super) const ATTR_DISPOSITIONS: [&str; 4] = ["hearing_impaired", "visual_impaired", "comment", "original"];

/// Libellé français d'une disposition d'attribut.
pub(super) fn attr_label(name: &str) -> &'static str {
    match name {
        "hearing_impaired" => "sourds et malentendants",
        "visual_impaired" => "audiodescription",
        "comment" => "commentaire",
        _ => "langue originale",
    }
}

/// Valeur de la disposition `name` relevée dans le fichier produit.
pub(super) fn attr_actual(t: &TrackProbe, name: &str) -> bool {
    match name {
        "hearing_impaired" => t.hearing_impaired,
        "visual_impaired" => t.visual_impaired,
        "comment" => t.comment,
        _ => t.original,
    }
}

/// Ce que le job impose à UNE piste de sortie. `None` = le job n'y touche pas (la source fait foi,
/// et le job ne la connaît pas) : ce champ n'est alors pas vérifié.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct PlannedTrack {
    /// Langue demandée, normalisée (`fre`, `eng`…).
    pub lang: String,
    /// Titre imposé (`Some("")` = titre effacé).
    pub title: Option<String>,
    /// Drapeau « par défaut » imposé.
    pub default: Option<bool>,
    /// Drapeau « forcé » imposé.
    pub forced: Option<bool>,
    /// Flags d'attribut imposés (nom de disposition FFmpeg, activé) : `hearing_impaired`,
    /// `visual_impaired`, `comment`, `original`. Absent = la source fait foi.
    pub attrs: Vec<(&'static str, bool)>,
    /// Décalage de synchronisation voulu (ms, `-itsoffset`), 0 = aucun. Renseigné pour l'audio :
    /// la vérification de synchro l'attend dans le fichier produit au lieu de le signaler.
    pub delay_ms: i64,
}

/// Pistes audio / sous-titres de sortie dans l'ordre voulu, et titre global demandé.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct OutputPlan {
    pub audio: Vec<PlannedTrack>,
    pub subs: Vec<PlannedTrack>,
    /// Titre global imposé (`Some("")` = aucun titre) ; `None` = titre de la source conservé.
    pub title: Option<String>,
}

/// `a:2` / `s:0` → `('a', 2)` ; `a` seul (toutes les pistes) ou autre chose → `None`.
pub(super) fn split_spec(spec: &str) -> Option<(char, usize)> {
    let (kind, n) = spec.split_once(':')?;
    let kind = kind.chars().next().filter(|c| (*c == 'a' || *c == 's') && kind.len() == 1)?;
    Some((kind, n.parse().ok()?))
}

/// Déduit le plan de sortie de la commande FFmpeg du job (voir l'en-tête du module).
pub fn output_plan(job: &EncodeJob) -> OutputPlan {
    let (args, _) = crate::services::media::build_ffmpeg_args(job);
    plan_from_args(job, &args)
}

pub fn plan_from_args(job: &EncodeJob, args: &[String]) -> OutputPlan {
    let mut plan = OutputPlan::default();
    let planned = |lang: &str| PlannedTrack { lang: normalize_lang(lang), ..Default::default() };

    // Chemin de chaque entrée FFmpeg, dans l'ordre des `-i` (index d'entrée = rang).
    let inputs: Vec<&String> = args.windows(2).filter(|w| w[0] == "-i").map(|w| &w[1]).collect();

    // 1. Pistes de sortie, dans l'ordre des `-map` (= l'ordre d'écriture de FFmpeg).
    for w in args.windows(2).filter(|w| w[0] == "-map") {
        let m = w[1].as_str();
        if m == "0:a" {
            // Repli « toutes les pistes audio » : ordre de la source.
            plan.audio.extend(
                job.streams.iter().filter(|s| s.codec_type == "audio").map(|s| planned(&s.language)),
            );
        } else if let Some(idx) = m.strip_prefix("0:").and_then(|n| n.parse::<u32>().ok()) {
            if let Some(s) = job.streams.iter().find(|s| s.index == idx) {
                match s.codec_type.as_str() {
                    "audio" => plan.audio.push(planned(&s.language)),
                    "subtitle" => plan.subs.push(planned(&s.language)),
                    _ => {}
                }
            }
        } else if let Some(k) = m.strip_suffix(":s:0").and_then(|n| n.parse::<usize>().ok()) {
            // Sous-titre externe : entrée `k` = `external_subs[k - 1]`.
            if let Some(ext) = k.checked_sub(1).and_then(|i| job.external_subs.get(i)) {
                plan.subs.push(planned(&ext.language));
            } else if let Some(s) = inputs.get(k).and_then(|path| {
                // Sous-titre interne stylé : entrée = son fichier ASS (`styled_subs`), langue du flux source.
                job.styled_subs.iter().chain(job.cut_subs.iter()).find(|(_, p)| p == path)
                    .and_then(|(idx, _)| job.streams.iter().find(|s| s.index.to_string() == *idx))
            }) {
                plan.subs.push(planned(&s.language));
            }
        } else if let Some(ext) = m.strip_suffix(":a:0").and_then(|_| {
            // Piste audio externe : entrée = son fichier (`external_audios`).
            let k = m.split(':').next()?.parse::<usize>().ok()?;
            let path = inputs.get(k)?;
            job.external_audios.iter().find(|e| &e.path == *path)
        }) {
            plan.audio.push(PlannedTrack { delay_ms: ext.offset_ms, ..planned(&ext.language) });
        } else if let Some((k, idx)) = m.split_once(':').and_then(|(k, n)| {
            Some((k.parse::<usize>().ok()?, n.parse::<u32>().ok()?))
        }) {
            // Piste décalée (audio ou sous-titre interne) : le fichier principal relu après les
            // sous-titres externes (entrée > `external_subs.len()`), `idx` = index du flux SOURCE.
            if k > job.external_subs.len() {
                if let Some(s) = job.streams.iter().find(|s| s.index == idx) {
                    match s.codec_type.as_str() {
                        "audio" => {
                            // Même source que `audio_delay_ms` de `ffmpeg_args.rs`.
                            let delay_ms = job
                                .track_edits
                                .get(&s.index.to_string())
                                .and_then(|e| e.audio_delay_ms)
                                .unwrap_or(0);
                            plan.audio.push(PlannedTrack { delay_ms, ..planned(&s.language) });
                        }
                        "subtitle" => plan.subs.push(planned(&s.language)),
                        _ => {}
                    }
                }
            }
        }
    }

    // 2. Langue, titre et drapeaux imposés piste par piste.
    let track = |plan: &OutputPlan, kind: char, n: usize| -> Option<usize> {
        let list = if kind == 'a' { &plan.audio } else { &plan.subs };
        (n < list.len()).then_some(n)
    };
    for w in args.windows(2) {
        let (flag, val) = (w[0].as_str(), w[1].as_str());
        if let Some((kind, n)) = flag.strip_prefix("-metadata:s:").and_then(split_spec) {
            let (Some(n), Some((key, v))) = (track(&plan, kind, n), val.split_once('=')) else { continue };
            let t = if kind == 'a' { &mut plan.audio[n] } else { &mut plan.subs[n] };
            match key {
                "language" => t.lang = normalize_lang(v),
                "title" => t.title = Some(v.to_string()),
                _ => {}
            }
        } else if let Some((kind, n)) = flag.strip_prefix("-disposition:").and_then(split_spec) {
            let Some(n) = track(&plan, kind, n) else { continue };
            let t = if kind == 'a' { &mut plan.audio[n] } else { &mut plan.subs[n] };
            let parse = |name: &str| {
                if val.contains(&format!("+{name}")) {
                    Some(true)
                } else if val.contains(&format!("-{name}")) {
                    Some(false)
                } else {
                    None
                }
            };
            t.default = parse("default").or(t.default);
            t.forced = parse("forced").or(t.forced);
            for name in ATTR_DISPOSITIONS {
                if let Some(on) = parse(name) {
                    t.attrs.retain(|(n, _)| *n != name);
                    t.attrs.push((name, on));
                }
            }
        } else if flag == "-metadata" {
            if let Some(t) = val.strip_prefix("title=") {
                plan.title = Some(t.to_string());
            }
        }
    }
    // Pas de titre explicite mais tags globaux non reportés : le titre de la source disparaît.
    if plan.title.is_none() && args.iter().any(|a| a == "-map_metadata:g") {
        plan.title = Some(String::new());
    }
    plan
}
