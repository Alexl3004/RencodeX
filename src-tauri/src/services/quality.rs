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
//! # Seuil
//! `quality_threshold_mode` (`"off"` par défaut | `"warn"` | `"fail"`) compare le score à un seuil
//! (`quality_threshold`, à défaut VMAF ≥ 93 / SSIM ≥ 0,98) et produit un critère `quality` du
//! rapport de vérification : `warn` → avertissement, `fail` → échec. Comme `source_action` ne
//! touche la source que si le rapport est `Ok`, un score trop bas protège aussi l'original.
//! Le message propose un CRF plus bas, sauf si la taille estimée dépasserait celle de la source
//! (voir `retry_suggestion`, cohérent avec `services::size_guard`).
//!
//! `build_quality_args` et `parse_quality_score` sont des fonctions pures (testables sans FFmpeg).

use std::process::Stdio;
use std::sync::atomic::Ordering;
use std::time::Duration;

use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

use crate::models::{VerifyCheck, VerifyStatus};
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

#[allow(dead_code)]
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
    ref_size: Option<(u32, u32)>,
    n_threads: usize,
) -> Option<Vec<String>> {
    let compare = match metric {
        QualityMetric::None => return None,
        QualityMetric::Vmaf => format!("libvmaf=n_threads={}", n_threads.max(1)),
        QualityMetric::Ssim => "ssim".to_string(),
    };
    // Premier input = distorted, second = reference (ordre attendu par libvmaf et ssim).
    // `setpts` aligne les deux horloges (un MKV encodé peut démarrer à un PTS différent).
    // `ref_size` (définition de la source, lue par ffprobe) : la sortie y est remise — libvmaf et ssim
    // exigent deux images de même taille, sinon une sortie réduite par le préréglage ferait échouer
    // le calcul (« input width must match »). `scale` simple : valable quelle que soit la version de
    // FFmpeg (`scale2ref` est déprécié, `scale=rw:rh` n'existe que depuis FFmpeg 7.1).
    let scale = scale_to(ref_size);
    let graph = format!(
        "[0:v:0]setpts=PTS-STARTPTS{scale}[dist];[1:v:0]setpts=PTS-STARTPTS[ref];[dist][ref]{compare}"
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

/// Maillon de filtre qui remet la sortie à la définition de la source (vide si inconnue).
fn scale_to(ref_size: Option<(u32, u32)>) -> String {
    match ref_size {
        Some((w, h)) if w > 0 && h > 0 => format!(",scale={w}:{h}:flags=bicubic"),
        _ => String::new(),
    }
}

/// Lit « 1920x1080 » (sortie `ffprobe -show_entries stream=width,height -of csv=p=0:s=x`).
pub fn parse_video_size(text: &str) -> Option<(u32, u32)> {
    let line = text.lines().map(str::trim).find(|l| !l.is_empty())?;
    let (w, h) = line.split_once('x')?;
    let (w, h) = (w.trim().parse::<u32>().ok()?, h.trim().trim_end_matches(',').parse::<u32>().ok()?);
    (w > 0 && h > 0).then_some((w, h))
}

/// Définition de la première piste vidéo (ffprobe) ; `None` si illisible.
async fn video_size(path: &str) -> Option<(u32, u32)> {
    let mut cmd = Command::new(crate::utils::ffprobe_path());
    cmd.args(["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x"])
        .arg(path)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);
    let out = cmd.output().await.ok()?;
    if !out.status.success() {
        return None;
    }
    parse_video_size(&String::from_utf8_lossy(&out.stdout))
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

// ─── Seuil de qualité ───────────────────────────────────────────────────────

/// Que faire quand le score est sous le seuil.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ThresholdMode {
    /// Aucun contrôle (défaut = comportement historique : le score n'est qu'affiché).
    Off,
    /// Critère `quality` en avertissement.
    Warn,
    /// Critère `quality` en échec.
    Fail,
}

impl ThresholdMode {
    /// Valeur inconnue ou vide → `Off` : un job ancien / corrompu garde le comportement historique.
    pub fn parse(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "warn" => Self::Warn,
            "fail" => Self::Fail,
            _ => Self::Off,
        }
    }
}

