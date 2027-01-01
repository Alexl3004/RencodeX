//! Extraction de sous-titres — sondage (plan) puis exécution par lot.
//!
//! Deux étapes volontairement séparées :
//! - `probe_extraction_plan` : ne touche à rien sur le disque. Renvoie, pour
//!   chaque fichier, les pistes avec leur chemin de sortie final (collisions
//!   résolues) pour que l'UI affiche exactement ce qui sera écrit.
//! - `run_extraction` : exécute le plan validé. UN SEUL process FFmpeg par
//!   fichier (plusieurs `-map`), écriture en `.part` puis renommage atomique.
//!
//! L'annulation réutilise `CANCEL_EXTRACTION` / `EXTRACTION_PID` de `state.rs`.

use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::Emitter;
use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};

use super::settings::load_config;
use crate::state::{CANCEL_EXTRACTION, EXTRACTION_PID, EXTRACTION_SKIP};
use crate::utils::resolve_config;

const NO_PID: u32 = u32::MAX;
const CREATE_NO_WINDOW: u32 = 0x08000000;
const PROGRESS_MIN_INTERVAL: Duration = Duration::from_millis(120);

/// Garde : une seule extraction à la fois (le PID/flag d'annulation sont globaux).
static RUNNING: AtomicBool = AtomicBool::new(false);

struct RunGuard;
impl RunGuard {
    fn acquire() -> Option<Self> {
        RUNNING
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .ok()
            .map(|_| RunGuard)
    }
}
impl Drop for RunGuard {
    fn drop(&mut self) {
        RUNNING.store(false, Ordering::Release);
    }
}

// ─── Modèles ─────────────────────────────────────────────────────────────────

#[derive(Deserialize, Clone, Debug)]
pub struct ExtractOptions {
    /// "srt" | "ass"
    pub format: String,
    /// "source" | "downloads" | "custom"
    pub dir_mode: String,
    pub custom_dir: String,
    /// "skip" | "overwrite" | "number"
    pub exists_policy: String,
    pub include_title: bool,
    /// Sous-titres image PGS : "skip" | "copy" (→ .sup)
    pub image_mode: String,
    /// Regroupe les fichiers extraits dans une archive .zip (les fichiers isolés sont retirés ensuite).
    #[serde(default)]
    pub zip: bool,
}

#[derive(Deserialize, Debug)]
pub struct ProbeInput {
    pub path: String,
    /// Nom de base voulu (nom source ou nom nettoyé, décidé côté front).
    pub base_name: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct PlanTrack {
    /// Identifiant stable dans le fichier (= index de flux ffprobe).
    pub key: String,
    /// Index relatif aux sous-titres (`0:s:N`).
    pub track_index: u32,
    pub language: String,
    pub title: String,
    pub codec: String,
    pub is_image: bool,
    pub forced: bool,
    pub sdh: bool,
    pub default: bool,
    /// "text" | "sup" | "none"
    pub action: String,
    pub extractable: bool,
    /// Pourquoi la piste n'est pas extractible (image, codec inconnu…).
    pub note: Option<String>,
    /// Chemin voulu avant résolution de collision.
    pub desired_path: String,
    /// Chemin final après résolution de collision.
    pub out_path: String,
    /// "none" | "exists_skip" | "exists_overwrite" | "renamed"
    pub collision: String,
}

#[derive(Serialize, Debug)]
pub struct PlanFile {
    pub path: String,
    pub error: Option<String>,
    pub duration_secs: f64,
    pub tracks: Vec<PlanTrack>,
}

#[derive(Deserialize, Debug)]
pub struct RunTrack {
    pub key: String,
    pub track_index: u32,
    /// "text" | "sup"
    pub action: String,
    pub desired_path: String,
}

#[derive(Deserialize, Debug)]
pub struct RunFile {
    pub path: String,
    pub duration_secs: f64,
    pub tracks: Vec<RunTrack>,
}

#[derive(Serialize, Clone, Debug)]
pub struct TrackResult {
    pub path: String,
    pub key: String,
    /// "ok" | "skipped" | "error" | "cancelled"
    pub status: String,
    pub out_path: String,
    pub error: Option<String>,
}

#[derive(Serialize, Debug)]
pub struct ExtractSummary {
    pub results: Vec<TrackResult>,
    pub ok: u32,
    pub skipped: u32,
    pub errors: u32,
    pub cancelled: bool,
    pub elapsed_ms: u64,
    /// Archive créée quand `options.zip` est actif et qu'au moins un fichier a été extrait.
    pub zip_path: Option<String>,
    /// Échec de création de l'archive (les fichiers extraits restent alors en place).
    pub zip_error: Option<String>,
}

#[derive(Serialize, Clone)]
struct ExtractEvent {
    /// "file_start" | "progress" | "track" | "file_end"
    kind: &'static str,
    file_index: usize,
    file_total: usize,
    path: String,
    key: Option<String>,
    status: Option<String>,
    percent: f64,
    error: Option<String>,
    out_path: Option<String>,
}

impl ExtractEvent {
    fn new(kind: &'static str, i: usize, total: usize, path: &str) -> Self {
        Self {
            kind,
            file_index: i,
            file_total: total,
            path: path.to_string(),
            key: None,
            status: None,
            percent: 0.0,
            error: None,
            out_path: None,
        }
    }
}

// ─── Helpers purs (testables sans FFmpeg) ────────────────────────────────────

fn is_image_codec(codec: &str) -> bool {
    matches!(
        codec,
        "hdmv_pgs_subtitle" | "dvd_subtitle" | "dvb_subtitle" | "xsub"
    )
}

/// Retire les caractères interdits Windows et les points/espaces finaux.
pub fn sanitize_component(s: &str) -> String {
    let cleaned: String = s
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => ' ',
            c if (c as u32) < 32 => ' ',
            c => c,
        })
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    collapsed.trim_matches(|c| c == '.' || c == ' ').to_string()
}

