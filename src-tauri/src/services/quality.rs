//! Score de qualité vidéo optionnel (VMAF ou SSIM) d'un fichier encodé.
//!
//! # Principe
//! Le score compare la SORTIE (« distorted ») à la SOURCE (« reference »). Il ne peut donc
//! être calculé qu'une fois la sortie écrite : ce n'est pas un filtre inséré dans la commande
//! d'encodage (qui n'a pas, à ce moment, de flux « encodé » à comparer), mais une **seconde
//! exécution FFmpeg** lancée juste après l'encodage :
//!
//! ```text
//! ffmpeg -hide_banner -nostdin -i <sortie> -i <source> -filter_complex
//!   "[0:v:0]setpts=PTS-STARTPTS[dist];[1:v:0]setpts=PTS-STARTPTS[ref];[dist][ref]libvmaf=n_threads=8"
//!   -an -sn -dn -f null -
//! ```
//!
//! Le score final est imprimé par FFmpeg sur stderr (`VMAF score: 95.12`, ou
//! `SSIM Y:… U:… V:… All:0.98 (17.2)`) ; `parse_quality_score` l'extrait.
//!
//! Désactivé par défaut (`quality_metric` absent / `"none"`) : aucun effet sur le comportement
//! historique. Un échec du calcul n'échoue jamais l'encodage (score `None` + avertissement).
//!
//! `build_quality_args` et `parse_quality_score` sont des fonctions pures (testables sans FFmpeg).

use std::process::Stdio;
use std::sync::atomic::Ordering;
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

use crate::state::{CANCEL, CHILD_PID, SKIP};

/// Métrique de qualité demandée. Toute valeur inconnue est traitée comme `None`
/// (jamais de calcul coûteux « par surprise »).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum QualityMetric {
    None,
    Vmaf,
    Ssim,
}

impl QualityMetric {
    /// Valeurs du contrat JSON : `"none" | "vmaf" | "ssim"` (insensible à la casse/espaces).
    pub fn parse(raw: Option<&str>) -> Self {
        match raw.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
            Some("vmaf") => Self::Vmaf,
            Some("ssim") => Self::Ssim,
            _ => Self::None,
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::None => "none",
            Self::Vmaf => "vmaf",
            Self::Ssim => "ssim",
        }
    }

    pub fn is_enabled(self) -> bool {
        self != Self::None
    }
}

<<<<<<< HEAD
#[allow(dead_code)]
=======
>>>>>>> 7b67f2831d4e9201b78373ac24d1d65bfcc5f309
/// Normalise une valeur brute vers la forme canonique du contrat (`"none"` si inconnue).
pub fn normalize_metric(raw: Option<&str>) -> &'static str {
    QualityMetric::parse(raw).as_str()
}

/// Commande FFmpeg de calcul du score : `output` (distorted) comparée à `source` (reference).
/// Renvoie `None` si la métrique est `None`.
///
/// `n_threads` ne sert qu'à VMAF (borné à ≥ 1). `-an -sn -dn` évite de décoder audio / ST
/// vers le muxer `null`.
pub fn build_quality_args(
    metric: QualityMetric,
    output: &str,
    source: &str,
    n_threads: usize,
) -> Option<Vec<String>> {
    let compare = match metric {
        QualityMetric::None => return None,
        QualityMetric::Vmaf => format!("libvmaf=n_threads={}", n_threads.max(1)),
        QualityMetric::Ssim => "ssim".to_string(),
    };
    // Premier input = distorted, second = reference (ordre attendu par libvmaf et ssim).
    // `setpts` aligne les deux horloges (un MKV encodé peut démarrer à un PTS différent).
    let graph = format!(
        "[0:v:0]setpts=PTS-STARTPTS[dist];[1:v:0]setpts=PTS-STARTPTS[ref];[dist][ref]{compare}"
    );
    Some(vec![
        "-hide_banner".into(),
        "-nostdin".into(),
        "-i".into(), output.to_string(),
        "-i".into(), source.to_string(),
        "-filter_complex".into(), graph,
        "-an".into(), "-sn".into(), "-dn".into(),
        "-f".into(), "null".into(),
        "-".into(),
    ])
}