/// Seuil par défaut d'une métrique : VMAF ≥ 93 (« indiscernable » pour la plupart des
/// spectateurs à distance de visionnage normale), SSIM ≥ 0,98.
pub fn default_threshold(metric: QualityMetric) -> Option<f64> {
    match metric {
        QualityMetric::None => None,
        QualityMetric::Vmaf => Some(93.0),
        QualityMetric::Ssim => Some(0.98),
    }
}

/// Seuil effectif : celui du job s'il est fini et dans la plage de la métrique
/// (VMAF `0..=100`, SSIM `0..=1`), sinon le défaut. Évite qu'un réglage corrompu
/// (négatif, NaN, « 93 » saisi pour du SSIM) ne fasse tout échouer ou tout passer.
pub fn effective_threshold(metric: QualityMetric, configured: Option<f64>) -> Option<f64> {
    let max = match metric {
        QualityMetric::None => return None,
        QualityMetric::Vmaf => 100.0,
        QualityMetric::Ssim => 1.0,
    };
    configured
        .filter(|t| t.is_finite() && *t > 0.0 && *t <= max)
        .or_else(|| default_threshold(metric))
}

/// Pas de CRF proposé à la relance.
pub const RETRY_CRF_STEP: u32 = 2;
/// Croissance de taille estimée par point de CRF en moins : la règle usuelle « 6 points de CRF ≈
/// ×2 de débit » donne 2^(1/6) ≈ 1,12. Simple estimation, pas une garantie.
const SIZE_GROWTH_PER_CRF: f64 = 1.122;

/// Proposition de relance après un score trop bas.
#[derive(Clone, Debug, PartialEq)]
pub struct RetrySuggestion {
    pub new_crf: u32,
    /// Taille estimée de la nouvelle sortie (Mo), `None` si les tailles sont inconnues.
    pub estimated_mb: Option<f64>,
    /// `false` si la taille estimée atteindrait celle de la source (le garde-fou « sortie ≥
    /// source » se déclencherait) : mieux vaut alors ne pas relancer tel quel.
    pub fits_size_guard: bool,
}

/// CRF à proposer après un score sous le seuil. `None` si le CRF est déjà au minimum.
/// Combine le seuil avec le garde-fou de taille : on estime la taille avec le CRF plus bas.
pub fn retry_suggestion(crf: u32, original_mb: f64, encoded_mb: f64) -> Option<RetrySuggestion> {
    if crf == 0 {
        return None;
    }
    let new_crf = crf.saturating_sub(RETRY_CRF_STEP);
    let known = |v: f64| v.is_finite() && v > 0.0;
    if !known(original_mb) || !known(encoded_mb) {
        return Some(RetrySuggestion { new_crf, estimated_mb: None, fits_size_guard: true });
    }
    let steps = (crf - new_crf) as i32;
    let estimated = encoded_mb * SIZE_GROWTH_PER_CRF.powi(steps);
    Some(RetrySuggestion {
        new_crf,
        estimated_mb: Some(estimated),
        fits_size_guard: estimated < original_mb,
    })
}

fn fmt_score(metric: QualityMetric, v: f64) -> String {
    match metric {
        QualityMetric::Ssim => format!("{v:.4}"),
        _ => format!("{v:.1}"),
    }
}

