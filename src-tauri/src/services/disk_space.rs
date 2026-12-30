//! Vérification de l'espace disque avant le lancement d'un lot d'encodage.
//!
//! # Principe
//! 1. On estime le ratio « taille encodée / taille source » à partir de
//!    l'historique SQLite : d'abord les fichiers déjà encodés avec les mêmes
//!    réglages (`encoded_files` : CRF, preset, mode vidéo), sinon les sessions
//!    récentes (`encode_sessions`, réglages mélangés). Voir `commands::disk`.
//! 2. On applique ce ratio à la taille des fichiers du lot, volume par volume
//!    (les sorties s'accumulent : la file est séquentielle, rien n'est supprimé
//!    entre deux fichiers).
//! 3. Même mécanique pour la durée : vitesse d'encodage observée (secondes
//!    d'encodage par seconde de vidéo) sur les fichiers déjà encodés.
//! 4. On compare à l'espace libre réel du volume de sortie, en gardant une
//!    marge de sécurité.
//!
//! Toute la logique de décision est pure (pas d'I/O, pas de base) afin d'être
//! testée sans Tauri : seules `free_space_for_output` et la commande Tauri
//! touchent au disque / à la base.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// Marge conservée libre après le lot (Windows / index / débordement FFmpeg).
pub const SAFETY_MARGIN_BYTES: u64 = 2 * 1024 * 1024 * 1024;

/// Nombre de sessions récentes prises en compte : les plus récentes reflètent
/// mieux les réglages actuels (CRF, preset…) que l'historique complet.
pub const HISTORY_SESSIONS: u64 = 30;

/// Fichiers récents (mêmes réglages) pris en compte pour l'estimation précise.
pub const HISTORY_FILES: u64 = 100;

/// En dessous de ce nombre de fichiers à réglages identiques, l'échantillon est
/// trop mince (un seul film atypique fausserait tout) : repli sur les sessions.
pub const MIN_SAME_SETTINGS_FILES: usize = 3;

/// Bornes d'un facteur « secondes d'encodage / seconde de vidéo » : neutralise
/// une pause très longue (elle gonfle `encode_secs`) ou une mesure absurde.
const MIN_TIME_FACTOR: f64 = 0.005;
const MAX_TIME_FACTOR: f64 = 20.0;

/// Bornes appliquées à un ratio de session pour neutraliser les cas aberrants.
const MIN_RATIO: f64 = 0.05;
const MAX_RATIO: f64 = 1.5;

/// Le scénario pessimiste est au moins 15 % au-dessus de l'espérance.
const PESSIMISTIC_FACTOR: f64 = 1.15;

// ── Types ─────────────────────────────────────────────────────────────────────

/// Un job à vérifier (sous-ensemble de `EncodeJob`, pour ne pas transporter
/// les streams / règles audio à travers l'IPC).
#[derive(Deserialize, Clone, Debug)]
pub struct DiskCheckJob {
    pub input_path: String,
    pub output_path: String,
    /// "encode" | "copy" — en mode copie, la taille de sortie ≈ celle de la source.
    #[serde(default)]
    pub video_mode: String,
    /// CRF / preset du job : clés de l'historique « réglages identiques ».
    /// Absents (ancien front) → repli sur les sessions.
    #[serde(default)]
    pub crf: u32,
    #[serde(default)]
    pub preset: String,
    /// Codec cible ("hevc" | "h264") : H.264 produit des fichiers nettement plus gros, l'historique
    /// est donc filtré par codec. Absent (ancien front) → "hevc", comportement historique.
    #[serde(default)]
    pub video_codec: String,
    /// Durée de la vidéo source (s) : sert à estimer le temps d'encodage.
    #[serde(default)]
    pub duration_secs: f64,
    /// Source déjà compacte (HEVC / AV1 à faible débit) : voir `low_gain_ratio`.
    #[serde(default)]
    pub source_compact: bool,
    /// Rangement en bibliothèque du job : s'il est prévu, l'encodage écrit directement dans la
    /// bibliothèque (`library_sort::staging_target`), c'est donc ce volume qu'il faut contrôler.
    /// Absent (ancien front) → tri désactivé, volume du dossier de sortie.
    #[serde(default)]
    pub library_sort: crate::services::library_sort::LibrarySortJob,
    /// Part déjà écrite de ce fichier (0 à 1), pour le contrôle PENDANT le lot : le fichier en cours en a déjà écrit
    /// une partie (déjà déduite de l'espace libre), un fichier terminé tout. Absent → 0 (contrôle avant le lot).
    #[serde(default)]
    pub written_fraction: f64,
}