/// Extrait le score final de la sortie (stderr) de FFmpeg.
///
/// - VMAF : dernière ligne contenant `VMAF score` (`: 95.12` ou `= 95.12`) → `0..=100`.
/// - SSIM : dernière ligne contenant `SSIM` et `All:` → valeur après `All:` → `0..=1`.
///
/// `None` si la ligne est absente, illisible, non finie ou hors plage.
pub fn parse_quality_score(metric: QualityMetric, text: &str) -> Option<f32> {
    match metric {
        QualityMetric::None => None,
        QualityMetric::Vmaf => text
            .lines()
            .rev()
            .find_map(|l| {
                let rest = &l[l.find("VMAF score")? + "VMAF score".len()..];
                first_number(rest.trim_start_matches(|c: char| c == ':' || c == '=' || c.is_whitespace()))
            })
            .filter(|v| (0.0..=100.0).contains(v)),
        QualityMetric::Ssim => text
            .lines()
            .rev()
            .find_map(|l| {
                if !l.contains("SSIM") {
                    return None;
                }
                let rest = &l[l.find("All:")? + "All:".len()..];
                first_number(rest)
            })
            .filter(|v| (0.0..=1.0).contains(v)),
    }
}

/// Premier jeton numérique (`[0-9.+-eE]`) d'une chaîne, converti en `f32` fini.
fn first_number(s: &str) -> Option<f32> {
    let token: String = s
        .trim_start()
        .chars()
        .take_while(|c| c.is_ascii_digit() || matches!(c, '.' | '-' | '+' | 'e' | 'E'))
        .collect();
    token.parse::<f32>().ok().filter(|v| v.is_finite())
}

/// Message lisible si FFmpeg indique que le filtre n'existe pas dans ce build.
pub fn missing_filter_message(metric: QualityMetric, text: &str) -> Option<String> {
    if !text.contains("No such filter") {
        return None;
    }
    Some(match metric {
        QualityMetric::Vmaf => "Ce build de FFmpeg n'inclut pas libvmaf : score VMAF indisponible (utilisez un build « full » ou la métrique SSIM).".to_string(),
        _ => "Filtre de qualité indisponible dans ce build de FFmpeg.".to_string(),
    })
}

/// Moyenne des scores d'une session (`None` si aucun score).
pub fn mean_score(scores: &[f32]) -> Option<f32> {
    if scores.is_empty() {
        return None;
    }
    Some(scores.iter().sum::<f32>() / scores.len() as f32)
}

/// Lance FFmpeg et renvoie le score. Annulable : `CANCEL` / `SKIP` tuent le process
/// (le calcul peut durer aussi longtemps que l'encodage). Le PID est publié dans `CHILD_PID`
/// pour que pause / kill / skip agissent aussi sur cette étape.
pub async fn compute_quality_score(
    ffmpeg: &std::path::Path,
    metric: QualityMetric,
    output: &str,
    source: &str,
) -> Result<f32, String> {
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4);
    let args = build_quality_args(metric, output, source, threads)
        .ok_or_else(|| "aucune métrique de qualité demandée".to_string())?;

    let mut cmd = Command::new(ffmpeg);
    cmd.args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);

    let mut child = cmd.spawn().map_err(|e| format!("lancement de FFmpeg impossible : {e}"))?;
    if let Some(pid) = child.id() {
        CHILD_PID.store(pid, Ordering::Release);
    }

    // Stderr borné : on ne garde que les dernières lignes (le score est à la fin).
    const MAX_LINES: usize = 200;
    let stderr = child.stderr.take().ok_or("stderr indisponible")?;
    let reader_task = tokio::spawn(async move {
        let mut ring = std::collections::VecDeque::<String>::with_capacity(MAX_LINES + 1);
        let mut lines = BufReader::new(stderr).lines();
        while let Ok(Some(l)) = lines.next_line().await {
            if ring.len() >= MAX_LINES {
                ring.pop_front();
            }
            ring.push_back(l);
        }
        ring.into_iter().collect::<Vec<_>>().join("\n")
    });

    let mut aborted = false;
    let status = loop {
        tokio::select! {
            r = child.wait() => break r,
            _ = tokio::time::sleep(Duration::from_millis(250)) => {
                if CANCEL.load(Ordering::Relaxed) || SKIP.load(Ordering::Relaxed) {
                    let _ = child.kill().await;
                    aborted = true;
                    break child.wait().await;
                }
            }
        }
    };
    CHILD_PID.store(u32::MAX, Ordering::Release);
    let log = reader_task.await.unwrap_or_default();

    if aborted {
        return Err("calcul interrompu".into());
    }
    if let Some(msg) = missing_filter_message(metric, &log) {
        return Err(msg);
    }
    match status {
        Ok(s) if s.success() => parse_quality_score(metric, &log)
            .ok_or_else(|| "score introuvable dans la sortie de FFmpeg".to_string()),
        Ok(s) => Err(format!("FFmpeg a échoué ({s}) pendant le calcul du score")),
        Err(e) => Err(format!("attente de FFmpeg impossible : {e}")),
    }
}
