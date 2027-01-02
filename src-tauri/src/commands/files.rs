//! Commandes liées aux fichiers et sous-titres

use crate::services::media::playback_probe::{probe_for_playback, PlaybackProbe};
use crate::utils::resolve_config;
use super::settings::load_config;
use tauri::Emitter;

/// Ces dossiers existent-ils déjà ? (revue avant encodage : destination existante ou à créer). Lecture seule, un
/// booléen par chemin, dans le même ordre ; un chemin vide ou illisible compte comme absent.
#[tauri::command]
pub fn dirs_exist(paths: Vec<String>) -> Vec<bool> {
    paths.iter().map(|p| dir_exists(p)).collect()
}

fn dir_exists(path: &str) -> bool {
    !path.trim().is_empty() && std::path::Path::new(path).is_dir()
}

/// Crée un dossier (et ses parents) : revue avant encodage, double-clic sur une destination marquée « nouveau ».
/// Déjà présent = succès. Chemin vide refusé.
#[tauri::command]
pub fn create_dir(path: String) -> Result<(), String> {
    if path.trim().is_empty() {
        return Err("Chemin vide".into());
    }
    std::fs::create_dir_all(&path).map_err(|e| format!("Création du dossier impossible : {e}"))
}

#[tauri::command]
pub fn get_default_output_dir() -> String {
    dirs::download_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_default()
        .to_string_lossy()
        .to_string()
}

/// Résultat de la résolution du dossier de sortie au démarrage : le chemin à
/// utiliser, et si un repli a eu lieu (défaut personnalisé configuré mais
/// introuvable — supprimé, renommé, disque externe débranché, etc.).
#[derive(Clone, serde::Serialize)]
pub struct ResolvedOutputDir {
    pub path: String,
    pub fell_back: bool,
    pub configured_path: Option<String>,
}

/// Résout le dossier de sortie à utiliser à l'ouverture de l'app :
/// - si un défaut personnalisé est configuré ET existe toujours sur le
///   disque, on l'utilise ;
/// - sinon (aucun défaut configuré, ou dossier configuré introuvable), on
///   retombe sur le dossier Téléchargements système, en signalant le repli
///   au front pour qu'il puisse avertir l'utilisateur.
#[tauri::command]
pub fn resolve_startup_output_dir(default_output_dir: String) -> ResolvedOutputDir {
    let trimmed = default_output_dir.trim();
    if !trimmed.is_empty() {
        if std::path::Path::new(trimmed).is_dir() {
            return ResolvedOutputDir {
                path: trimmed.to_string(),
                fell_back: false,
                configured_path: Some(trimmed.to_string()),
            };
        }
        return ResolvedOutputDir {
            path: get_default_output_dir(),
            fell_back: true,
            configured_path: Some(trimmed.to_string()),
        };
    }
    ResolvedOutputDir {
        path: get_default_output_dir(),
        fell_back: false,
        configured_path: None,
    }
}

const MAX_SCAN_DEPTH: usize = 32;

/// Événement de progression émis vers le front pendant un scan de dossier.
/// `done` reste `false` tout du long, puis un dernier événement avec
/// `done: true` et le compte final est émis quand le scan est terminé.
#[derive(Clone, serde::Serialize)]
struct ScanProgress {
    scan_id: String,
    found: usize,
    done: bool,
}

/// Intervalle minimum entre deux émissions de progression. C'est un throttle
/// TEMPOREL (pas seulement un compte de fichiers) : sur un dossier avec
/// beaucoup de correspondances (SSD rapide, NAS avec des milliers de petits
/// fichiers), un seuil basé uniquement sur le nombre de fichiers peut être
/// franchi des dizaines de fois par seconde. Chaque événement réveille le
/// thread JS du webview (désérialisation + réactivité Svelte), ce qui entre
/// en concurrence avec le rendu et cause un lag perceptible sur le scroll de
/// l'UI pendant le scan. Borner par le temps garantit un débit d'événements
/// constant, indépendant de la vitesse du disque.
const PROGRESS_MIN_INTERVAL: std::time::Duration = std::time::Duration::from_millis(120);

/// Scan bloquant (marche sur un thread dédié via `spawn_blocking`).
/// Utilise `jwalk` pour parcourir l'arborescence en parallèle (pool interne
/// basé sur rayon) au lieu d'une récursion synchrone mono-thread.
fn scan_dir_blocking(
    app: &tauri::AppHandle,
    scan_id: &str,
    dir: &str,
    exts: &[String],
    move_dir: &str,
) -> Vec<String> {
    use jwalk::WalkDir;
    use std::time::Instant;

    // Le dossier de déplacement des originaux (« Déplacer » après vérification) est ignoré : sinon
    // un rescan remet les originaux dans la file. Filtré sur les enfants, donc la racine scannée
    // elle-même reste scannée si l'utilisateur la choisit explicitement.
    let skip_dir = move_dir.to_string();

    let mut results = Vec::new();
    let mut last_emit = Instant::now();

    for entry in WalkDir::new(dir)
        .max_depth(MAX_SCAN_DEPTH)
        .skip_hidden(false)
        .process_read_dir(move |_depth, _path, _state, children| {
            children.retain(|child| match child {
                Ok(e) => {
                    !(e.file_type().is_dir()
                        && crate::services::source_action::is_move_dir(&e.path(), &skip_dir))
                }
                Err(_) => true,
            });
        })
        .into_iter()
        .flatten()
    {
        let path = entry.path();
        let is_file = entry.file_type().is_file();
        if !is_file {
            continue;
        }
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_lowercase())
            .unwrap_or_default();
        if exts.contains(&ext) {
            if let Some(p) = path.to_str() {
                results.push(p.to_string());
                // Throttle temporel : au plus un événement toutes les
                // PROGRESS_MIN_INTERVAL, quel que soit le nombre de fichiers
                // trouvés entre-temps. Évite de saturer le thread JS du
                // webview (et donc de faire laguer le scroll de l'UI) sur un
                // dossier avec énormément de correspondances.
                if last_emit.elapsed() >= PROGRESS_MIN_INTERVAL {
                    last_emit = Instant::now();
                    let _ = app.emit(
                        "scan-progress",
                        ScanProgress {
                            scan_id: scan_id.to_string(),
                            found: results.len(),
                            done: false,
                        },
                    );
                }
            }
        }
    }

    results.sort();
    let _ = app.emit(
        "scan-progress",
        ScanProgress {
            scan_id: scan_id.to_string(),
            found: results.len(),
            done: true,
        },
    );
    results
}