/// Octets de source encore à encoder pour une part déjà écrite (`fraction`, bornée à 0..1 ; NaN = rien d'écrit).
pub fn remaining_source_bytes(source_bytes: u64, fraction: f64) -> u64 {
    let done = if fraction.is_finite() { fraction.clamp(0.0, 1.0) } else { 0.0 };
    (source_bytes as f64 * (1.0 - done)).round() as u64
}

impl DiskCheckJob {
    /// Chemin réellement écrit par l'encodage : la bibliothèque en cas d'écriture directe, sinon la
    /// sortie prévue. Lit le disque (fusion de dossiers, existence du nom) ; ne crée rien.
    pub fn write_path(&self) -> String {
        crate::services::library_sort::staging_target(
            &self.library_sort,
            Path::new(&self.output_path),
            Path::new(&self.input_path),
        )
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|| self.output_path.clone())
    }

    /// Second chemin écrit plus tard, en validation « après » : la bibliothèque, où le fichier est copié après la
    /// validation de fin de lot (il occupe d'abord le dossier de sortie). `None` si le rangement n'est pas différé ou
    /// s'il reste sur le même volume que la sortie (simple renommage, rien de plus à écrire).
    pub fn later_write_path(&self) -> Option<String> {
        let target = crate::services::library_sort::deferred_target(&self.library_sort, Path::new(&self.output_path))?;
        let target = target.to_string_lossy().into_owned();
        (volume_key(&target) != volume_key(&self.output_path)).then_some(target)
    }
}

/// Un job pour l'aperçu du lot dans l'interface (avant lancement) : uniquement
/// ce qu'il faut pour estimer taille et durée, sans chemins ni accès disque.
#[derive(Deserialize, Clone, Debug, Default)]
pub struct EstimateJob {
    /// Taille de la source en Mo.
    #[serde(default)]
    pub size_mb: f64,
    /// "encode" | "copy"
    #[serde(default)]
    pub video_mode: String,
    #[serde(default)]
    pub crf: u32,
    #[serde(default)]
    pub preset: String,
    /// Codec cible ("hevc" | "h264") ; vide / absent → "hevc". Voir `history_codec`.
    #[serde(default)]
    pub video_codec: String,
    /// Durée de la vidéo source (s).
    #[serde(default)]
    pub duration_secs: f64,
    /// Source déjà compacte (HEVC / AV1 à faible débit) : voir `low_gain_ratio`.
    #[serde(default)]
    pub source_compact: bool,
    /// Taille de sortie mesurée sur CE fichier avec ces réglages (essai ou encodage déjà fait), en Mo.
    #[serde(default)]
    pub measured_mb: Option<f64>,
}

impl EstimateJob {
    /// Ratio mesuré sur ce fichier : il remplace la moyenne de l'historique.
    pub fn measured_ratio(&self) -> Option<RatioEstimate> {
        let out = self.measured_mb.filter(|m| m.is_finite() && *m > 0.0)?;
        if self.video_mode == "copy" || !self.size_mb.is_finite() || self.size_mb <= 0.0 {
            return None;
        }
        let r = out / self.size_mb;
        Some(RatioEstimate { expected: r, pessimistic: r, sessions_used: 0, files_used: 1, exact_settings: true, from_defaults: false, low_gain: false })
    }
}

/// Codec servant de clé à l'historique : "h264" reste "h264", tout le reste (vide, absent,
/// inconnu) vaut "hevc" — c'est ce qu'écrivent les anciennes lignes (défaut de colonne).
pub fn history_codec(raw: &str) -> &'static str {
    if raw.trim().eq_ignore_ascii_case("h264") { "h264" } else { "hevc" }
}

/// Aperçu du lot : taille de sortie et durée estimées.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct BatchEstimate {
    pub source_bytes: u64,
    /// `None` = pas d'historique pour estimer la taille.
    pub expected_bytes: Option<u64>,
    pub worst_bytes: Option<u64>,
    pub ratio: Option<RatioEstimate>,
    pub time: Option<TimeEstimate>,
    /// Fichiers déjà compacts comptés sans aucun gain (voir `low_gain_ratio`).
    pub low_gain_jobs: usize,
}

/// Un job dont la taille source est connue.
#[derive(Clone, Debug)]
pub struct JobSize {
    pub output_path: String,
    pub source_bytes: u64,
    pub video_copy: bool,
    /// Ratio propre aux réglages de ce job ; `None` = celui du lot (`build_report`).
    pub ratio: Option<RatioEstimate>,
}