fn title_slug(title: &str) -> String {
    let s = sanitize_component(title).replace(' ', "_");
    s.chars().take(40).collect()
}

fn looks_sdh(title: &str) -> bool {
    let t = title.to_lowercase();
    t.contains("sdh") || t.contains("hearing") || t.contains("malentendant") || t.contains("hoh")
}

fn build_file_name(
    base: &str,
    lang: &str,
    forced: bool,
    sdh: bool,
    title: &str,
    include_title: bool,
    ext: &str,
) -> String {
    let mut n = sanitize_component(base);
    if n.is_empty() {
        n = "subtitles".to_string();
    }
    n.push('.');
    n.push_str(if lang.is_empty() { "und" } else { lang });
    if forced {
        n.push_str(".forced");
    }
    if sdh {
        n.push_str(".sdh");
    }
    if include_title && !title.trim().is_empty() {
        let slug = title_slug(title);
        if !slug.is_empty() {
            n.push('.');
            n.push_str(&slug);
        }
    }
    n.push('.');
    n.push_str(ext);
    n
}

fn resolve_dir(src: &Path, o: &ExtractOptions) -> PathBuf {
    match o.dir_mode.as_str() {
        "downloads" => dirs::download_dir()
            .or_else(|| src.parent().map(Path::to_path_buf))
            .unwrap_or_default(),
        "custom" if !o.custom_dir.trim().is_empty() => PathBuf::from(o.custom_dir.trim()),
        _ => src.parent().map(Path::to_path_buf).unwrap_or_default(),
    }
}

fn path_key(p: &Path) -> String {
    p.to_string_lossy().to_lowercase()
}

/// Résout une collision de nom de sortie.
/// - `used` : chemins déjà attribués dans ce lot (insensible à la casse).
/// - Retourne le chemin final et l'état : "none" | "exists_skip" |
///   "exists_overwrite" | "renamed".
pub fn resolve_collision(
    desired: &Path,
    policy: &str,
    used: &mut HashSet<String>,
) -> (PathBuf, &'static str) {
    let key = path_key(desired);
    let in_batch = used.contains(&key);
    let on_disk = desired.exists();

    if !in_batch && !on_disk {
        used.insert(key);
        return (desired.to_path_buf(), "none");
    }
    if !in_batch && on_disk {
        match policy {
            "skip" => {
                used.insert(key);
                return (desired.to_path_buf(), "exists_skip");
            }
            "overwrite" => {
                used.insert(key);
                return (desired.to_path_buf(), "exists_overwrite");
            }
            _ => {}
        }
    }
    // Numérotation : `nom.fre.srt` → `nom.fre.2.srt`, `nom.fre.3.srt`…
    let stem = desired
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let ext = desired
        .extension()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_default();
    let parent = desired.parent().map(Path::to_path_buf).unwrap_or_default();
    let mut n = 2;
    loop {
        let cand = parent.join(format!("{stem}.{n}.{ext}"));
        let k = path_key(&cand);
        if !used.contains(&k) && !cand.exists() {
            used.insert(k);
            return (cand, "renamed");
        }
        n += 1;
    }
}