/// Scanne un dossier (récursivement) à la recherche de fichiers dont
/// l'extension figure dans `extensions`.
///
/// Rendu `async` + exécuté via `spawn_blocking` : sur un dossier réseau (NAS)
/// ou une arborescence très profonde/large, le parcours ne bloque plus un
/// thread du pool de commandes Tauri. `scan_id` (généré côté front, ex. un
/// UUID ou un timestamp) permet au front de filtrer les événements
/// `scan-progress` correspondant à CE scan si plusieurs scans se
/// chevauchent.
#[tauri::command]
pub async fn scan_folder(
    app: tauri::AppHandle,
    folder: String,
    extensions: Vec<String>,
    scan_id: String,
) -> Result<Vec<String>, String> {
    let exts: Vec<String> = extensions.iter().map(|e| e.to_lowercase()).collect();
    let move_dir = super::settings::load_encoding_prefs().source_move_dir;
    tauri::async_runtime::spawn_blocking(move || {
        scan_dir_blocking(&app, &scan_id, &folder, &exts, &move_dir)
    })
    .await
    .map_err(|e| format!("Erreur interne du scan : {}", e))
}

/// Développe une liste de chemins déposés dans la fenêtre : les dossiers sont
/// scannés récursivement (comme `scan_folder`), les autres chemins sont
/// conservés tels quels (le filtrage par extension reste fait côté front, qui
/// journalise les formats non supportés). Les doublons sont supprimés en
/// conservant l'ordre.
#[tauri::command]
pub async fn expand_dropped_paths(
    app: tauri::AppHandle,
    paths: Vec<String>,
    extensions: Vec<String>,
) -> Result<Vec<String>, String> {
    let exts: Vec<String> = extensions.iter().map(|e| e.to_lowercase()).collect();
    let move_dir = super::settings::load_encoding_prefs().source_move_dir;
    tauri::async_runtime::spawn_blocking(move || {
        let mut seen = std::collections::HashSet::new();
        let mut out = Vec::new();
        for p in paths {
            let expanded = if std::path::Path::new(&p).is_dir() {
                scan_dir_blocking(&app, "drop", &p, &exts, &move_dir)
            } else {
                vec![p]
            };
            for e in expanded {
                if seen.insert(e.clone()) {
                    out.push(e);
                }
            }
        }
        out
    })
    .await
    .map_err(|e| format!("Erreur interne du scan : {}", e))
}

/// Sous-titres posés à côté de ces vidéos (`services::subtitles::side`). `extensions` : extensions vidéo connues, pour savoir
/// si une vidéo est seule dans son dossier.
#[tauri::command]
pub async fn find_side_subtitles(
    videos: Vec<String>,
    extensions: Vec<String>,
) -> Result<Vec<crate::services::subtitles::side::VideoSideSubtitles>, String> {
    tauri::async_runtime::spawn_blocking(move || crate::services::subtitles::side::find(&videos, &extensions))
        .await
        .map_err(|e| format!("Recherche des sous-titres impossible : {e}"))
}

#[derive(serde::Serialize, serde::Deserialize, Debug)]
pub struct SubtitleTrack {
    pub index: u32,
    pub stream_index: u32,
    pub language: String,
    pub title: String,
    pub codec: String,
}

#[tauri::command]
pub async fn list_subtitle_tracks(path: String) -> Result<Vec<SubtitleTrack>, String> {
    let cfg = resolve_config(load_config());
    let ffprobe = std::path::Path::new(&cfg.ffmpeg_path)
        .with_file_name(if cfg!(windows) { "ffprobe.exe" } else { "ffprobe" });

    // BUG-04 : CREATE_NO_WINDOW (0x08000000) est un flag Win32 ; conditionnel
    // pour que le code compile sur les cibles non-Windows.
    let mut ffprobe_cmd = tokio::process::Command::new(&ffprobe);
    ffprobe_cmd.args([
        "-v", "quiet",
        "-print_format", "json",
        "-show_streams",
        "-select_streams", "s",
        &path,
    ]);
    #[cfg(target_os = "windows")]
    ffprobe_cmd.creation_flags(0x08000000);
    let output = ffprobe_cmd
        .output()
        .await
        .map_err(|e| format!("ffprobe introuvable : {}", e))?;

    let json: serde_json::Value = serde_json::from_slice(&output.stdout)
        .map_err(|e| format!("Erreur parsing ffprobe : {}", e))?;

    let streams = json["streams"].as_array().cloned().unwrap_or_default();
    let mut tracks = Vec::new();
    for (i, s) in streams.iter().enumerate() {
        let codec = s["codec_name"].as_str().unwrap_or("unknown").to_string();
        let lang = s["tags"]["language"].as_str().unwrap_or("und").to_string();
        let title = s["tags"]["title"].as_str().unwrap_or("").to_string();
        let stream_index = s["index"].as_u64().unwrap_or(0) as u32;
        tracks.push(SubtitleTrack {
            index: i as u32,
            stream_index,
            language: lang,
            title,
            codec,
        });
    }
    Ok(tracks)
}

