//! Vérification de l'espace disque avant le lancement d'un lot d'encodage.
//!
//! # Principe
//! 1. On estime le ratio « taille encodée / taille source » à partir de
//!    l'historique SQLite (`encode_sessions`, voir `commands::disk`).
//! 2. On applique ce ratio à la taille des fichiers du lot, volume par volume
//!    (les sorties s'accumulent : la file est séquentielle, rien n'est supprimé
//!    entre deux fichiers).
//! 3. On compare à l'espace libre réel du volume de sortie, en gardant une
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
}

/// Un job dont la taille source est connue.
#[derive(Clone, Debug)]
pub struct JobSize {
    pub output_path: String,
    pub source_bytes: u64,
    pub video_copy: bool,
}

/// Résumé d'une session passée : nombre de fichiers et gain moyen en %
/// (`ratio_pct` de `encode_sessions` = (orig - encodé) / orig × 100).
#[derive(Clone, Copy, Debug)]
pub struct SessionSample {
    pub files: u32,
    pub gain_pct: f64,
}

/// Ratios estimés, exprimés en « taille encodée / taille source ».
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct RatioEstimate {
    /// Ratio moyen pondéré par le nombre de fichiers.
    pub expected: f64,
    /// Scénario prudent (90ᵉ percentile pondéré, plafonné à 1.0).
    pub pessimistic: f64,
    pub sessions_used: usize,
    pub files_used: u32,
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
}

// ── Estimation à partir de l'historique ───────────────────────────────────────

/// Calcule les ratios attendu / pessimiste à partir des sessions passées.
///
/// Chaque session pèse autant que son nombre de fichiers. Renvoie `None` s'il
/// n'y a aucune session exploitable.
pub fn estimate_ratio(samples: &[SessionSample]) -> Option<RatioEstimate> {
    let mut pts: Vec<(f64, f64)> = samples
        .iter()
        .filter(|s| s.files > 0 && s.gain_pct.is_finite())
        .map(|s| {
            let ratio = (1.0 - s.gain_pct / 100.0).clamp(MIN_RATIO, MAX_RATIO);
            (ratio, s.files as f64)
        })
        .collect();
    if pts.is_empty() {
        return None;
    }

    let total_w: f64 = pts.iter().map(|p| p.1).sum();
    let expected = pts.iter().map(|(r, w)| r * w).sum::<f64>() / total_w;
    let files_used = pts.iter().map(|p| p.1 as u32).sum();

    // 90ᵉ percentile pondéré.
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
        sessions_used: pts.len(),
        files_used,
    })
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

fn level_for(free: Option<u64>, expected: u64, worst: u64, has_history: bool, source: u64) -> DiskLevel {
    let Some(free) = free else {
        return DiskLevel::Unknown;
    };
    let avail = free.saturating_sub(SAFETY_MARGIN_BYTES);

    if !has_history {
        // Sans historique on ne sait rien du ratio : seule la borne « aucune
        // compression » (sortie = source) est certaine. Si elle tient → Ok,
        // sinon on ne peut rien affirmer → Unknown (jamais de blocage).
        return if avail >= source { DiskLevel::Ok } else { DiskLevel::Unknown };
    }

    if avail >= worst {
        DiskLevel::Ok
    } else if avail >= expected {
        DiskLevel::Tight
    } else {
        DiskLevel::Insufficient
    }
}

/// Construit le rapport complet. `free_of` reçoit un chemin de sortie et
/// renvoie l'espace libre de son volume (injectable pour les tests).
pub fn build_report(
    jobs: &[JobSize],
    ratio: Option<RatioEstimate>,
    free_of: impl Fn(&str) -> Option<u64>,
    unreadable_inputs: usize,
) -> DiskCheckReport {
    // volume → (chemin d'un job représentatif, nb jobs, source, attendu, pessimiste)
    let mut groups: BTreeMap<String, (String, usize, u64, u64, u64)> = BTreeMap::new();

    for job in jobs {
        let (r_exp, r_worst) = if job.video_copy {
            (1.0, 1.0)
        } else if let Some(r) = &ratio {
            (r.expected, r.pessimistic)
        } else {
            (1.0, 1.0)
        };
        let g = groups
            .entry(volume_key(&job.output_path))
            .or_insert_with(|| (job.output_path.clone(), 0, 0, 0, 0));
        g.1 += 1;
        g.2 += job.source_bytes;
        g.3 += scale(job.source_bytes, r_exp);
        g.4 += scale(job.source_bytes, r_worst);
    }

    let has_history = ratio.is_some();
    let volumes: Vec<VolumeReport> = groups
        .into_iter()
        .map(|(volume, (sample, jobs, source, expected, worst))| {
            let free = free_of(&sample);
            VolumeReport {
                level: level_for(free, expected, worst, has_history, source),
                dir: parent_display(&sample),
                free_bytes: free,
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

    DiskCheckReport {
        level,
        volumes,
        ratio,
        margin_bytes: SAFETY_MARGIN_BYTES,
        unreadable_inputs,
    }
}