fn ffprobe_path(ffmpeg: &str) -> PathBuf {
    Path::new(ffmpeg).with_file_name("ffprobe.exe")
}

// ─── Sondage ─────────────────────────────────────────────────────────────────

async fn probe_one(
    ffprobe: &Path,
    input: &ProbeInput,
    o: &ExtractOptions,
    used: &mut HashSet<String>,
) -> PlanFile {
    let mut file = PlanFile {
        path: input.path.clone(),
        error: None,
        duration_secs: 0.0,
        tracks: Vec::new(),
    };

    let output = tokio::process::Command::new(ffprobe)
        .args([
            "-v", "quiet",
            "-print_format", "json",
            "-show_streams",
            "-show_format",
            "-select_streams", "s",
            &input.path,
        ])
        .stdin(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .await;

    let output = match output {
        Ok(o) => o,
        Err(e) => {
            file.error = Some(format!("ffprobe introuvable : {e}"));
            return file;
        }
    };
    let json: serde_json::Value = match serde_json::from_slice(&output.stdout) {
        Ok(j) => j,
        Err(e) => {
            file.error = Some(format!("Lecture ffprobe impossible : {e}"));
            return file;
        }
    };

    file.duration_secs = json["format"]["duration"]
        .as_str()
        .and_then(|s| s.parse::<f64>().ok())
        .unwrap_or(0.0);

    let src = Path::new(&input.path);
    let dir = resolve_dir(src, o);
    let base = if input.base_name.trim().is_empty() {
        src.file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_else(|| "subtitles".into())
    } else {
        input.base_name.clone()
    };

    let streams = json["streams"].as_array().cloned().unwrap_or_default();
    for (i, s) in streams.iter().enumerate() {
        let codec = s["codec_name"].as_str().unwrap_or("unknown").to_string();
        let language = s["tags"]["language"].as_str().unwrap_or("und").to_string();
        let title = s["tags"]["title"].as_str().unwrap_or("").to_string();
        let stream_index = s["index"].as_u64().unwrap_or(0);
        let flag = |name: &str| s["disposition"][name].as_i64() == Some(1);
        let forced = flag("forced");
        let sdh = flag("hearing_impaired") || looks_sdh(&title);
        let is_image = is_image_codec(&codec);

        let (action, ext, note): (&str, &str, Option<String>) = if !is_image {
            if codec == "unknown" || codec == "dvb_teletext" {
                ("none", "", Some(format!("Codec non pris en charge ({codec})")))
            } else {
                ("text", o.format.as_str(), None)
            }
        } else if codec == "hdmv_pgs_subtitle" && o.image_mode == "copy" {
            ("sup", "sup", Some("Sous-titre image copié tel quel (.sup)".into()))
        } else if codec == "hdmv_pgs_subtitle" {
            ("none", "", Some("Sous-titre image (PGS) — non convertible en texte".into()))
        } else {
            ("none", "", Some("Sous-titre image (VobSub/DVB) — non extractible".into()))
        };

        let extractable = action != "none";
        let (desired, out, collision) = if extractable {
            let name = build_file_name(&base, &language, forced, sdh, &title, o.include_title, ext);
            let desired = dir.join(name);
            let (out, c) = resolve_collision(&desired, &o.exists_policy, used);
            (desired, out, c)
        } else {
            (PathBuf::new(), PathBuf::new(), "none")
        };

        file.tracks.push(PlanTrack {
            key: stream_index.to_string(),
            track_index: i as u32,
            language,
            title,
            codec,
            is_image,
            forced,
            sdh,
            default: flag("default"),
            action: action.to_string(),
            extractable,
            note,
            desired_path: desired.to_string_lossy().to_string(),
            out_path: out.to_string_lossy().to_string(),
            collision: collision.to_string(),
        });
    }
    file
}

#[tauri::command]
pub async fn probe_extraction_plan(
    inputs: Vec<ProbeInput>,
    options: ExtractOptions,
) -> Result<Vec<PlanFile>, String> {
    let cfg = resolve_config(load_config());
    let ffprobe = ffprobe_path(&cfg.ffmpeg_path);
    let mut used = HashSet::new();
    let mut out = Vec::with_capacity(inputs.len());
    for input in &inputs {
        out.push(probe_one(&ffprobe, input, &options, &mut used).await);
    }
    Ok(out)
}

// ─── Exécution ───────────────────────────────────────────────────────────────

struct Job<'a> {
    track: &'a RunTrack,
    final_path: PathBuf,
    part_path: PathBuf,
}