#[tauri::command]
pub async fn extract_subtitles(
    source_path: String,
    track_index: u32,
    output_path: String,
) -> Result<(), String> {
    use std::sync::atomic::Ordering;

    // Vérifier le flag d'annulation AVANT de lancer FFmpeg.
    if crate::state::CANCEL_EXTRACTION.load(Ordering::Acquire) {
        return Err("cancelled".to_string());
    }

    let cfg = resolve_config(load_config());

    // BUG-04 : conditionnel sur Windows uniquement.
    let mut ffmpeg_cmd = tokio::process::Command::new(&cfg.ffmpeg_path);
    ffmpeg_cmd.args([
        "-y",
        "-i", &source_path,
        "-map", &format!("0:s:{}", track_index),
        &output_path,
    ]);
    #[cfg(target_os = "windows")]
    ffmpeg_cmd.creation_flags(0x08000000);
    let mut child = ffmpeg_cmd
        .spawn()
        .map_err(|e| format!("Erreur lancement ffmpeg : {}", e))?;

    // Stocker le PID pour permettre un kill immédiat depuis cancel_subtitle_extraction.
    if let Some(pid) = child.id() {
        crate::state::EXTRACTION_PID.store(pid, Ordering::Release);
    }

    let status = child
        .wait()
        .await
        .map_err(|e| format!("Erreur attente ffmpeg : {}", e))?;

    // Remettre le PID à NO_PID une fois terminé.
    crate::state::EXTRACTION_PID.store(u32::MAX, Ordering::Relaxed);

    // Si le process a été tué par cancel, retourner "cancelled" proprement.
    if crate::state::CANCEL_EXTRACTION.load(Ordering::Acquire) {
        return Err("cancelled".to_string());
    }

    if status.success() {
        Ok(())
    } else {
        Err(format!(
            "ffmpeg a échoué (code {})",
            status.code().unwrap_or(-1)
        ))
    }
}

/// Extrait un sous-titre TEXTE interne en SRT dans le cache (`subtitle_cache/embedded/`) pour l'aperçu du calage.
/// `sub_rank` = rang de la piste parmi les sous-titres du fichier (`-map 0:s:N`, comme `extract_subtitles`).
/// Le `.srt` est réutilisé tant que le fichier source n'a pas changé (clé : chemin, rang, taille, date).
/// Un sous-titre IMAGE (PGS, VobSub) ne peut pas être converti en texte : l'erreur le dit, le décalage reste
/// applicable à l'encodage (`-itsoffset`), seul l'aperçu du texte manque.
/// `keep_ass` : piste ASS/SSA copiée telle quelle en `.ass` (styles conservés, pour l'éditeur de styles) au lieu
/// d'être convertie en SRT.
#[tauri::command]
pub async fn extract_embedded_subtitle(source_path: String, sub_rank: u32, keep_ass: Option<bool>) -> Result<String, String> {
    let keep_ass = keep_ass.unwrap_or(false);
    use std::hash::{Hash, Hasher};

    let meta = std::fs::metadata(&source_path).map_err(|e| format!("Fichier illisible : {}", e))?;
    let stamp = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    (&source_path, sub_rank, meta.len(), stamp).hash(&mut hasher);
    let ext = if keep_ass { "ass" } else { "srt" };
    let name = format!("{:016x}", hasher.finish());

    let dir = crate::services::subtitles::cache::default_cache_dir().join("embedded");
    let out = dir.join(format!("{}.{}", name, ext));
    if out.is_file() {
        return Ok(out.to_string_lossy().to_string());
    }
    std::fs::create_dir_all(&dir).map_err(|e| format!("Cache illisible : {}", e))?;
    // Écriture dans un `.part` puis renommage : un ffmpeg interrompu ne laisse jamais un SRT tronqué.
    let part = dir.join(format!("{}.{}.part", name, ext));

    let cfg = resolve_config(load_config());
    // MKV : les répliques sont lues par l'index du fichier (moins d'une seconde) au lieu de parcourir tout le film.
    // Un ASS gardé tel quel est alors prêt ; sinon ffmpeg convertit ce petit fichier texte, et non la vidéo.
    let direct = read_indexed_subtitle(&source_path, sub_rank).await;
    let small = match direct {
        Some(t) => {
            use crate::services::media::mkv_subs::TextFormat;
            if keep_ass && t.format == TextFormat::Ass {
                std::fs::write(&part, &t.bytes).map_err(|e| format!("Cache illisible : {}", e))?;
                std::fs::rename(&part, &out).map_err(|e| format!("Cache illisible : {}", e))?;
                return Ok(out.to_string_lossy().to_string());
            }
            let raw = dir.join(format!("{}.{}", name, if t.format == TextFormat::Ass { "raw.ass" } else { "raw.srt" }));
            std::fs::write(&raw, &t.bytes).ok().map(|_| raw)
        }
        None => None,
    };
    let (input, map) = match &small {
        Some(p) => (p.to_string_lossy().to_string(), "0:s:0".to_string()),
        None => (source_path.clone(), format!("0:s:{}", sub_rank)),
    };
    let mut cmd = tokio::process::Command::new(&cfg.ffmpeg_path);
    cmd.args([
        "-y", "-v", "error",
        "-i", &input,
        "-map", &map,
        "-c:s", if keep_ass { "copy" } else { "srt" },
        "-f", ext,
    ]);
    cmd.arg(&part);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);
    let output = cmd
        .output()
        .await;
    if let Some(p) = &small {
        let _ = std::fs::remove_file(p);
    }
    let output = output.map_err(|e| format!("ffmpeg introuvable : {}", e))?;

    if !output.status.success() {
        let _ = std::fs::remove_file(&part);
        let stderr = String::from_utf8_lossy(&output.stderr).to_lowercase();
        return Err(if stderr.contains("bitmap") || stderr.contains("subtitle encoding currently only possible") {
            "Sous-titre image (PGS, VobSub) : aperçu du texte impossible.".to_string()
        } else {
            format!("ffmpeg a échoué (code {})", output.status.code().unwrap_or(-1))
        });
    }
    std::fs::rename(&part, &out).map_err(|e| format!("Cache illisible : {}", e))?;
    Ok(out.to_string_lossy().to_string())
}