/// Résumé d'une session passée : nombre de fichiers et gain moyen en %
/// (`ratio_pct` de `encode_sessions` = (orig - encodé) / orig × 100).
#[derive(Clone, Copy, Debug)]
pub struct SessionSample {
    pub files: u32,
    pub gain_pct: f64,
}

/// Un fichier déjà encodé avec les réglages du lot (ligne de `encoded_files`).
#[derive(Clone, Copy, Debug)]
pub struct FileSample {
    pub original_mb: f64,
    pub encoded_mb: f64,
}

/// Un fichier déjà encodé : durée de la vidéo et temps d'encodage réel.
#[derive(Clone, Copy, Debug)]
pub struct TimeSample {
    pub duration_s: f64,
    pub encode_secs: f64,
}

/// Estimation de la durée totale d'un lot.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct TimeEstimate {
    /// Durée attendue du lot (secondes d'horloge).
    pub expected_secs: f64,
    /// Scénario prudent (90ᵉ percentile pondéré, ≥ 15 % au-dessus).
    pub pessimistic_secs: f64,
    pub files_used: u32,
    /// `true` : fichiers encodés avec les mêmes réglages que le lot.
    pub exact_settings: bool,
    /// Jobs pris en compte dans l'estimation (mode encodage, durée connue).
    pub jobs_counted: usize,
    /// Jobs exclus : mode copie ou durée inconnue (temps non estimé).
    pub jobs_skipped: usize,
}