/// Critère `quality` du rapport de vérification. Pur.
///
/// `None` si le contrôle ou la métrique est désactivé.
///
/// Score absent ou non fini (libvmaf absent du build, erreur FFmpeg, interruption) : on ne décide
/// pas sur du vide, mais on ne laisse pas non plus le rapport `Ok` — sinon un seuil en mode
/// « Échec » serait « ouvert en cas d'échec » et l'action sur la source (qui exige `Ok`)
/// s'exécuterait quand même. Un critère `quality` en avertissement suffit à la bloquer.
pub fn threshold_check(
    metric: QualityMetric,
    score: Option<f32>,
    configured_threshold: Option<f64>,
    mode: ThresholdMode,
    crf: u32,
    original_mb: f64,
    encoded_mb: f64,
) -> Option<VerifyCheck> {
    if mode == ThresholdMode::Off || !metric.is_enabled() {
        return None;
    }
    let threshold = effective_threshold(metric, configured_threshold)?;
    let name = metric.as_str().to_uppercase();
    let Some(score) = score.filter(|s| s.is_finite()).map(f64::from) else {
        return Some(VerifyCheck {
            id: "quality".into(),
            status: VerifyStatus::Warning,
            expected: format!("{name} ≥ {}", fmt_score(metric, threshold)),
            actual: "indisponible".into(),
            message: format!("Score {name} indisponible, source conservée."),
        });
    };
    let expected = format!("{name} ≥ {}", fmt_score(metric, threshold));
    let actual = fmt_score(metric, score);

    if score >= threshold {
        return Some(VerifyCheck {
            id: "quality".into(),
            status: VerifyStatus::Ok,
            expected,
            actual,
            message: format!("Score {name} de {} (seuil {})", fmt_score(metric, score), fmt_score(metric, threshold)),
        });
    }

    let mut message = format!(
        "Score {name} de {} sous le seuil de {}.",
        fmt_score(metric, score),
        fmt_score(metric, threshold)
    );
    match retry_suggestion(crf, original_mb, encoded_mb) {
        Some(r) if r.fits_size_guard => {
            message.push_str(&format!(" Relancez avec un CRF plus bas (CRF {crf} → {})", r.new_crf));
            if let Some(mb) = r.estimated_mb {
                message.push_str(&format!(", taille estimée ≈ {mb:.1} Mo pour {original_mb:.1} Mo à la source"));
            }
            message.push('.');
        }
        Some(r) => message.push_str(&format!(
            " Un CRF plus bas ({crf} → {}) donnerait ≈ {:.1} Mo, au moins autant que la source ({original_mb:.1} Mo) : \
             le réencodage ne serait plus avantageux. Conservez la source ou choisissez un autre préréglage.",
            r.new_crf,
            r.estimated_mb.unwrap_or(0.0)
        )),
        None => message.push_str(" Le CRF est déjà au minimum."),
    }
    Some(VerifyCheck {
        id: "quality".into(),
        status: if mode == ThresholdMode::Fail { VerifyStatus::Failed } else { VerifyStatus::Warning },
        expected,
        actual,
        message,
    })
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
    // Définition de la source : inconnue (ffprobe absent ou en échec) → comparaison sans mise à
    // l'échelle, comme avant (valable tant que la sortie garde la définition de la source).
    let ref_size = video_size(source).await;
    let args = build_quality_args(metric, output, source, ref_size, threads)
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

// ── Mesure ponctuelle d'une scène (lecteur de l'inspecteur) ──────────────────────────────
//
// Indépendante de l'encodage : n'utilise ni `CHILD_PID` ni `CANCEL` / `SKIP` (une mesure lancée
// pendant un lot ne doit ni le gêner ni être tuée par Pause / Annuler). Une seule mesure à la
// fois : chaque nouvelle demande (ou `cancel_scene_quality`) incrémente `SCENE_GEN`, ce qui tue
// la précédente. Rien n'est enregistré (ni historique, ni résultat du fichier).

static SCENE_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Nouvelle génération de mesure : la mesure en cours (s'il y en a une) s'arrête.
pub fn next_scene_gen() -> u64 {
    SCENE_GEN.fetch_add(1, Ordering::AcqRel) + 1
}

/// Arguments FFmpeg d'une mesure sur la fenêtre `[start, start + duration]` des deux fichiers.
/// `ref_size` (définition de la source) : la sortie y est remise avant comparaison — libvmaf et
/// ssim exigent deux images de même taille (une sortie réduite échouerait sinon).
pub fn build_window_quality_args(
    metric: QualityMetric,
    output: &str,
    source: &str,
    start_secs: f64,
    duration_secs: f64,
    ref_size: Option<(u32, u32)>,
    n_threads: usize,
) -> Option<Vec<String>> {
    let compare = match metric {
        QualityMetric::None => return None,
        QualityMetric::Vmaf => format!("libvmaf=n_threads={}", n_threads.max(1)),
        QualityMetric::Ssim => "ssim".to_string(),
    };
    // `!(x > 0.0)` et non `x <= 0.0` : écarte aussi NaN.
    #[allow(clippy::neg_cmp_op_on_partial_ord)]
    let no_duration = !(duration_secs > 0.0);
    if no_duration || !start_secs.is_finite() {
        return None;
    }
    let scale = scale_to(ref_size);
    let graph = format!(
        "[0:v:0]setpts=PTS-STARTPTS{scale}[dist];[1:v:0]setpts=PTS-STARTPTS[ref];[dist][ref]{compare}"
    );
    let ss = format!("{:.3}", start_secs.max(0.0));
    let t = format!("{:.3}", duration_secs);
    Some(vec![
        "-hide_banner".into(),
        "-nostdin".into(),
        "-ss".into(), ss.clone(), "-t".into(), t.clone(), "-i".into(), output.to_string(),
        "-ss".into(), ss, "-t".into(), t, "-i".into(), source.to_string(),
        "-filter_complex".into(), graph,
        "-an".into(), "-sn".into(), "-dn".into(),
        "-f".into(), "null".into(),
        "-".into(),
    ])
}

/// Échec d'une mesure de scène : `missing_filter` = la métrique n'existe pas dans ce FFmpeg
/// (l'appelant peut essayer l'autre).
#[derive(Debug)]
pub struct SceneMeasureError {
    pub missing_filter: bool,
    pub message: String,
}

/// Lance la mesure (arguments de `build_window_quality_args`) ; abandonnée dès que `SCENE_GEN`
/// ne vaut plus `gen`.
pub async fn measure_window(
    ffmpeg: &std::path::Path,
    metric: QualityMetric,
    args: Vec<String>,
    gen: u64,
) -> Result<f32, SceneMeasureError> {
    let err = |missing_filter: bool, message: String| SceneMeasureError { missing_filter, message };
    let mut cmd = Command::new(ffmpeg);
    cmd.args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);

    let mut child = cmd.spawn().map_err(|e| err(false, format!("lancement de FFmpeg impossible : {e}")))?;
    const MAX_LINES: usize = 200;
    let stderr = child.stderr.take().ok_or_else(|| err(false, "stderr indisponible".into()))?;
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
            _ = tokio::time::sleep(Duration::from_millis(100)) => {
                if SCENE_GEN.load(Ordering::Acquire) != gen {
                    let _ = child.kill().await;
                    aborted = true;
                    break child.wait().await;
                }
            }
        }
    };
    let log = reader_task.await.unwrap_or_default();

    if aborted {
        return Err(err(false, "mesure interrompue".into()));
    }
    if let Some(msg) = missing_filter_message(metric, &log) {
        return Err(err(true, msg));
    }
    match status {
        Ok(s) if s.success() => parse_quality_score(metric, &log)
            .ok_or_else(|| err(false, "score introuvable dans la sortie de FFmpeg".into())),
        Ok(s) => Err(err(false, format!("FFmpeg a échoué ({s}) pendant la mesure"))),
        Err(e) => Err(err(false, format!("attente de FFmpeg impossible : {e}"))),
    }
}