/// Piste de sous-titres texte d'un MKV lue par son index ; `None` = à extraire par ffmpeg.
async fn read_indexed_subtitle(source: &str, sub_rank: u32) -> Option<crate::services::media::mkv_subs::SubtitleText> {
    let is_mkv = std::path::Path::new(source).extension().is_some_and(|e| e.eq_ignore_ascii_case("mkv") || e.eq_ignore_ascii_case("mks"));
    if !is_mkv {
        return None;
    }
    // Début du fichier selon ffprobe : ffmpeg le retranche des temps, la lecture directe doit faire pareil.
    let mut cmd = tokio::process::Command::new(crate::utils::ffprobe_path());
    cmd.args(["-v", "error", "-show_entries", "format=start_time", "-of", "csv=p=0"]).arg(source);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);
    let probe = cmd.output().await.ok().filter(|o| o.status.success())?;
    let start: f64 = String::from_utf8_lossy(&probe.stdout).trim().parse().ok()?;
    let path = std::path::PathBuf::from(source);
    tokio::task::spawn_blocking(move || {
        crate::services::media::mkv_subs::read_track(&path, sub_rank as usize, (start * 1000.0).round() as i64)
    })
    .await
    .ok()
    .flatten()
}

/// Annule immédiatement l'extraction de sous-titres en cours.
/// Positionne le flag `CANCEL_EXTRACTION` et tue le process FFmpeg actif.
#[tauri::command]
pub fn cancel_subtitle_extraction() {
    crate::state::request_cancel_extraction();
}

/// Remet l'état d'extraction à zéro avant de démarrer un nouveau batch.
/// Doit être appelé au début de chaque `startSubtitleExtraction()` côté front.
#[tauri::command]
pub fn reset_subtitle_extraction() {
    crate::state::reset_extraction_state();
}

/// Arguments ffmpeg d'une image fixe.
/// - vignette (défaut) : JPEG 480 px de large, rapide (liste, chapitres, aperçu avant lecture) ;
/// - `full` : pleine définition, PNG sans perte et 8 bits (`rgb24`), pour comparer source et sortie : seuls les défauts
///   de l'encodage sont visibles, pas ceux d'une recompression JPEG.
/// `-ss` avant `-i` : ffmpeg part de l'image clé précédente puis décode jusqu'au temps demandé (recherche exacte, active
/// par défaut), donc deux fichiers interrogés au même temps donnent la même image.
fn thumbnail_args(ts: &str, path: &str, out: &str, full: bool) -> Vec<String> {
    let mut a: Vec<String> = vec!["-threads".into(), STILL_THREADS.into(), "-ss".into(), ts.into(), "-i".into(), path.into(), "-frames:v".into(), "1".into()];
    if full {
        a.extend(["-pix_fmt".into(), "rgb24".into()]);
    } else {
        a.extend(["-vf".into(), "scale=480:-1".into(), "-q:v".into(), "3".into()]);
    }
    a.extend(["-y".into(), out.into()]);
    a
}

/// Instant à demander à ffmpeg (`-seek_timestamp 1`, donc en temps du fichier) pour obtenir dans `target` l'image affichée à
/// `t` secondes dans `played`. ffmpeg rend la première image APRÈS l'instant demandé : on vise trois quarts d'image plus
/// tôt, sinon un arrondi d'une milliseconde ou un son qui commence avant l'image donnerait l'image suivante d'un côté.
/// Le repère commun est la première image vidéo, que l'encodage conserve même si le fichier ne commence pas à 0.
fn still_seek(t: f64, played: &PlaybackProbe, target: &PlaybackProbe) -> f64 {
    let since_first_frame = (t + played.start_time - played.video_start).max(0.0);
    let frame = 1.0 / target.fps.unwrap_or(25.0).clamp(1.0, 240.0);
    target.video_start + since_first_frame - frame * 0.75
}