/// Ratios estimés, exprimés en « taille encodée / taille source ».
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct RatioEstimate {
    /// Ratio moyen pondéré par le nombre de fichiers.
    pub expected: f64,
    /// Scénario prudent (90ᵉ percentile pondéré, plafonné à 1.0).
    pub pessimistic: f64,
    /// 0 quand l'estimation vient de fichiers à réglages identiques.
    pub sessions_used: usize,
    pub files_used: u32,
    /// `true` : calculé sur des fichiers encodés avec le même CRF, preset et
    /// mode vidéo que le lot. `false` : moyenne de sessions aux réglages mélangés.
    pub exact_settings: bool,
    /// `true` : aucune mesure derrière, valeur INDICATIVE tirée du codec et du CRF (`default_ratio`).
    /// Sert à l'affichage seulement : elle n'entre jamais dans le verdict d'espace disque.
    pub from_defaults: bool,
    /// `true` : source déjà compacte, sans mesure comparable. Aucun gain n'est annoncé ni compté ;
    /// l'interface dit « gain faible probable » au lieu d'un pourcentage.
    pub low_gain: bool,
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DiskLevel {
    /// Même le scénario pessimiste tient (marge comprise).
    Ok,
    /// L'estimation moyenne tient, mais pas le scénario pessimiste.
    Tight,
    /// L'estimation moyenne ne tient déjà pas.
    Insufficient,
    /// Espace libre illisible, ou aucun historique et pas de certitude.
    Unknown,
}

impl DiskLevel {
    fn severity(self) -> u8 {
        match self {
            DiskLevel::Ok => 0,
            DiskLevel::Unknown => 1,
            DiskLevel::Tight => 2,
            DiskLevel::Insufficient => 3,
        }
    }
}

#[derive(Serialize, Clone, Debug)]
pub struct VolumeReport {
    /// Clé du volume : "C:", "\\\\serveur\\partage" ou "/".
    pub volume: String,
    /// Dossier de sortie du premier job de ce volume (affichage).
    pub dir: String,
    pub free_bytes: Option<u64>,
    /// Capacité du volume (affichage seul, voir `fill_capacities`) ; `None` si illisible.
    pub total_bytes: Option<u64>,
    pub jobs: usize,
    pub source_bytes: u64,
    pub expected_bytes: u64,
    pub worst_bytes: u64,
    pub level: DiskLevel,
}

#[derive(Serialize, Clone, Debug)]
pub struct DiskCheckReport {
    /// Pire niveau parmi les volumes.
    pub level: DiskLevel,
    pub volumes: Vec<VolumeReport>,
    /// `None` = aucun historique exploitable.
    pub ratio: Option<RatioEstimate>,
    pub margin_bytes: u64,
    /// Fichiers source illisibles, exclus du calcul.
    pub unreadable_inputs: usize,
    /// Noms (sans dossier) des fichiers source illisibles, dans l'ordre du lot.
    /// Rempli par la commande ; peut être plus court que `unreadable_inputs`.
    pub unreadable_names: Vec<String>,
    /// `None` = pas assez d'historique pour estimer la durée.
    pub time: Option<TimeEstimate>,
}

// ── Estimation à partir de l'historique ───────────────────────────────────────

/// Moyenne pondérée + 90ᵉ percentile pondéré sur des points (ratio, poids).
fn summarize(
    mut pts: Vec<(f64, f64)>,
    sessions_used: usize,
    files_used: u32,
    exact_settings: bool,
) -> Option<RatioEstimate> {
    if pts.is_empty() {
        return None;
    }

    let total_w: f64 = pts.iter().map(|p| p.1).sum();
    let expected = pts.iter().map(|(r, w)| r * w).sum::<f64>() / total_w;

    pts.sort_by(|a, b| a.0.total_cmp(&b.0));
    let threshold = total_w * 0.9;
    let mut acc = 0.0;
    let mut p90 = pts[pts.len() - 1].0;
    for (r, w) in &pts {
        acc += w;
        if acc >= threshold {
            p90 = *r;
            break;
        }
    }

    let pessimistic = p90
        .max(expected * PESSIMISTIC_FACTOR)
        .min(1.0)
        .max(expected);

    Some(RatioEstimate {
        expected,
        pessimistic,
        sessions_used,
        files_used,
        exact_settings,
        from_defaults: false,
        low_gain: false,
    })
}

// ── Valeurs par défaut (aucun historique) ─────────────────────────────────────

/// Repère : un HEVC (NVENC) à ce CQ sort à `DEFAULT_REF_RATIO` de la source (tranche « Général »).
const DEFAULT_REF_CRF: f64 = 24.0;
const DEFAULT_REF_RATIO: f64 = 0.40;
/// Le débit double (ou est divisé par deux) tous les ~6 points de CQ.
const DEFAULT_CRF_HALVING: f64 = 6.0;
/// À valeur de CQ égale, le H.264 donne un fichier ~30 % plus gros que le HEVC.
const DEFAULT_H264_FACTOR: f64 = 1.3;
const DEFAULT_MIN_RATIO: f64 = 0.08;
const DEFAULT_MAX_RATIO: f64 = 0.90;
/// Plus large que `PESSIMISTIC_FACTOR` : aucune mesure ne cadre l'estimation.
const DEFAULT_PESSIMISTIC_FACTOR: f64 = 1.6;

/// Ratio indicatif « encodé / source » quand l'historique est vide : décroît avec le CRF
/// (×½ tous les ~6 points), le H.264 pèse plus lourd que le HEVC. `crf` = 0 (absent) → repère.
/// Ordre de grandeur seulement : la taille réelle dépend surtout de la source (remux, WEB-DL…),
/// d'où un pire cas très au-dessus de l'attendu. Dès que l'historique suffit, il le remplace.
pub fn default_ratio(codec: &str, crf: u32) -> RatioEstimate {
    let crf = if crf == 0 { DEFAULT_REF_CRF } else { f64::from(crf) };
    let mut expected = DEFAULT_REF_RATIO * 2f64.powf(-(crf - DEFAULT_REF_CRF) / DEFAULT_CRF_HALVING);
    if history_codec(codec) == "h264" {
        expected *= DEFAULT_H264_FACTOR;
    }
    let expected = expected.clamp(DEFAULT_MIN_RATIO, DEFAULT_MAX_RATIO);
    let pessimistic = (expected * DEFAULT_PESSIMISTIC_FACTOR).min(1.0).max(expected);
    RatioEstimate {
        expected,
        pessimistic,
        sessions_used: 0,
        files_used: 0,
        exact_settings: false,
        from_defaults: true,
        low_gain: false,
    }
}

/// Source déjà compacte et aucun fichier comparable dans l'historique : l'historique des autres
/// sources annoncerait un gain qui n'arrivera pas. On compte une sortie de la taille de la source,
/// et un pire cas au-dessus (un H.264 fait à partir d'un HEVC grossit nettement) : le contrôle
/// d'espace disque reste prudent.
pub fn low_gain_ratio(codec: &str) -> RatioEstimate {
    RatioEstimate {
        expected: 1.0,
        pessimistic: if history_codec(codec) == "h264" { MAX_RATIO } else { PESSIMISTIC_FACTOR },
        sessions_used: 0,
        files_used: 0,
        exact_settings: false,
        from_defaults: false,
        low_gain: true,
    }
}

/// Calcule les ratios attendu / pessimiste à partir des sessions passées.
///
/// Chaque session pèse autant que son nombre de fichiers. Renvoie `None` s'il
/// n'y a aucune session exploitable. Les réglages (CRF, preset…) peuvent
/// différer d'une session à l'autre : c'est le repli quand il n'y a pas assez
/// de fichiers à réglages identiques (voir `estimate_ratio_same_settings`).
pub fn estimate_ratio(samples: &[SessionSample]) -> Option<RatioEstimate> {
    let pts: Vec<(f64, f64)> = samples
        .iter()
        .filter(|s| s.files > 0 && s.gain_pct.is_finite())
        .map(|s| {
            let ratio = (1.0 - s.gain_pct / 100.0).clamp(MIN_RATIO, MAX_RATIO);
            (ratio, s.files as f64)
        })
        .collect();
    let files_used = pts.iter().map(|p| p.1 as u32).sum();
    let sessions_used = pts.len();
    summarize(pts, sessions_used, files_used, false)
}

/// Estimation à partir de fichiers encodés avec **les mêmes réglages** que le lot.
///
/// Chaque fichier pèse sa taille source : la moyenne pondérée vaut alors
/// « Σ encodé / Σ source », ce qui est exactement ce qu'on applique aux octets
/// du lot. Renvoie `None` sous `MIN_SAME_SETTINGS_FILES` fichiers exploitables.
pub fn estimate_ratio_same_settings(samples: &[FileSample]) -> Option<RatioEstimate> {
    let pts: Vec<(f64, f64)> = samples
        .iter()
        .filter(|f| {
            f.original_mb.is_finite()
                && f.original_mb > 0.0
                && f.encoded_mb.is_finite()
                && f.encoded_mb > 0.0
        })
        .map(|f| ((f.encoded_mb / f.original_mb).clamp(MIN_RATIO, MAX_RATIO), f.original_mb))
        .collect();
    if pts.len() < MIN_SAME_SETTINGS_FILES {
        return None;
    }
    let files_used = pts.len() as u32;
    summarize(pts, 0, files_used, true)
}

/// Estimation pour un CRF donné à partir de tous les fichiers du même codec, chacun ramené à ce CRF.
///
/// Une seule réserve de mesures pour tous les CRF, pondérée par la seule taille source : l'estimation baisse donc
/// toujours quand le CRF monte (deux échantillons différents pour deux CRF voisins pouvaient dire l'inverse).
/// `same_settings` : combien de ces fichiers ont exactement les réglages demandés. Sous `MIN_SAME_SETTINGS_FILES`, rien ne
/// cadre vraiment l'estimation : pire cas plus large.
pub fn estimate_ratio_at_crf(samples: &[(FileSample, u32)], crf: u32, same_settings: usize) -> Option<RatioEstimate> {
    let pts: Vec<(f64, f64)> = samples
        .iter()
        .filter(|(f, _)| f.original_mb.is_finite() && f.original_mb > 0.0 && f.encoded_mb.is_finite() && f.encoded_mb > 0.0)
        .map(|(f, at)| {
            let scale = if crf == 0 || *at == 0 { 1.0 } else { 2f64.powf((f64::from(*at) - f64::from(crf)) / DEFAULT_CRF_HALVING) };
            ((f.encoded_mb / f.original_mb * scale).clamp(MIN_RATIO, MAX_RATIO), f.original_mb)
        })
        .collect();
    let files_used = pts.len() as u32;
    let exact = same_settings == pts.len() && same_settings >= MIN_SAME_SETTINGS_FILES;
    let mut r = summarize(pts, 0, files_used, exact)?;
    if same_settings < MIN_SAME_SETTINGS_FILES {
        r.pessimistic = (r.expected * DEFAULT_PESSIMISTIC_FACTOR).min(1.0).max(r.pessimistic);
    }
    Some(r)
}

/// Ratio global d'un lot dont les fichiers n'ont pas tous les mêmes réglages.
///
/// `parts` = (ratio du job, octets source). La moyenne est pondérée par la taille : appliquée au
/// total du lot, elle redonne la somme des estimations fichier par fichier. L'origine annoncée est
/// celle de la part la moins sûre (indicative, puis sessions, puis fichiers aux mêmes réglages).
pub fn combine_ratios(parts: &[(RatioEstimate, f64)]) -> Option<RatioEstimate> {
    let mut distinct: Vec<&RatioEstimate> = Vec::new();
    for (r, _) in parts {
        if !distinct.contains(&r) {
            distinct.push(r);
        }
    }
    if distinct.len() <= 1 {
        return distinct.first().map(|r| (*r).clone());
    }

    let known: f64 = parts.iter().map(|p| p.1).sum();
    // Tailles inconnues : chaque fichier pèse autant.
    let weight = |w: f64| if known > 0.0 { w } else { 1.0 };
    let total: f64 = parts.iter().map(|p| weight(p.1)).sum();
    let mean = |of: fn(&RatioEstimate) -> f64| parts.iter().map(|(r, w)| of(r) * weight(*w)).sum::<f64>() / total;

    // L'origine annoncée est celle des parts estimées ; les sources compactes sont signalées à part.
    let low_gain = distinct.iter().all(|r| r.low_gain);
    let distinct: Vec<&RatioEstimate> = distinct.into_iter().filter(|r| low_gain || !r.low_gain).collect();
    let from_defaults = distinct.iter().any(|r| r.from_defaults);
    let exact_settings = distinct.iter().all(|r| r.exact_settings);
    let basis = distinct.iter().filter(|r| r.from_defaults == from_defaults && r.exact_settings == exact_settings);
    Some(RatioEstimate {
        expected: mean(|r| r.expected),
        pessimistic: mean(|r| r.pessimistic),
        sessions_used: basis.clone().map(|r| r.sessions_used).sum(),
        files_used: basis.map(|r| r.files_used).sum(),
        exact_settings,
        from_defaults,
        low_gain,
    })
}

/// Durée d'un lot aux réglages variés : `parts` = (estimation du groupe, durée de vidéo du groupe).
///
/// Un groupe sans mesure prend la vitesse moyenne des autres (l'estimation n'est alors plus
/// « aux mêmes réglages »). `None` si aucun groupe n'est mesuré.
pub fn combine_times(
    parts: &[(Option<TimeEstimate>, f64)],
    jobs_counted: usize,
    jobs_skipped: usize,
) -> Option<TimeEstimate> {
    let measured: Vec<(&TimeEstimate, f64)> = parts.iter().filter_map(|(t, d)| t.as_ref().map(|t| (t, *d))).collect();
    let measured_duration: f64 = measured.iter().map(|m| m.1).sum();
    if measured_duration <= 0.0 {
        return None;
    }
    let total_duration: f64 = parts.iter().map(|p| p.1).sum();
    let scale = total_duration / measured_duration;
    let exact_settings = measured.len() == parts.len() && measured.iter().all(|(t, _)| t.exact_settings);
    Some(TimeEstimate {
        expected_secs: measured.iter().map(|(t, _)| t.expected_secs).sum::<f64>() * scale,
        pessimistic_secs: measured.iter().map(|(t, _)| t.pessimistic_secs).sum::<f64>() * scale,
        files_used: if exact_settings {
            measured.iter().map(|(t, _)| t.files_used).sum()
        } else {
            // Les replis partagent le même historique : ne pas le compter plusieurs fois.
            measured.iter().map(|(t, _)| t.files_used).max().unwrap_or(0)
        },
        exact_settings,
        jobs_counted,
        jobs_skipped,
    })
}

/// Estime la durée d'un lot de `total_duration_s` secondes de vidéo à partir de
/// fichiers déjà encodés (idéalement avec les mêmes réglages).
///
/// Le facteur de chaque fichier est `encode_secs / duration_s` ; la moyenne est
/// pondérée par la durée, ce qui revient à « Σ temps / Σ durée ». Renvoie `None`
/// sous `MIN_SAME_SETTINGS_FILES` fichiers exploitables ou sans durée à encoder.
pub fn estimate_time(
    samples: &[TimeSample],
    total_duration_s: f64,
    exact_settings: bool,
    jobs_counted: usize,
    jobs_skipped: usize,
) -> Option<TimeEstimate> {
    if !(total_duration_s.is_finite() && total_duration_s > 0.0) {
        return None;
    }
    let mut pts: Vec<(f64, f64)> = samples
        .iter()
        .filter(|t| {
            t.duration_s.is_finite()
                && t.duration_s > 0.0
                && t.encode_secs.is_finite()
                && t.encode_secs > 0.0
        })
        .map(|t| {
            (
                (t.encode_secs / t.duration_s).clamp(MIN_TIME_FACTOR, MAX_TIME_FACTOR),
                t.duration_s,
            )
        })
        .collect();
    if pts.len() < MIN_SAME_SETTINGS_FILES {
        return None;
    }

    let total_w: f64 = pts.iter().map(|p| p.1).sum();
    let factor = pts.iter().map(|(f, w)| f * w).sum::<f64>() / total_w;
    let files_used = pts.len() as u32;

    pts.sort_by(|a, b| a.0.total_cmp(&b.0));
    let threshold = total_w * 0.9;
    let mut acc = 0.0;
    let mut p90 = pts[pts.len() - 1].0;
    for (f, w) in &pts {
        acc += w;
        if acc >= threshold {
            p90 = *f;
            break;
        }
    }

    let expected_secs = factor * total_duration_s;
    let pessimistic_secs = (p90 * total_duration_s)
        .max(expected_secs * PESSIMISTIC_FACTOR)
        .max(expected_secs);

    Some(TimeEstimate {
        expected_secs,
        pessimistic_secs,
        files_used,
        exact_settings,
        jobs_counted,
        jobs_skipped,
    })
}

/// Totaux de taille du lot : (source, attendu, pessimiste) en octets.
///
/// Un job en mode copie compte 1.0 (sortie ≈ source). `expected`/`worst` valent
/// `None` s'il n'y a pas de ratio et qu'au moins un job est ré-encodé.
pub fn size_totals(
    jobs: &[EstimateJob],
    ratio: Option<&RatioEstimate>,
) -> (u64, Option<u64>, Option<u64>) {
    let mut source = 0u64;
    let mut expected = 0u64;
    let mut worst = 0u64;
    let mut unknown = false;
    for j in jobs {
        let bytes = if j.size_mb.is_finite() && j.size_mb > 0.0 {
            (j.size_mb * 1_048_576.0) as u64
        } else {
            0
        };
        source += bytes;
        if j.video_mode == "copy" {
            expected += bytes;
            worst += bytes;
        } else if let Some(r) = ratio {
            expected += scale(bytes, r.expected);
            worst += scale(bytes, r.pessimistic);
        } else {
            unknown = true;
        }
    }
    if unknown {
        (source, None, None)
    } else {
        (source, Some(expected), Some(worst))
    }
}

// ── Volumes ───────────────────────────────────────────────────────────────────

fn is_drive_prefix(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() >= 2 && b[0].is_ascii_alphabetic() && b[1] == b':'
}

/// Clé de volume d'un chemin, indépendante de la plateforme :
/// `C:\x` → "C:", `\\?\D:\x` → "D:", `\\srv\share\x` → "\\\\srv\\share",
/// tout le reste → "/".
pub fn volume_key(path: &str) -> String {
    let p = path.trim();
    if is_drive_prefix(p) {
        return format!("{}:", p.as_bytes()[0].to_ascii_uppercase() as char);
    }

    let norm = p.replace('\\', "/");
    if let Some(rest) = norm.strip_prefix("//") {
        // Préfixes « verbatim » / device : \\?\C:\… , \\?\UNC\srv\share\…
        let rest = rest
            .strip_prefix("?/")
            .or_else(|| rest.strip_prefix("./"))
            .unwrap_or(rest);
        if is_drive_prefix(rest) {
            return format!("{}:", rest.as_bytes()[0].to_ascii_uppercase() as char);
        }
        let rest = rest
            .strip_prefix("UNC/")
            .or_else(|| rest.strip_prefix("unc/"))
            .unwrap_or(rest);
        let mut parts = rest.split('/').filter(|s| !s.is_empty());
        if let Some(server) = parts.next() {
            let share = parts.next().unwrap_or("");
            return format!("\\\\{}\\{}", server.to_lowercase(), share.to_lowercase());
        }
    }
    "/".to_string()
}

/// Plus proche dossier existant au-dessus du fichier de sortie (le dossier
/// de sortie peut ne pas encore exister : FFmpeg / l'app le crée plus tard).
fn existing_ancestor(output_path: &str) -> Option<PathBuf> {
    let mut cur = Path::new(output_path).parent()?.to_path_buf();
    loop {
        if cur.is_dir() {
            return Some(cur);
        }
        if !cur.pop() {
            return None;
        }
    }
}

/// Espace disponible (octets) sur le volume qui accueillera `output_path`.
/// `None` si le volume est illisible (disque déconnecté, droits, réseau…).
pub fn free_space_for_output(output_path: &str) -> Option<u64> {
    let dir = existing_ancestor(output_path)?;
    fs4::available_space(&dir).ok()
}

/// Espace disponible et taille totale (octets) du volume qui accueillera `output_path`.
/// `None` si le volume est illisible.
pub fn space_for_output(output_path: &str) -> Option<(u64, u64)> {
    let dir = existing_ancestor(output_path)?;
    Some((fs4::available_space(&dir).ok()?, fs4::total_space(&dir).ok()?))
}

/// Capacité de chaque volume du rapport. N'entre pas dans le verdict : sert à la barre d'occupation de « Lot en cours ».
pub fn fill_capacities(report: &mut DiskCheckReport) {
    for v in &mut report.volumes {
        // `existing_ancestor` part du dossier parent : on lui donne un fichier de ce dossier.
        let sample = Path::new(&v.dir).join("_");
        v.total_bytes = sample.to_str().and_then(space_for_output).map(|(_, total)| total);
    }
}

fn parent_display(output_path: &str) -> String {
    Path::new(output_path)
        .parent()
        .map(|p| p.display().to_string())
        .unwrap_or_default()
}

// ── Verdict ───────────────────────────────────────────────────────────────────

fn scale(bytes: u64, ratio: f64) -> u64 {
    (bytes as f64 * ratio).ceil() as u64
}

fn level_for(free: Option<u64>, expected: u64, worst: u64, has_history: bool) -> DiskLevel {
    let Some(free) = free else {
        return DiskLevel::Unknown;
    };
    let avail = free.saturating_sub(SAFETY_MARGIN_BYTES);

    if !has_history {
        // Sans historique on ne sait rien du ratio : seule la borne « aucune
        // compression » (sortie = source, déjà comptée dans `worst`) est certaine. Si elle
        // tient → Ok, sinon on ne peut rien affirmer → Unknown (jamais de blocage).
        return if avail >= worst { DiskLevel::Ok } else { DiskLevel::Unknown };
    }

    if avail >= worst {
        DiskLevel::Ok
    } else if avail >= expected {
        DiskLevel::Tight
    } else {
        DiskLevel::Insufficient
    }
}

/// Construit le rapport complet. Chaque job compte avec son propre ratio (`JobSize::ratio`) ;
/// `ratio` sert à ceux qui n'en ont pas, et au rapport si aucun job n'en a. `free_of` reçoit un chemin de sortie et
/// renvoie l'espace libre de son volume (injectable pour les tests).
pub fn build_report(
    jobs: &[JobSize],
    ratio: Option<RatioEstimate>,
    free_of: impl Fn(&str) -> Option<u64>,
    unreadable_inputs: usize,
) -> DiskCheckReport {
    // Une valeur par défaut (sans historique) reste indicative : ni les volumes ni le verdict n'en tiennent
    // compte (comportement inchangé : jamais de blocage sur une supposition), elle ne sert qu'à l'affichage.
    let measured_of = |j: &JobSize| j.ratio.as_ref().or(ratio.as_ref()).filter(|r| !r.from_defaults).cloned();
    let any_measured = ratio.as_ref().is_some_and(|r| !r.from_defaults) || jobs.iter().any(|j| measured_of(j).is_some());

    // volume → (chemin d'un job représentatif, nb jobs, source, attendu, pessimiste, tout est mesuré)
    let mut groups: BTreeMap<String, (String, usize, u64, u64, u64, bool)> = BTreeMap::new();

    for job in jobs {
        let (r_exp, r_worst, known) = if job.video_copy {
            (1.0, 1.0, true)
        } else if let Some(r) = measured_of(job) {
            (r.expected, r.pessimistic, true)
        } else {
            (1.0, 1.0, false)
        };
        let g = groups
            .entry(volume_key(&job.output_path))
            .or_insert_with(|| (job.output_path.clone(), 0, 0, 0, 0, any_measured));
        g.1 += 1;
        g.2 += job.source_bytes;
        g.3 += scale(job.source_bytes, r_exp);
        g.4 += scale(job.source_bytes, r_worst);
        g.5 &= known;
    }

    let volumes: Vec<VolumeReport> = groups
        .into_iter()
        .map(|(volume, (sample, jobs, source, expected, worst, has_history))| {
            let free = free_of(&sample);
            VolumeReport {
                level: level_for(free, expected, worst, has_history),
                dir: parent_display(&sample),
                free_bytes: free,
                total_bytes: None,
                volume,
                jobs,
                source_bytes: source,
                expected_bytes: expected,
                worst_bytes: worst,
            }
        })
        .collect();

    let level = volumes
        .iter()
        .map(|v| v.level)
        .max_by_key(|l| l.severity())
        .unwrap_or(DiskLevel::Ok);

    let own: Vec<(RatioEstimate, f64)> = jobs
        .iter()
        .filter(|j| !j.video_copy)
        .filter_map(|j| j.ratio.clone().map(|r| (r, j.source_bytes as f64)))
        .collect();

    DiskCheckReport {
        level,
        volumes,
        ratio: combine_ratios(&own).or(ratio),
        margin_bytes: SAFETY_MARGIN_BYTES,
        unreadable_inputs,
        unreadable_names: Vec::new(),
        time: None,
    }
}