enum FfErr {
    Cancelled,
    /// Fichier ignoré volontairement (bouton « Suivant ») : pas une erreur.
    Skipped,
    Failed(String),
}

const SKIPPED_MSG: &str = "Ignoré manuellement";

fn skipped_result(path: &str, j: &Job<'_>) -> TrackResult {
    TrackResult {
        path: path.to_string(),
        key: j.track.key.clone(),
        status: "skipped".into(),
        out_path: j.final_path.to_string_lossy().to_string(),
        error: Some(SKIPPED_MSG.into()),
    }
}

fn last_error_line(stderr: &str) -> String {
    let line = stderr
        .lines()
        .rev()
        .find(|l| !l.trim().is_empty())
        .unwrap_or("erreur inconnue")
        .trim();
    line.chars().take(300).collect()
}

/// Un process FFmpeg pour `jobs` (plusieurs sorties).
async fn run_ffmpeg(
    ffmpeg: &str,
    src: &str,
    jobs: &[&Job<'_>],
    duration: f64,
    mut on_progress: impl FnMut(f64),
) -> Result<(), FfErr> {
    let mut cmd = tokio::process::Command::new(ffmpeg);
    cmd.args([
        "-nostdin", "-hide_banner", "-loglevel", "error", "-y",
        "-progress", "pipe:1", "-i", src,
    ]);
    for j in jobs {
        let (codec, fmt) = if j.track.action == "sup" {
            ("copy", "sup")
        } else if j
            .final_path
            .extension()
            .map(|e| e.eq_ignore_ascii_case("ass"))
            .unwrap_or(false)
        {
            ("ass", "ass")
        } else {
            ("srt", "srt")
        };
        cmd.arg("-map")
            .arg(format!("0:s:{}", j.track.track_index))
            .arg("-c:s")
            .arg(codec)
            .arg("-f")
            .arg(fmt)
            .arg(&j.part_path);
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| FfErr::Failed(format!("Lancement de ffmpeg impossible : {e}")))?;
    if let Some(pid) = child.id() {
        EXTRACTION_PID.store(pid, Ordering::Release);
    }

    let stderr_task = child.stderr.take().map(|mut se| {
        tokio::spawn(async move {
            let mut buf = Vec::new();
            // Lecture complète (sinon le pipe peut se remplir et bloquer FFmpeg),
            // mais on ne garde que la fin pour le message d'erreur.
            let _ = se.read_to_end(&mut buf).await;
            let start = buf.len().saturating_sub(16 * 1024);
            String::from_utf8_lossy(&buf[start..]).to_string()
        })
    });

    if let Some(stdout) = child.stdout.take() {
        let mut lines = BufReader::new(stdout).lines();
        let mut last_emit = Instant::now();
        while let Ok(Some(line)) = lines.next_line().await {
            if let Some(v) = line.strip_prefix("out_time_us=") {
                if let (Ok(us), true) = (v.trim().parse::<i64>(), duration > 0.0) {
                    if last_emit.elapsed() >= PROGRESS_MIN_INTERVAL {
                        last_emit = Instant::now();
                        let pct = (us as f64 / 1_000_000.0 / duration * 100.0).clamp(0.0, 99.0);
                        on_progress(pct);
                    }
                }
            }
        }
    }

    let status = child.wait().await;
    EXTRACTION_PID.store(NO_PID, Ordering::Relaxed);
    let stderr = match stderr_task {
        Some(t) => t.await.unwrap_or_default(),
        None => String::new(),
    };

    if CANCEL_EXTRACTION.load(Ordering::Acquire) {
        return Err(FfErr::Cancelled);
    }
    if EXTRACTION_SKIP.swap(false, Ordering::AcqRel) {
        return Err(FfErr::Skipped);
    }
    match status {
        Ok(s) if s.success() => Ok(()),
        Ok(s) => {
            let detail = last_error_line(&stderr);
            Err(FfErr::Failed(format!(
                "ffmpeg a échoué (code {}) : {detail}",
                s.code().unwrap_or(-1)
            )))
        }
        Err(e) => Err(FfErr::Failed(format!("Erreur attente ffmpeg : {e}"))),
    }
}

fn cleanup_parts(jobs: &[&Job<'_>]) {
    for j in jobs {
        let _ = std::fs::remove_file(&j.part_path);
    }
}

/// SRT issu d'un ASS : FFmpeg recopie les styles en balises `<font face=… size=…>` (« size="48" » dans un
/// lecteur SRT donne un texte géant). Si le fichier en contient (signature d'une conversion ASS), toutes les
/// balises `<font>` sont retirées ; un SRT d'origine (couleurs seulement) n'est pas touché. `None` : rien à changer.
fn strip_ass_font_tags(text: &str) -> Option<String> {
    static SIGNATURE: once_cell::sync::Lazy<regex::Regex> =
        once_cell::sync::Lazy::new(|| regex::Regex::new(r#"(?i)<font[^>]*\b(?:size|face)\s*="#).unwrap());
    static TAG: once_cell::sync::Lazy<regex::Regex> =
        once_cell::sync::Lazy::new(|| regex::Regex::new(r"(?i)</?font\b[^>]*>").unwrap());
    SIGNATURE.is_match(text).then(|| TAG.replace_all(text, "").into_owned())
}

fn clean_srt_part(j: &Job<'_>) {
    let is_srt = j.final_path.extension().is_some_and(|e| e.eq_ignore_ascii_case("srt"));
    if !is_srt || j.track.action == "sup" {
        return;
    }
    if let Ok(text) = std::fs::read_to_string(&j.part_path) {
        if let Some(clean) = strip_ass_font_tags(&text) {
            let _ = std::fs::write(&j.part_path, clean);
        }
    }
}

fn finalize(path: &str, j: &Job<'_>) -> TrackResult {
    clean_srt_part(j);
    // `rename` remplace la destination sous Windows (cas « overwrite »).
    match std::fs::rename(&j.part_path, &j.final_path) {
        Ok(()) => TrackResult {
            path: path.to_string(),
            key: j.track.key.clone(),
            status: "ok".into(),
            out_path: j.final_path.to_string_lossy().to_string(),
            error: None,
        },
        Err(e) => {
            let _ = std::fs::remove_file(&j.part_path);
            TrackResult {
                path: path.to_string(),
                key: j.track.key.clone(),
                status: "error".into(),
                out_path: j.final_path.to_string_lossy().to_string(),
                error: Some(format!("Écriture impossible : {e}")),
            }
        }
    }
}

#[tauri::command]
pub async fn run_extraction(
    app: tauri::AppHandle,
    plan: Vec<RunFile>,
    options: ExtractOptions,
) -> Result<ExtractSummary, String> {
    let _guard = RunGuard::acquire().ok_or("Une extraction est déjà en cours")?;
    crate::state::reset_extraction_state();

    let cfg = resolve_config(load_config());
    let started = Instant::now();
    let total = plan.len();
    let mut used: HashSet<String> = HashSet::new();
    let mut results: Vec<TrackResult> = Vec::new();
    let mut cancelled = false;

    'files: for (fi, file) in plan.iter().enumerate() {
        if CANCEL_EXTRACTION.load(Ordering::Acquire) {
            cancelled = true;
            break;
        }
        // Un « Suivant » tardif visant le fichier précédent ne doit pas toucher celui-ci.
        EXTRACTION_SKIP.store(false, Ordering::Release);
        let _ = app.emit("subextract-progress", ExtractEvent::new("file_start", fi, total, &file.path));

        // 1) Résolution des sorties (re-vérifie le disque : l'état a pu changer
        //    depuis le sondage).
        let mut jobs: Vec<Job> = Vec::new();
        let mut file_results: Vec<TrackResult> = Vec::new();
        for t in &file.tracks {
            let (final_path, coll) =
                resolve_collision(Path::new(&t.desired_path), &options.exists_policy, &mut used);
            if coll == "exists_skip" {
                file_results.push(TrackResult {
                    path: file.path.clone(),
                    key: t.key.clone(),
                    status: "skipped".into(),
                    out_path: final_path.to_string_lossy().to_string(),
                    error: Some("Le fichier existe déjà".into()),
                });
                continue;
            }
            if let Some(parent) = final_path.parent() {
                if let Err(e) = std::fs::create_dir_all(parent) {
                    file_results.push(TrackResult {
                        path: file.path.clone(),
                        key: t.key.clone(),
                        status: "error".into(),
                        out_path: final_path.to_string_lossy().to_string(),
                        error: Some(format!("Dossier de sortie inaccessible : {e}")),
                    });
                    continue;
                }
            }
            let mut part = final_path.clone().into_os_string();
            part.push(".part");
            jobs.push(Job { track: t, final_path, part_path: PathBuf::from(part) });
        }

        // 2) Exécution : un process pour tout le fichier ; en cas d'échec avec
        //    plusieurs pistes, repli piste par piste (une mauvaise piste ne
        //    doit pas faire perdre les autres).
        if !jobs.is_empty() {
            let refs: Vec<&Job> = jobs.iter().collect();
            let progress_path = file.path.clone();
            let app_p = app.clone();
            let mut emit_pct = move |pct: f64| {
                let mut ev = ExtractEvent::new("progress", fi, total, &progress_path);
                ev.percent = pct;
                let _ = app_p.emit("subextract-progress", ev);
            };

            match run_ffmpeg(&cfg.ffmpeg_path, &file.path, &refs, file.duration_secs, &mut emit_pct).await {
                Ok(()) => {
                    for j in &jobs {
                        file_results.push(finalize(&file.path, j));
                    }
                }
                Err(FfErr::Cancelled) => {
                    cleanup_parts(&refs);
                    cancelled = true;
                    results.extend(file_results);
                    break 'files;
                }
                Err(FfErr::Skipped) => {
                    cleanup_parts(&refs);
                    for j in &jobs {
                        file_results.push(skipped_result(&file.path, j));
                    }
                }
                Err(FfErr::Failed(msg)) if jobs.len() > 1 => {
                    cleanup_parts(&refs);
                    let mut skip_rest = false;
                    for j in &jobs {
                        if skip_rest {
                            file_results.push(skipped_result(&file.path, j));
                            continue;
                        }
                        let one = [j];
                        match run_ffmpeg(&cfg.ffmpeg_path, &file.path, &one, file.duration_secs, &mut emit_pct).await {
                            Ok(()) => file_results.push(finalize(&file.path, j)),
                            Err(FfErr::Cancelled) => {
                                cleanup_parts(&one);
                                cancelled = true;
                                results.extend(file_results);
                                break 'files;
                            }
                            Err(FfErr::Skipped) => {
                                cleanup_parts(&one);
                                file_results.push(skipped_result(&file.path, j));
                                skip_rest = true;
                            }
                            Err(FfErr::Failed(m)) => {
                                cleanup_parts(&one);
                                file_results.push(TrackResult {
                                    path: file.path.clone(),
                                    key: j.track.key.clone(),
                                    status: "error".into(),
                                    out_path: j.final_path.to_string_lossy().to_string(),
                                    error: Some(m),
                                });
                            }
                        }
                    }
                    let _ = msg;
                }
                Err(FfErr::Failed(msg)) => {
                    cleanup_parts(&refs);
                    for j in &jobs {
                        file_results.push(TrackResult {
                            path: file.path.clone(),
                            key: j.track.key.clone(),
                            status: "error".into(),
                            out_path: j.final_path.to_string_lossy().to_string(),
                            error: Some(msg.clone()),
                        });
                    }
                }
            }
        }

        // 3) Événements par piste + fin de fichier.
        for r in &file_results {
            let mut ev = ExtractEvent::new("track", fi, total, &file.path);
            ev.key = Some(r.key.clone());
            ev.status = Some(r.status.clone());
            ev.error = r.error.clone();
            ev.out_path = Some(r.out_path.clone());
            let _ = app.emit("subextract-progress", ev);
        }
        let mut end = ExtractEvent::new("file_end", fi, total, &file.path);
        end.percent = 100.0;
        let _ = app.emit("subextract-progress", end);
        results.extend(file_results);
    }

    // 4) Archive .zip optionnelle : les fichiers extraits y sont rangés puis retirés du disque.
    let (mut zip_path, mut zip_error) = (None, None);
    if options.zip {
        let ok_paths: Vec<PathBuf> = results
            .iter()
            .filter(|r| r.status == "ok")
            .map(|r| PathBuf::from(&r.out_path))
            .collect();
        if !ok_paths.is_empty() {
            let first_src = plan.first().map(|f| PathBuf::from(&f.path)).unwrap_or_default();
            let dest = zip_destination(&resolve_dir(&first_src, &options), &plan, &mut used);
            match write_zip(&dest, &ok_paths) {
                Ok(()) => {
                    for p in &ok_paths {
                        let _ = std::fs::remove_file(p);
                    }
                    let z = dest.to_string_lossy().to_string();
                    for r in results.iter_mut().filter(|r| r.status == "ok") {
                        r.out_path = z.clone();
                    }
                    zip_path = Some(z);
                }
                Err(e) => {
                    let _ = std::fs::remove_file(&dest);
                    zip_error = Some(e);
                }
            }
        }
    }

    let count = |s: &str| results.iter().filter(|r| r.status == s).count() as u32;
    Ok(ExtractSummary {
        zip_path,
        zip_error,
        ok: count("ok"),
        skipped: count("skipped"),
        errors: count("error"),
        cancelled,
        elapsed_ms: started.elapsed().as_millis() as u64,
        results,
    })
}

// ─── Archive .zip ────────────────────────────────────────────────────────────

/// Nom de l'archive : « <source> - sous-titres.zip » pour un seul fichier source,
/// « Sous-titres (N fichiers).zip » sinon ; numérotée si le nom est déjà pris.
fn zip_destination(dir: &Path, plan: &[RunFile], used: &mut HashSet<String>) -> PathBuf {
    let stem = if plan.len() == 1 {
        let s = Path::new(&plan[0].path)
            .file_stem()
            .map(|s| s.to_string_lossy().to_string())
            .unwrap_or_default();
        format!("{} - sous-titres", sanitize_component(&s))
    } else {
        format!("Sous-titres ({} fichiers)", plan.len())
    };
    let (path, _) = resolve_collision(&dir.join(format!("{stem}.zip")), "number", used);
    path
}

/// Nom d'entrée unique dans l'archive : le nom du fichier, préfixé de son dossier parent en cas de doublon.
fn zip_entry_names(paths: &[PathBuf]) -> Vec<String> {
    let mut seen: HashSet<String> = HashSet::new();
    paths
        .iter()
        .map(|p| {
            let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            let mut entry = name.clone();
            if seen.contains(&entry.to_lowercase()) {
                let parent = p
                    .parent()
                    .and_then(|d| d.file_name())
                    .map(|d| d.to_string_lossy().to_string())
                    .unwrap_or_default();
                entry = format!("{parent}/{name}");
                let mut n = 2;
                while seen.contains(&entry.to_lowercase()) {
                    entry = format!("{parent}/{n} - {name}");
                    n += 1;
                }
            }
            seen.insert(entry.to_lowercase());
            entry
        })
        .collect()
}

fn write_zip(dest: &Path, files: &[PathBuf]) -> Result<(), String> {
    use std::io::Write;
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("Dossier de l'archive inaccessible : {e}"))?;
    }
    let f = std::fs::File::create(dest).map_err(|e| format!("Création de l'archive impossible : {e}"))?;
    let mut zw = zip::ZipWriter::new(f);
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (p, entry) in files.iter().zip(zip_entry_names(files)) {
        let data = std::fs::read(p).map_err(|e| format!("Lecture de {entry} impossible : {e}"))?;
        zw.start_file(entry.as_str(), opts).map_err(|e| format!("Archive : {e}"))?;
        zw.write_all(&data).map_err(|e| format!("Archive : {e}"))?;
    }
    zw.finish().map_err(|e| format!("Finalisation de l'archive impossible : {e}"))?;
    Ok(())
}

// ─── Contrôle de l'extraction en cours ───────────────────────────────────────

/// Met en pause le process FFmpeg d'extraction. `true` si la pause a réussi.
#[tauri::command]
pub fn pause_extraction() -> bool {
    crate::state::pause_extraction_process()
}

/// Reprend une extraction en pause. `true` si la reprise a réussi.
#[tauri::command]
pub fn resume_extraction() -> bool {
    crate::state::resume_extraction_process()
}

/// Ignore le fichier en cours d'extraction et passe au suivant.
/// `true` si un process a bien été interrompu.
#[tauri::command]
pub fn skip_extraction() -> bool {
    crate::state::skip_extraction_process()
}

/// Plus proche dossier existant : `p` s'il en est un, sinon le premier ancêtre qui existe (un chemin qui n'existe pas
/// encore — destination de bibliothèque d'un fichier pas encore rangé — ouvre ainsi son plus proche parent).
fn nearest_existing_dir(p: &Path) -> &Path {
    let mut cur = p;
    while !cur.is_dir() {
        match cur.parent() {
            Some(parent) if !parent.as_os_str().is_empty() => cur = parent,
            _ => return p,
        }
    }
    cur
}

/// Ouvre l'Explorateur Windows en sélectionnant le fichier, ou en ouvrant le dossier (le plus proche qui existe).
#[tauri::command]
pub fn reveal_in_explorer(path: String) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let p = Path::new(&path);
    let mut cmd = std::process::Command::new("explorer.exe");
    if p.is_file() {
        cmd.raw_arg(format!("/select,\"{}\"", path.replace('/', "\\")));
    } else {
        cmd.arg(nearest_existing_dir(p));
    }
    cmd.spawn().map(|_| ()).map_err(|e| format!("Explorateur : {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn srt_issu_d_ass_sans_balises_font() {
        let ass = "1\n00:00:01,000 --> 00:00:02,000\n<font face=\"Arial\" size=\"48\">Bonjour</font>\n";
        assert_eq!(strip_ass_font_tags(ass).as_deref(), Some("1\n00:00:01,000 --> 00:00:02,000\nBonjour\n"));
        // SRT d'origine (couleur seulement) : inchangé.
        assert_eq!(strip_ass_font_tags("<font color=\"#ffff00\">Jaune</font>"), None);
        assert_eq!(strip_ass_font_tags("<i>texte</i>"), None);
    }

    #[test]
    fn noms_d_entree_zip_uniques() {
        let paths = vec![
            PathBuf::from("C:/a/Film.fre.srt"),
            PathBuf::from("C:/b/Film.fre.srt"),
            PathBuf::from("C:/a/Film.eng.srt"),
        ];
        assert_eq!(zip_entry_names(&paths), vec!["Film.fre.srt", "b/Film.fre.srt", "Film.eng.srt"]);
    }

    #[test]
    fn archive_zip_ecrite_et_relue() {
        let dir = std::env::temp_dir().join("rencodex_zip_test");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let a = dir.join("a.srt");
        std::fs::write(&a, "1\n00:00:01,000 --> 00:00:02,000\nSalut\n").unwrap();
        let dest = dir.join("out.zip");
        write_zip(&dest, &[a]).unwrap();
        let mut z = zip::ZipArchive::new(std::fs::File::open(&dest).unwrap()).unwrap();
        assert_eq!(z.len(), 1);
        assert_eq!(z.by_index(0).unwrap().name().unwrap(), "a.srt");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn dossier_existant_le_plus_proche() {
        let tmp = std::env::temp_dir();
        assert_eq!(nearest_existing_dir(&tmp), tmp.as_path());
        let missing = tmp.join("rencodex_absent_a").join("b").join("c");
        assert_eq!(nearest_existing_dir(&missing), tmp.as_path());
    }

    #[test]
    fn nom_avec_flags_et_caracteres_interdits() {
        let n = build_file_name("Show: S01E01?", "fre", true, true, "", false, "srt");
        assert_eq!(n, "Show S01E01.fre.forced.sdh.srt");
    }

    #[test]
    fn nom_avec_titre() {
        let n = build_file_name("a", "eng", false, false, "Full / Dialogue", true, "ass");
        assert_eq!(n, "a.eng.Full_Dialogue.ass");
    }

    #[test]
    fn collision_dans_le_lot_numerote() {
        let mut used = HashSet::new();
        let p = Path::new("Z:\\inexistant\\a.fre.srt");
        let (a, ca) = resolve_collision(p, "skip", &mut used);
        let (b, cb) = resolve_collision(p, "skip", &mut used);
        assert_eq!(ca, "none");
        assert_eq!(cb, "renamed");
        assert_ne!(a, b);
        assert!(b.to_string_lossy().ends_with("a.fre.2.srt"));
    }

    #[test]
    fn collision_casse_insensible() {
        let mut used = HashSet::new();
        resolve_collision(Path::new("Z:\\x\\A.fre.srt"), "skip", &mut used);
        let (_, c) = resolve_collision(Path::new("Z:\\x\\a.FRE.srt"), "skip", &mut used);
        assert_eq!(c, "renamed");
    }

    #[test]
    fn detection_sdh() {
        assert!(looks_sdh("English SDH"));
        assert!(looks_sdh("Sourds et malentendants"));
        assert!(!looks_sdh("Complet"));
    }
}