/// « HH:MM:SS.mmm » en secondes.
fn timestamp_secs(ts: &str) -> Option<f64> {
    ts.split(':').try_fold(0.0, |acc, part| part.parse::<f64>().ok().map(|v| acc * 60.0 + v))
}

/// Flux TS (`.ts`, `.m2ts`) : sans index, ffmpeg s'y cale jusqu'à une seconde trop loin. On part donc 5 s plus tôt et on
/// garde la première image à partir de `at`, en gardant les temps du fichier (`-copyts`).
fn transport_still_args(at: f64, path: &str, out: &str) -> Vec<String> {
    let start = format!("{:.6}", at - 5.0);
    let pick = format!("select=gte(t\\,{at:.6})");
    ["-threads", STILL_THREADS, "-copyts", "-seek_timestamp", "1", "-ss", &start, "-i", path, "-frames:v", "1", "-vf", &pick, "-pix_fmt", "rgb24", "-y", out]
        .map(String::from)
        .to_vec()
}

/// Arguments de l'image comparée ; `None` si l'un des deux fichiers ne se laisse pas sonder.
async fn paired_still_args(ts: &str, path: &str, played: &str, out: &str) -> Option<Vec<String>> {
    let (a, b) = tokio::join!(probe_for_playback(played.into()), probe_for_playback(path.into()));
    let (played, target) = (a.ok()?, b.ok()?);
    let at = still_seek(timestamp_secs(ts)?, &played, &target);
    if target.container.contains("mpegts") {
        return Some(transport_still_args(at, path, out));
    }
    let mut args = vec!["-seek_timestamp".to_string(), "1".into()];
    args.extend(thumbnail_args(&format!("{at:.6}"), path, out, true));
    Some(args)
}

/// Fils de décodage d'une image fixe. Par défaut FFmpeg en ouvre un par cœur, chacun avec ses images décodées : ~700 Mo
/// en 4K 10 bits pour une seule vignette.
const STILL_THREADS: &str = "2";
/// Images fixes calculées en même temps dans toute l'app ; les suivantes attendent leur tour.
static STILL_SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
/// Au-delà, l'image est abandonnée et son FFmpeg arrêté (disque saturé, fichier abîmé).
const STILL_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(60);

/// Génère une image fixe depuis un fichier vidéo via ffmpeg.
/// Retourne le contenu encodé en base64 (vignette JPEG), ou une URI `data:image/png;base64,…` en mode `full`.
/// `timestamp` : position au format "HH:MM:SS" ou "HH:MM:SS.mmm" (défaut : "00:00:30").
/// `full` : pleine définition, PNG sans perte (comparaison source / sortie) ; absent = vignette 480 px.
/// `played` (avec `full`) : fichier lu, auquel `timestamp` se rapporte ; `path` rend alors la même image que lui.
#[tauri::command]
pub async fn generate_thumbnail(path: String, timestamp: Option<String>, full: Option<bool>, played: Option<String>) -> Result<String, String> {
    let ts = timestamp.unwrap_or_else(|| "00:00:30".to_string());
    let full = full.unwrap_or(false);
    let cfg = resolve_config(load_config());

    // Fichier temporaire unique basé sur le hash du chemin + timestamp (+ mode)
    let hash = {
        use std::collections::hash_map::DefaultHasher;
        use std::hash::{Hash, Hasher};
        let mut h = DefaultHasher::new();
        path.hash(&mut h);
        ts.hash(&mut h);
        full.hash(&mut h);
        played.hash(&mut h);
        h.finish()
    };
    let ext = if full { "png" } else { "jpg" };
    let tmp_path = std::env::temp_dir().join(format!("renc_thumb_{:x}.{}", hash, ext));
    let out = tmp_path.to_str().ok_or("Chemin temporaire invalide")?;

    let _slot = STILL_SLOTS.acquire().await.map_err(|e| e.to_string())?;
    let mut cmd = tokio::process::Command::new(&cfg.ffmpeg_path);
    let paired = match played.as_deref().filter(|_| full) {
        Some(played) => paired_still_args(&ts, &path, played, out).await,
        None => None,
    };
    cmd.args(paired.unwrap_or_else(|| thumbnail_args(&ts, &path, out, full)));
    cmd.stdin(std::process::Stdio::null()).kill_on_drop(true);
    // Windows : pas de fenêtre console, priorité sous la normale (une image ne doit gêner ni l'encodage ni le PC).
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000 | 0x4000);

    let Ok(output) = tokio::time::timeout(STILL_TIMEOUT, cmd.output()).await else {
        let _ = std::fs::remove_file(&tmp_path);
        return Err("Image trop longue à calculer.".into());
    };
    let output = output.map_err(|e| format!("ffmpeg introuvable : {}", e))?;

    if !output.status.success() {
        // Nettoyage fichier partiel
        let _ = std::fs::remove_file(&tmp_path);
        return Err(format!(
            "ffmpeg a échoué (code {}) : {}",
            output.status.code().unwrap_or(-1),
            String::from_utf8_lossy(&output.stderr).chars().take(300).collect::<String>()
        ));
    }

    let bytes = std::fs::read(&tmp_path)
        .map_err(|e| format!("Lecture thumbnail : {}", e))?;
    let _ = std::fs::remove_file(&tmp_path);

    use base64::Engine as _;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(if full { format!("data:image/png;base64,{b64}") } else { b64 })
}

/// Score d'une scène mesuré à la demande (lecteur) : métrique effectivement utilisée et score.
#[derive(serde::Serialize)]
pub struct SceneQuality {
    pub metric: String,
    pub score: f32,
}

/// Mesure la qualité de la sortie face à la source sur une fenêtre courte (lecteur de l'inspecteur,
/// comparaison d'un fichier terminé). VMAF si ce FFmpeg l'inclut, sinon SSIM. Une seule mesure à
/// la fois (la précédente est arrêtée) ; indépendante de l'encodage ; rien n'est enregistré.
/// `ref_width` / `ref_height` : définition de la source (la sortie y est remise si elle diffère).
#[tauri::command]
pub async fn measure_scene_quality(
    output: String,
    source: String,
    start_secs: f64,
    duration_secs: f64,
    ref_width: Option<u32>,
    ref_height: Option<u32>,
) -> Result<SceneQuality, String> {
    use crate::services::quality::{build_window_quality_args, measure_window, next_scene_gen, QualityMetric};
    let gen = next_scene_gen();
    let cfg = resolve_config(load_config());
    let ffmpeg = std::path::PathBuf::from(&cfg.ffmpeg_path);
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4);
    let ref_size = ref_width.zip(ref_height);
    let mut last = String::from("aucune métrique disponible");
    for metric in [QualityMetric::Vmaf, QualityMetric::Ssim] {
        let args = build_window_quality_args(metric, &output, &source, start_secs, duration_secs, ref_size, threads)
            .ok_or("fenêtre de mesure invalide")?;
        match measure_window(&ffmpeg, metric, args, gen).await {
            Ok(score) => return Ok(SceneQuality { metric: metric.as_str().to_string(), score }),
            // VMAF absent de ce build : on essaie SSIM.
            Err(e) if e.missing_filter => last = e.message,
            Err(e) => return Err(e.message),
        }
    }
    Err(last)
}

/// Arrête la mesure de scène en cours (fichier changé, lecteur fermé).
#[tauri::command]
pub fn cancel_scene_quality() {
    crate::services::quality::next_scene_gen();
}

/// Renvoie, parmi les chemins fournis, ceux qui existent encore sur le disque.
/// Utilisé à la restauration de la session pour écarter les fichiers déplacés,
/// supprimés ou situés sur un disque non monté.
#[tauri::command]
pub async fn check_paths_exist(paths: Vec<String>) -> Vec<String> {
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .into_iter()
            .filter(|p| std::path::Path::new(p).is_file())
            .collect()
    })
    .await
    .unwrap_or_default()
}

/// Taille d'un fichier en Mo ; `None` s'il est introuvable. Pour une vidéo illisible, dont l'analyse ne donne rien.
#[tauri::command]
pub async fn file_size_mb(path: String) -> Option<f64> {
    let meta = tokio::fs::metadata(&path).await.ok()?;
    #[allow(clippy::cast_precision_loss)]
    meta.is_file().then_some(meta.len() as f64 / 1_048_576.0)
}

/// À appeler au démarrage : si l'app s'est arrêtée brutalement pendant un
/// encodage, supprime le fichier de sortie partiel et le signale au front.
#[tauri::command]
pub async fn recover_from_crash() -> Option<crate::utils::CrashRecovery> {
    tauri::async_runtime::spawn_blocking(crate::utils::recover_from_crash)
        .await
        .unwrap_or(None)
}
/// Écart de durée toléré entre la source et la sortie (secondes) : arrondis des conteneurs, dernière image ou son plus court.
const QUICK_CHECK_TOLERANCE: f64 = 2.0;

/// Les deux durées sont connues et concordent.
fn durations_match(source: f64, output: f64) -> bool {
    source > 0.0 && output > 0.0 && (source - output).abs() <= QUICK_CHECK_TOLERANCE
}

/// Contrôle rapide d'une sortie encodée sans vérification, avant de toucher à l'original : même durée que la source, et
/// dernières secondes de la vidéo décodées sans erreur (un fichier tronqué ou abîmé échoue ici).
async fn quick_check_output(source: &str, output: &str) -> Result<(), String> {
    let refuse = |why: &str| format!("Original conservé : {why}.");
    let (a, b) = tokio::join!(probe_for_playback(source.into()), probe_for_playback(output.into()));
    let (a, b) = (a.map_err(|_| refuse("il est illisible"))?, b.map_err(|_| refuse("la nouvelle vidéo est illisible"))?);
    if !durations_match(a.duration, b.duration) {
        return Err(refuse("la nouvelle vidéo n'a pas la même durée"));
    }
    let cfg = resolve_config(load_config());
    let mut cmd = tokio::process::Command::new(&cfg.ffmpeg_path);
    cmd.args(["-nostdin", "-v", "error", "-sseof", "-5", "-i", output, "-map", "0:v:0", "-frames:v", "300", "-f", "null", "-"]);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(0x08000000);
    let done = cmd.output().await.map_err(|e| format!("ffmpeg introuvable : {e}"))?;
    if !done.status.success() || !done.stderr.is_empty() {
        return Err(refuse("la fin de la nouvelle vidéo ne se lit pas correctement"));
    }
    Ok(())
}

/// Applique APRÈS COUP l'action « déplacer » / « corbeille » sur la source d'un fichier déjà
/// encodé, depuis le rapport de vérification (aucun réencodage).
///
/// `verify_status` : statut du rapport affiché (`"ok"` | `"warning"` | `"failed"`), ou `"none"` si le fichier a été encodé
/// sans vérification (un contrôle rapide est alors fait ici). Le service refuse tout sauf `"ok"` : la source n'est jamais touchée sur la foi d'un fichier non contrôlé.
#[tauri::command]
pub async fn apply_source_action(
    source_path: String,
    output_path: String,
    action: String,
    move_dir: String,
    verify_status: String,
) -> Result<crate::models::SourceActionResult, String> {
    use crate::models::VerifyStatus;
    use crate::services::source_action as sa;

    let verify = match verify_status.as_str() {
        "ok" => Some(VerifyStatus::Ok),
        "warning" => Some(VerifyStatus::Warning),
        "failed" => Some(VerifyStatus::Failed),
        // Encodé sans vérification : contrôle rapide maintenant, sinon rien ne prouve que la sortie est bonne.
        "none" => {
            quick_check_output(&source_path, &output_path).await?;
            Some(VerifyStatus::Ok)
        }
        _ => None,
    };
    tauri::async_runtime::spawn_blocking(move || {
        sa::apply_later(
            &action,
            verify,
            std::path::Path::new(&source_path),
            std::path::Path::new(&output_path),
            &move_dir,
            &sa::system_trash,
        )
    })
    .await
    .map_err(|_| "tâche interrompue".to_string())?
}

/// Aperçu du tri en bibliothèque pour UN fichier (Paramètres › Bibliothèque, onglet Configuration).
#[derive(serde::Serialize)]
pub struct LibraryPreview {
    /// `"off"` (aucun tri prévu) | `"ok"` (rangé dans `dir`) | `"kept"` (tri voulu mais impossible : `reason`).
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dir: Option<String>,
    /// Chemin complet prévu (dossier + nom de fichier).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

/// Calcule, sans toucher au disque, où serait rangé le fichier encodé. Même fonction pure que
/// l'encodage (`library_sort::preview_path`, qui appelle `destination_dir_resolved`) : l'aperçu ne peut pas diverger du résultat réel.
#[tauri::command]
pub fn preview_library_path(
    job: crate::services::library_sort::LibrarySortJob,
    file_name: String,
) -> LibraryPreview {
    use crate::services::library_sort as ls;
    match ls::preview_path(&job, &file_name) {
        Ok(None) => LibraryPreview { status: "off".into(), dir: None, path: None, reason: None },
        Ok(Some(p)) => LibraryPreview {
            status: "ok".into(),
            dir: Some(p.dir.to_string_lossy().into_owned()),
            path: p.path.map(|x| x.to_string_lossy().into_owned()),
            reason: None,
        },
        Err(why) => LibraryPreview { status: "kept".into(), dir: None, path: None, reason: Some(why) },
    }
}


/// Un rangement différé à exécuter (validation « avant de déplacer »).
#[derive(serde::Deserialize)]
pub struct LibraryMove {
    /// Clé renvoyée telle quelle (chemin source du fichier) pour que le front associe le résultat.
    pub key: String,
    /// Fichier encodé à ranger (là où l'encodage l'a laissé).
    pub output_path: String,
    pub name: String,
    pub job: crate::services::library_sort::LibrarySortJob,
}

#[derive(serde::Serialize)]
pub struct LibraryMoveResult {
    pub key: String,
    pub result: crate::services::library_sort::LibrarySortResult,
}

/// Exécute les rangements validés par l'utilisateur, dans l'ordre. La destination est recalculée ici
/// (`library_sort::apply`) : le front ne fournit jamais de dossier de destination.
#[tauri::command]
pub async fn apply_library_sort(moves: Vec<LibraryMove>) -> Result<Vec<LibraryMoveResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        moves
            .into_iter()
            .map(|m| LibraryMoveResult {
                result: crate::services::library_sort::apply(&m.job, std::path::Path::new(&m.output_path), &m.name),
                key: m.key,
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

// ─── Renommage seul (sans copie ni encodage) ─────────────────────────────────

#[derive(serde::Deserialize)]
pub struct RenameItem {
    pub from: String,
    pub to: String,
}

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct RenameResult {
    pub from: String,
    pub to: String,
    pub ok: bool,
    pub error: Option<String>,
}

/// Renomme un fichier sur place (même volume : `rename`, aucune copie). Refuse d'écraser un fichier existant ;
/// un changement de casse seule (`a.mkv` → `A.mkv`) est permis, Windows voyant le même fichier.
fn rename_one(from: &std::path::Path, to: &std::path::Path) -> Result<(), String> {
    if !from.is_file() {
        return Err("Fichier source introuvable".into());
    }
    let same_file = from.to_string_lossy().to_lowercase() == to.to_string_lossy().to_lowercase();
    if to.exists() && !same_file {
        return Err("Un fichier porte déjà ce nom".into());
    }
    if let Some(parent) = to.parent() {
        if !parent.is_dir() {
            return Err("Dossier de destination introuvable".into());
        }
    }
    std::fs::rename(from, to).map_err(|e| format!("Renommage impossible : {e}"))
}

/// Renomme une liste de fichiers, dans l'ordre ; chaque fichier a son propre résultat (un échec n'arrête pas les autres).
#[tauri::command]
pub async fn rename_files_in_place(items: Vec<RenameItem>) -> Result<Vec<RenameResult>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        items
            .into_iter()
            .map(|it| {
                let r = rename_one(std::path::Path::new(&it.from), std::path::Path::new(&it.to));
                RenameResult { ok: r.is_ok(), error: r.err(), from: it.from, to: it.to }
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod rename_tests {
    use super::rename_one;

    #[test]
    fn renomme_sans_ecraser() {
        let dir = std::env::temp_dir().join(format!("rencodex_rename_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let a = dir.join("a.mkv");
        let b = dir.join("b.mkv");
        std::fs::write(&a, b"x").unwrap();
        std::fs::write(&b, b"y").unwrap();
        assert!(rename_one(&a, &b).is_err(), "ne doit pas écraser b");
        let c = dir.join("c.mkv");
        assert!(rename_one(&a, &c).is_ok());
        assert!(c.is_file() && !a.exists());
        // Casse seule : permis.
        let upper = dir.join("C.mkv");
        assert!(rename_one(&c, &upper).is_ok());
        assert!(rename_one(&dir.join("absent.mkv"), &dir.join("z.mkv")).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[cfg(test)]
mod dirs_exist_tests {
    use super::{create_dir, dirs_exist};

    #[test]
    fn create_dir_makes_parents_and_accepts_existing() {
        let root = std::env::temp_dir().join(format!("rencodex_create_dir_{}", std::process::id()));
        let nested = root.join("a").join("b");
        let p = nested.to_string_lossy().into_owned();
        assert!(create_dir(p.clone()).is_ok());
        assert!(nested.is_dir());
        assert!(create_dir(p).is_ok());
        assert!(create_dir("  ".into()).is_err());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn reports_each_path_in_order() {
        let tmp = std::env::temp_dir();
        let got = dirs_exist(vec![
            tmp.to_string_lossy().into_owned(),
            tmp.join("rencodex_absent_dir_42").to_string_lossy().into_owned(),
            "   ".into(),
        ]);
        assert_eq!(got, vec![true, false, false]);
    }
}

#[cfg(test)]
mod thumbnail_args_tests {
    use super::{still_seek, thumbnail_args, timestamp_secs, transport_still_args};
    use crate::services::media::playback_probe::{parse_playback_probe, PlaybackProbe};

    fn probe(start: &str, video: &str) -> PlaybackProbe {
        parse_playback_probe(&serde_json::json!({
            "format": { "start_time": start },
            "streams": [{ "codec_type": "video", "start_time": video, "avg_frame_rate": "25/1" }],
        })).unwrap()
    }

    /// Rang de l'image rendue par ffmpeg : la première à partir de l'instant demandé.
    fn picked(seek: f64, p: &PlaybackProbe) -> i64 {
        (((seek - p.video_start) * 25.0).ceil() as i64).max(0)
    }

    #[test]
    fn meme_image_des_deux_cotes_meme_si_la_source_ne_commence_pas_a_zero() {
        for (source, output) in [(probe("0", "0"), probe("0", "0")), (probe("-0.006", "0"), probe("0", "0")), (probe("1.4", "1.45"), probe("0", "0.05"))] {
            for k in [0_i64, 1, 250, 5000] {
                for jitter in [-0.001, 0.0, 0.001, 0.008] {
                    let t = k as f64 / 25.0 + output.video_start + jitter;
                    assert_eq!(picked(still_seek(t, &output, &source), &source), k);
                    assert_eq!(picked(still_seek(t, &output, &output), &output), k);
                }
            }
        }
    }

    #[test]
    fn flux_ts_part_plus_tot_et_choisit_l_image() {
        let a = transport_still_args(12.5, "in.ts", "out.png");
        assert_eq!(a[..9], ["-threads", "2", "-copyts", "-seek_timestamp", "1", "-ss", "7.500000", "-i", "in.ts"]);
        assert!(a.contains(&"select=gte(t\\,12.500000)".to_string()));
    }

    #[test]
    fn durees_comparees_avant_de_toucher_a_l_original() {
        assert!(super::durations_match(120.0, 121.5));
        assert!(!super::durations_match(120.0, 90.0));
        assert!(!super::durations_match(0.0, 0.0));
    }

    #[test]
    fn lit_une_position() {
        assert_eq!(timestamp_secs("01:02:03.500"), Some(3723.5));
        assert_eq!(timestamp_secs("x"), None);
    }

    #[test]
    fn vignette_reste_un_jpeg_480() {
        let a = thumbnail_args("00:00:30", "in.mkv", "out.jpg", false);
        assert_eq!(a, ["-threads", "2", "-ss", "00:00:30", "-i", "in.mkv", "-frames:v", "1", "-vf", "scale=480:-1", "-q:v", "3", "-y", "out.jpg"]);
    }

    #[test]
    fn pleine_definition_sans_mise_a_l_echelle() {
        let a = thumbnail_args("00:00:03.320", "in.mkv", "out.png", true);
        assert_eq!(a, ["-threads", "2", "-ss", "00:00:03.320", "-i", "in.mkv", "-frames:v", "1", "-pix_fmt", "rgb24", "-y", "out.png"]);
        assert!(!a.iter().any(|x| x.starts_with("scale")));
    }
}
