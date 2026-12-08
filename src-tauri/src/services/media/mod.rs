//! Analyse et encodage des fichiers média.
//!
//! Découpé en sous-modules ; tous les items publics sont ré-exportés ici, donc les chemins
//! `services::media::…` utilisés par le reste du crate et par les tests restent inchangés.
//!
//! - [`analyze`]       : ffprobe → `FileAnalysis` (pistes, HDR / Dolby Vision, chapitres)
//! - [`ffmpeg_args`]   : construction de la ligne de commande FFmpeg
//! - [`metadata_args`] : titres, tags globaux, chapitres, pièces jointes, mention « encodeur »
//! - [`collisions`]    : collisions de fichiers de sortie et numérotation
//!
//! `start_encoding` (orchestration de la file, progression, notifications) reste ici.

pub mod playback_probe;
pub mod proxy;
pub mod waveform;
pub mod preview_stream;
mod analyze;
mod collisions;
#[cfg(target_os = "windows")]
mod job_object;
mod batch_notify;
pub use batch_notify::BatchNotify;
mod ffmpeg_args;
pub mod cuts;
mod metadata_args;

#[allow(unused_imports)]
pub use analyze::{
    bit_depth_from, stream_extra_from, analyze_file,
};

#[allow(unused_imports)]
pub use ffmpeg_args::{
    DEFAULT_SUB_NONE, quote_arg, format_command_line, format_command_multiline,
    is_forced_or_sdh_title, format_offset_secs, pick_default_subtitle,
    subtitle_disposition_args, order_streams, merge_dispositions, merge_dispositions_ext, ExtraFlags, build_ffmpeg_args, styleable_internal_subs, included_internal_subs,
};

#[allow(unused_imports)]
pub use metadata_args::{
    track_title_edit_args, TITLE_KEEP, TITLE_CLEAR, TITLE_CLEANED, ENCODER_FFMPEG,
    ENCODER_RENCODEX, ENCODER_NONE, ENCODER_BRAND, sanitize_metadata_text, title_metadata_args,
    encoder_format_args, encoder_stream_args, TRACK_TITLE_KEEP, TRACK_TITLE_CLEAR,
    TRACK_TITLE_NORMALIZE, CHAPTERS_KEEP, CHAPTERS_REMOVE, channel_layout_label,
    normalized_audio_title, audio_title_args, chapters_map_value, METADATA_KEEP, METADATA_CLEAR,
    METADATA_TITLE_ONLY, ATTACHMENTS_REMOVE, ATTACHMENTS_KEEP, metadata_map_args,
    kept_source_title_args, attachments_map_args, active_custom_chapters, chapters_map_arg,
    chapters_ffmetadata, chapters_meta_path,
};

#[allow(unused_imports)]
pub use collisions::{
    OutputCollision, find_collisions, find_path_collisions, OnExists, same_path, numbered_output_path,
    effective_collision, should_delete_partial,
};

/// Fichier FFMETADATA temporaire des chapitres édités d'un job, supprimé à la destruction.
///
/// Créé juste avant le lancement de FFmpeg (qui le relit comme entrée, voir `build_ffmpeg_args`) ;
/// le `Drop` le retire quelle que soit l'issue de l'encodage (succès, erreur, annulation, saut).
/// Sans chapitres édités à écrire, ne crée rien.
pub struct ChaptersFile(Option<std::path::PathBuf>);

impl ChaptersFile {
    pub fn create(job: &crate::models::EncodeJob) -> Result<Self, String> {
        let Some(chapters) = active_custom_chapters(&job.chapters_mode, &job.custom_chapters) else {
            return Ok(Self(None));
        };
        let path = chapters_meta_path(&job.job_id);
        std::fs::write(&path, chapters_ffmetadata(chapters))
            .map_err(|e| format!("Impossible d'écrire le fichier de chapitres ({}) : {e}", path.display()))?;
        Ok(Self(Some(path)))
    }
}

impl Drop for ChaptersFile {
    fn drop(&mut self) {
        if let Some(p) = self.0.take() {
            let _ = std::fs::remove_file(p);
        }
    }
}

use std::process::Stdio;
use std::time::{Duration, Instant};

use tokio::process::Command;
use tokio::io::{AsyncBufReadExt, BufReader};
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;
use crate::naming::regex::{FFMPEG_FRAME, FFMPEG_OUT_TIME};
use crate::services::eta::{RateEstimator, compute_eta};

use crate::models::{EncodeJob, ProgressEvent, FileResult, EncodeSummary};
use std::sync::atomic::Ordering;
use crate::state::{
    CANCEL, SKIP, PAUSE, ENCODING, CHILD_PID,
    PERCENT, SPEED, REMAINING, FILE_INDEX, FILE_TOTAL,
    store_f64, lock_meta,
};
use crate::utils::{filename_of, delete_partial_output, ffmpeg_path, ffprobe_path, resolve_config};
use crate::services::notify::{
    discord_notify,
    discord_notify_start,
    discord_notify_file_done,
    discord_notify_error,
    discord_notify_progress,
};
use crate::commands::settings::load_config;

pub async fn start_encoding(
    app: AppHandle,
    jobs: Vec<EncodeJob>,
    on_exists: Option<String>,
    notify: Option<BatchNotify>,
) -> Result<EncodeSummary, String> {
    let on_exists = OnExists::parse(on_exists.as_deref());
    // Notifications choisies au récapitulatif pour CE lot ; absentes = réglages enregistrés.
    let notify = notify.unwrap_or_default();
    let discord_on = notify.discord_allowed();
    // Initialisation de la session — ordre délibéré : ENCODING=true en dernier
    // pour qu'un snapshot concurrent voie un état déjà cohérent.
    {
        CANCEL.store(false, Ordering::Relaxed);
        SKIP.store(false, Ordering::Relaxed);
        // PAUSE n'a pas besoin d'être réinitialisé ici : kill_ffmpeg_process
        // et resume_ffmpeg_process le gèrent, mais on le remet par sécurité.
        PAUSE.store(false, Ordering::Relaxed);
        CHILD_PID.store(u32::MAX, Ordering::Relaxed);
        FILE_TOTAL.store(jobs.len(), Ordering::Relaxed);
        FILE_INDEX.store(0, Ordering::Relaxed);
        store_f64(&PERCENT, 0.0);
        store_f64(&SPEED, 0.0);
        store_f64(&REMAINING, 0.0);
        store_f64(&crate::state::DONE_ORIGINAL_MB, 0.0);
        store_f64(&crate::state::DONE_ENCODED_MB, 0.0);
        {
            let mut meta = lock_meta();
            meta.current_file = String::new();
            meta.current_out = None;
            meta.start_time = Some(Instant::now());
            meta.queue_names = jobs.iter().map(|j| filename_of(&j.input_path)).collect();
        }
        // Release en dernier : garantit la visibilité des stores précédents.
        ENCODING.store(true, Ordering::Release);
    }

    // Bloque la mise en veille du système pendant toute la file : un lot de
    // plusieurs heures ne doit pas être interrompu. Garde RAII : relâchée aussi
    // sur `?`, retour anticipé ou panic.
    let sleep_guard = crate::services::power::prevent_sleep();

    let ffmpeg = ffmpeg_path();
    let total = jobs.len();
    let start_all = Instant::now();
    let mut results: Vec<FileResult> = Vec::new();

    // Charger la configuration avec resolve_config pour prendre en compte les variables d'environnement
    // `mut` : la config est rechargée en cours de file (voir plus bas) pour que
    // les changements Discord faits pendant l'encodage soient pris en compte.
    let mut cfg = resolve_config(load_config());
    
    // Notification de début d'encodage (si activée)
    if discord_on && cfg.discord_enabled && cfg.discord_notify_start && !cfg.discord_bot_token.is_empty() && !cfg.discord_log_channel_id.is_empty() {
        let total_size_mb: f64 = jobs.iter()
            .filter_map(|j| std::fs::metadata(&j.input_path).ok().map(|m| m.len() as f64 / 1_048_576.0))
            .sum();
        let crf_value = jobs.first().map(|j| j.crf).unwrap_or(28);
        let preset_value = jobs.first().map(|j| j.preset.clone()).unwrap_or_else(|| "p5".to_string());
        // Codec du lot (premier job, comme CRF/preset) ; « copy » si la vidéo n'est pas ré-encodée.
        let video_codec_value = jobs.first()
            .map(|j| if j.video_mode == "copy" { "copy".to_string() } else { j.video_codec.clone() })
            .unwrap_or_else(|| "hevc".to_string());
        let total_jobs = jobs.len();
        let token = cfg.discord_bot_token.clone();
        let channel = cfg.discord_log_channel_id.clone();
        
        let fields_start = crate::commands::discord::fields_for(&cfg, "start");
        let note_start = cfg.discord_custom_notes.get("start").cloned().unwrap_or_default();
        // Construire le label audio depuis la règle __default__ du premier job.
        // notify.rs ne connaît pas les prefs — c'est ici qu'on résout la valeur réelle.
        let audio_label = {
            let default_rule = crate::models::StreamAudioRule {
                action: "reencode".to_string(),
                target_codec: "aac".to_string(),
            };
            let rule = jobs.first()
                .and_then(|j| j.stream_audio_rules.get("__default__"))
                .unwrap_or(&default_rule);
            if rule.action == "copy" {
                format!("{} copy", rule.target_codec.to_uppercase())
            } else {
                let bitrate = jobs.first().map(|j| j.audio_bitrate).unwrap_or(192);
                format!("{} {}k", rule.target_codec.to_uppercase(), bitrate)
            }
        };
        tokio::spawn(async move {
            discord_notify_start(
                &token,
                &channel,
                total_jobs,
                total_size_mb,
                crf_value,
                &preset_value,
                &audio_label,
                &video_codec_value,
                &fields_start,
                &note_start,
            ).await;
        });
    }

    // BUG-07 : FFmpeg est invoqué avec `-y`, qui écrase silencieusement tout
    // fichier de sortie existant sans avertissement. Deux cas de collision
    // sont détectés ici, avant de lancer quoi que ce soit :
    //   1. Deux jobs de la même file visent le même output_path (ex. deux
    //      fichiers source homonymes dans des dossiers différents, dont le
    //      nom nettoyé produit la même sortie) — seul le premier serait
    //      conservé, le second écraserait silencieusement le premier.
    //   2. Le fichier de sortie existe déjà sur le disque (run précédent,
    //      fichier déposé manuellement, etc.) et serait écrasé sans prévenir.
    // Dans les deux cas, on refuse d'encoder ce job plutôt que de laisser
    // `-y` écraser une donnée existante : le job est marqué en erreur et
    // un événement `output-collision` est émis pour que l'UI puisse alerter
    // l'utilisateur (et lui proposer de renommer / choisir un autre dossier).
    let collisions: std::collections::HashMap<String, OutputCollision> =
        find_collisions(&jobs, |p| std::path::Path::new(p).exists())
            .into_iter()
            .map(|c| (c.job_id.clone(), c))
            .collect();

    // File d'attente mutable : permet à l'UI de réordonner les fichiers
    // "queued" pendant que le fichier courant encode (drag & drop en cours
    // d'encodage). On dépile en tête plutôt que d'itérer `jobs` directement,
    // pour que les réordonnancements demandés via la commande `reorder_queue`
    // pendant le traitement d'un fichier soient bien pris en compte pour les
    // suivants.
    crate::state::set_pending_queue(jobs.clone());
    let mut idx = 0usize;
    // Vitesse finale du dernier fichier réussi : sert d'estimation de départ au
    // fichier suivant (voir services::eta).
    let mut prior_rate: Option<f64> = None;
    // Sorties déjà attribuées dans ce lot (minuscules) : sert à numéroter aussi les
    // doublons entre jobs du même lot, pas seulement ceux déjà présents sur le disque.
    let mut claimed: std::collections::HashSet<String> = std::collections::HashSet::new();
    while let Some(mut job) = crate::state::pop_next_job() {
        // Relit la config à chaque fichier (réglages Discord modifiables à chaud).
        cfg = resolve_config(load_config());
        if CANCEL.load(Ordering::Relaxed) {
            results.push(FileResult {
                job_id: job.job_id.clone(),
                path: job.input_path.clone(),
                name: filename_of(&job.input_path),
                status: "cancelled".to_string(),
                original_mb: 0.0, encoded_mb: 0.0, duration_secs: 0.0, encode_secs: 0.0, error_msg: None,
                verify: None,
                size_guard: None,
                source_action: None,
                library_sort: None,
                quality_metric: None,
                quality_score: None,
            });
            idx += 1;
            continue;
        }

        // Politique « sortie déjà existante ». En mode « numéroter », on cherche le
        // premier « nom (N).ext » libre (disque + sorties déjà attribuées au lot).
        // Si aucun n'est libre, on retombe sur « ignorer » : jamais d'écrasement par surprise.
        let mut policy = on_exists;
        if policy == OnExists::Number {
            let wanted = job.output_path.clone();
            let taken = |p: &str| {
                std::path::Path::new(p).exists() || claimed.contains(&p.to_lowercase())
            };
            let chosen = if taken(&wanted) {
                numbered_output_path(&wanted, &taken)
            } else {
                Some(wanted.clone())
            };
            match chosen {
                Some(path) => {
                    claimed.insert(path.to_lowercase());
                    if path != wanted {
                        let _ = app.emit("output-renamed", serde_json::json!({
                            "job_id":    job.job_id,
                            "from":      wanted,
                            "from_name": filename_of(&wanted),
                            "path":      path,
                            "name":      filename_of(&path),
                        }));
                        job.output_path = path;
                    }
                }
                None => policy = OnExists::Skip,
            }
        }
        let job = &job;

        // BUG-07 : collision de nom de sortie détectée — on n'invoque pas
        // FFmpeg pour ce job (qui écraserait silencieusement un autre fichier
        // via `-y`), on le marque en erreur et on prévient l'UI.
        // (Selon la politique, une sortie existante peut être écrasée ou numérotée :
        // voir `effective_collision`.)
        let output_is_source = same_path(&job.input_path, &job.output_path);
        let collision = effective_collision(policy, collisions.get(&job.job_id), output_is_source);
        let is_duplicate_in_batch = collision.as_ref().map_or(false, |c| c.duplicate);
        let output_already_exists = collision.as_ref().map_or(false, |c| c.already_exists);
        if collision.is_some() {
            let reason = if is_duplicate_in_batch {
                "Plusieurs fichiers de la file produisent le même nom de sortie."
            } else if output_is_source {
                "La sortie est le fichier source : il ne peut pas être écrasé."
            } else {
                "Le fichier de sortie existe déjà et ne sera pas écrasé."
            };
            let _ = app.emit("output-collision", serde_json::json!({
                "job_id":      job.job_id,
                "path":        job.output_path,
                "name":        filename_of(&job.output_path),
                "duplicate":   is_duplicate_in_batch,
                "already_exists": output_already_exists,
                "message":     reason,
            }));
            eprintln!("[WARN][output-collision] {} — « {} »", reason, job.output_path);
            // Sortie déjà présente = fichier ignoré (rien n'a échoué, rien n'est écrasé).
            // Un doublon dans le lot reste une erreur : c'est un problème de configuration.
            let only_exists = output_already_exists && !is_duplicate_in_batch;
            results.push(FileResult {
                job_id: job.job_id.clone(),
                path: job.input_path.clone(),
                name: filename_of(&job.input_path),
                status: (if only_exists { "skipped" } else { "error" }).to_string(),
                original_mb: 0.0, encoded_mb: 0.0, duration_secs: 0.0, encode_secs: 0.0,
                error_msg: if only_exists { None } else { Some(reason.to_string()) },
                verify: None,
                size_guard: None,
                source_action: None,
                library_sort: None,
                quality_metric: None,
                quality_score: None,
            });
            idx += 1;
            continue;
        }

        // Dossier de sortie : créé s'il manque ; invalide, introuvable ou protégé → erreur en français
        // pour ce fichier, sans lancer FFmpeg (qui échouait sur « No such file or directory »).
        let out_for_dir = job.output_path.clone();
        let dir_ready = tokio::task::spawn_blocking(move || crate::services::output_dir::prepare_output_dir(&out_for_dir))
            .await
            .unwrap_or_else(|e| Err(e.to_string()));
        if let Err(msg) = dir_ready {
            eprintln!("[WARN][output-dir] {msg}");
            results.push(FileResult {
                job_id: job.job_id.clone(),
                path: job.input_path.clone(),
                name: filename_of(&job.input_path),
                status: "error".to_string(),
                original_mb: 0.0, encoded_mb: 0.0, duration_secs: 0.0, encode_secs: 0.0,
                error_msg: Some(msg.clone()),
                verify: None,
                size_guard: None,
                source_action: None,
                library_sort: None,
                quality_metric: None,
                quality_score: None,
            });
            let _ = app.emit("encode-file-done", serde_json::json!({
                "job_id":      job.job_id,
                "index":       idx,
                "path":        job.input_path,
                "output_path": job.output_path,
                "name":        filename_of(&job.input_path),
                "status":      "error",
                "original_mb": 0.0,
                "encoded_mb":  0.0,
                "encode_secs": 0.0,
                "error_msg":   msg,
            }));
            idx += 1;
            continue;
        }

        // Rangement en bibliothèque prévu : FFmpeg écrit DIRECTEMENT dans le dossier final (pas de copie
        // complète en fin d'encodage si la bibliothèque est sur un autre volume). Toute la suite (contrôles,
        // action sur la source) lit donc ce chemin ; `nominal_output` reste le chemin prévu dans le dossier
        // de sortie, où le fichier revient s'il ne doit finalement pas être rangé.
        let nominal_output = job.output_path.clone();
        let staging = {
            let (lj, out, src) = (job.library_sort.clone(), job.output_path.clone(), job.input_path.clone());
            tokio::task::spawn_blocking(move || {
                crate::services::library_sort::stage(&lj, std::path::Path::new(&out), std::path::Path::new(&src))
            })
            .await
            .ok()
            .flatten()
        };
        let staged_job = staging.as_ref().map(|st| EncodeJob {
            output_path: st.target.to_string_lossy().into_owned(),
            ..job.clone()
        });
        let job = staged_job.as_ref().unwrap_or(job);

        // Reset du flag skip pour ce fichier — skip_ffmpeg_process() le remettra
        // à true si l'utilisateur demande à passer ce fichier spécifiquement.
        SKIP.store(false, Ordering::Relaxed);

        let file_start = Instant::now();
        let original_mb = std::fs::metadata(&job.input_path)
            .map(|m| m.len() as f64 / 1_048_576.0).unwrap_or(0.0);

        // FFmpeg écrit dans un fichier temporaire (`film.mkv.part`), renommé en sortie finale au succès
        // seulement : une annulation, un échec ou un crash ne détruisent jamais une sortie existante
        // (politique « Écraser ») ni un fichier complet. Un reste d'un lot précédent est écrasé.
        let part_out = crate::utils::part_path(&job.output_path);
        let _ = std::fs::remove_file(&part_out);
        // L'annulation supprime `current_out` : c'est le temporaire, jamais la sortie finale.
        { lock_meta().current_out = Some(part_out.clone()); }
        // Marqueur anti-crash : si l'app plante pendant cet encodage, le fichier
        // temporaire sera supprimé au prochain démarrage (voir recover_from_crash).
        crate::utils::write_encode_marker(&part_out);

        // Chapitres édités : fichier FFMETADATA relu par FFmpeg, retiré à la fin de l'itération.
        let _chapters_file = match ChaptersFile::create(job) {
            Ok(f) => f,
            Err(e) => {
                results.push(FileResult {
                    job_id: job.job_id.clone(),
                    path: job.input_path.clone(),
                    name: filename_of(&job.input_path),
                    status: "error".to_string(),
                    original_mb, encoded_mb: 0.0,
                    duration_secs: 0.0, encode_secs: 0.0,
                    error_msg: Some(e),
                    verify: None,
                    size_guard: None,
                    source_action: None,
                library_sort: None,
                    quality_metric: None,
                    quality_score: None,
                });
                crate::utils::clear_encode_marker();
                if let Some(st) = &staging { st.prune_empty_dirs(); }
                idx += 1;
                continue;
            }
        };

        // Style des sous-titres (réglage global) : ASS stylés écrits avant FFmpeg, supprimés à la fin de
        // l'itération. Le job modifié sert ensuite à tout (arguments, vérification), pour rester cohérent.
        let (_styled_files, styled_job, style_warnings) = crate::services::subtitles::ass_style::prepare(job).await;
        for message in style_warnings {
            let _ = app.emit("encode-warning", serde_json::json!({
                "job_id":  job.job_id,
                "file":    job.input_path,
                "message": message,
            }));
        }
        let job = styled_job.as_ref().unwrap_or(job);

        // Coupes (Studio › Couper) : sous-titres texte recalés avant FFmpeg (après le style, recalé à son tour),
        // fichiers supprimés à la fin de l'itération.
        let (_cut_files, cut_job, cut_warnings) = cuts::prepare(job).await;
        for message in cut_warnings {
            let _ = app.emit("encode-warning", serde_json::json!({
                "job_id":  job.job_id,
                "file":    job.input_path,
                "message": message,
            }));
        }
        let job = cut_job.as_ref().unwrap_or(job);

        // Build FFmpeg args (logique partagée avec l'aperçu de commande), sortie vers le temporaire.
        let ff_job = EncodeJob { output_path: part_out.clone(), ..job.clone() };
        let (cmd_args, audio_fallback_warning) = build_ffmpeg_args(&ff_job);
        if let Some(message) = audio_fallback_warning {
            let _ = app.emit("encode-warning", serde_json::json!({
                "job_id":  job.job_id,
                "file":    job.input_path,
                "message": message,
            }));
        }

        // Spawn ffmpeg
        // BUG-04 : CREATE_NO_WINDOW uniquement sur Windows.
        let mut ffmpeg_cmd = Command::new(&ffmpeg);
        ffmpeg_cmd
            .args(&cmd_args)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(target_os = "windows")]
        ffmpeg_cmd.creation_flags(0x08000000);

        let mut child = match ffmpeg_cmd.spawn() {
            Ok(c) => c,
            Err(e) => {
                results.push(FileResult {
                    job_id: job.job_id.clone(),
                    path: job.input_path.clone(),
                    name: filename_of(&job.input_path),
                    status: "error".to_string(),
                    original_mb, encoded_mb: 0.0,
                    duration_secs: 0.0, encode_secs: 0.0,
                    error_msg: Some(e.to_string()),
                    verify: None,
                    size_guard: None,
                    source_action: None,
                library_sort: None,
                    quality_metric: None,
                    quality_score: None,
                });
                crate::utils::clear_encode_marker();
                if let Some(st) = &staging { st.prune_empty_dirs(); }
                continue;
            }
        };

        // BUG-03 : stocker le PID **immédiatement** après le spawn, avant toute
        // autre opération. Si l'on attend (comme avant) d'avoir configuré stdout/
        // stderr, il existe une fenêtre race où skip_ffmpeg_process() lit NO_PID,
        // ne tue rien, mais renvoie false sans jamais setter SKIP — le fichier
        // continue alors de s'encoder silencieusement.
        //
        // En stockant ici avec Release, tout thread qui lit CHILD_PID avec
        // Acquire après ce point verra le vrai PID.
        if let Some(pid) = child.id() {
            CHILD_PID.store(pid, Ordering::Release);
        }
        // Si l'app se ferme brutalement (crash, fin de tâche), Windows tue FFmpeg avec elle : sans cela
        // il continuait seul, GPU occupé, et la récupération au redémarrage visait son fichier.
        #[cfg(target_os = "windows")]
        if let Some(h) = child.raw_handle() {
            if !job_object::attach(h) {
                eprintln!("[WARN][job-object] FFmpeg non rattaché : il survivrait à un crash de l'app");
            }
        }
        // Check de rattrapage : SKIP a peut-être été positionné dans la très
        // courte fenêtre entre le reset de CHILD_PID en tête d'itération et le
        // store ci-dessus. Dans ce cas, skip_ffmpeg_process() a lu NO_PID et n'a
        // pas pu tuer le process. On le fait maintenant via child.kill() (handle
        // encore disponible) et on passe au fichier suivant.
        if SKIP.load(Ordering::Acquire) {
            let _ = child.kill().await;
            let _ = child.wait().await; // handle relâché avant de supprimer le temporaire
            CHILD_PID.store(u32::MAX, Ordering::Release);
            let _ = std::fs::remove_file(&part_out);
            crate::utils::clear_encode_marker();
            if let Some(st) = &staging { st.prune_empty_dirs(); }
            results.push(FileResult {
                job_id: job.job_id.clone(),
                path: job.input_path.clone(),
                name: filename_of(&job.input_path),
                status: "skipped".to_string(),
                original_mb, encoded_mb: 0.0,
                duration_secs: 0.0, encode_secs: 0.0,
                error_msg: None,
                verify: None,
                size_guard: None,
                source_action: None,
                library_sort: None,
                quality_metric: None,
                quality_score: None,
            });
            continue;
        }

        // Lecture progression
        let stdout = match child.stdout.take() {
            Some(s) => s,
            None => {
                // Ne devrait jamais arriver (Stdio::piped() est positionné),
                // mais on évite de paniquer : on tue le process et on remonte l'erreur.
                let _ = child.kill().await;
                CHILD_PID.store(u32::MAX, Ordering::Release);
                results.push(FileResult {
                    job_id: job.job_id.clone(),
                    path: job.input_path.clone(),
                    name: filename_of(&job.input_path),
                    status: "error".to_string(),
                    original_mb, encoded_mb: 0.0,
                    duration_secs: 0.0, encode_secs: 0.0,
                    error_msg: Some("Impossible de lire la sortie de ffmpeg (stdout indisponible)".to_string()),
                    verify: None,
                    size_guard: None,
                    source_action: None,
                library_sort: None,
                    quality_metric: None,
                    quality_score: None,
                });
                continue;
            }
        };
        let mut reader = BufReader::new(stdout);
        let mut line = String::new();

        // Drainer stderr en arrière-plan dans un buffer circulaire borné.
        //
        // Stratégie : on ne garde que les STDERR_MAX_LINES dernières lignes de ffmpeg,
        // tronquées à STDERR_MAX_LINE_BYTES chacune. Cela borne la mémoire à ~1 MB
        // dans le pire cas (500 lignes × 2 048 octets) quelle que soit la durée de
        // l'encodage, tout en conservant les lignes les plus récentes — les seules
        // utiles pour diagnostiquer une erreur ffmpeg.
        const STDERR_MAX_LINES: usize = 500;
        const STDERR_MAX_LINE_BYTES: usize = 2048;

        let stderr_buf = std::sync::Arc::new(
            std::sync::Mutex::new(std::collections::VecDeque::<String>::with_capacity(STDERR_MAX_LINES + 1))
        );
        let stderr_buf_clone = stderr_buf.clone();
        let stderr_task = {
            let stderr = child.stderr.take().unwrap();
            tokio::spawn(async move {
                let mut stderr_reader = BufReader::new(stderr);
                let mut err_line = String::new();
                while let Ok(n) = stderr_reader.read_line(&mut err_line).await {
                    if n == 0 { break; }
                    // Tronquer les lignes anormalement longues (bannières, dumps hex…)
                    let stored = if err_line.len() > STDERR_MAX_LINE_BYTES {
                        format!("{}…[tronqué]\n", &err_line[..STDERR_MAX_LINE_BYTES])
                    } else {
                        err_line.clone()
                    };
                    if let Ok(mut ring) = stderr_buf_clone.lock() {
                        if ring.len() >= STDERR_MAX_LINES {
                            ring.pop_front(); // éjecte la plus ancienne
                        }
                        ring.push_back(stored);
                    }
                    err_line.clear();
                }
            })
        };

        let re_frame = &*FFMPEG_FRAME;
        let re_out_time = &*FFMPEG_OUT_TIME;

        let mut current_frame: Option<f64> = None;
        let mut out_time_us: Option<f64> = None;
        // Estimateur de vitesse (fenêtre glissante sur out_time, démarrage exclu).
        // On n'utilise volontairement PAS `speed=` de ffmpeg : cumulatif depuis
        // le lancement du process, il est sous-estimé au début (surtout NVENC).
        let mut rate_est = RateEstimator::new(prior_rate);
        let mut last_emit = Instant::now();
        let mut last_discord_progress = Instant::now();
        let mut last_cfg_reload = Instant::now();
        let file_duration = job.duration_secs;
        let file_fps = job.fps.max(1.0);
        let total_frames = (file_duration * file_fps).max(1.0);
        let file_name = filename_of(&job.input_path);

        {
            // Le PID est déjà stocké plus haut (BUG-03). On met à jour les
            // métadonnées stables ici (une fois par fichier, jamais depuis la
            // boucle chaude).
            FILE_INDEX.store(idx, Ordering::Relaxed);
            lock_meta().current_file = file_name.clone();
        }

        loop {
            line.clear();
            match reader.read_line(&mut line).await {
                Ok(0) | Err(_) => break,
                Ok(_) => {}
            }

            // Chemin chaud : lecture atomique, aucun lock, aucune contention.
            if CANCEL.load(Ordering::Relaxed) { break; }

            let l = line.trim();

            if let Some(cap) = re_frame.captures(l) {
                if let Ok(f) = cap[1].parse::<f64>() {
                    current_frame = Some(f);
                }
            }
            if let Some(cap) = re_out_time.captures(l) {
                if let Ok(us) = cap[1].parse::<f64>() {
                    out_time_us = Some(us / 1_000_000.0);
                }
            }
            let is_progress_line = l.starts_with("progress=");
            let should_emit = is_progress_line || last_emit.elapsed() >= Duration::from_millis(800);

            if should_emit {
                last_emit = Instant::now();

                // Avancement : out_time_us, sinon frame/fps, sinon 0. Plus de
                // progression « inventée » à partir du temps écoulé : avant la
                // première donnée réelle, on affiche 0 % et pas d'ETA.
                let done = out_time_us.filter(|&t| t > 0.0)
                    .or_else(|| current_frame.filter(|&f| f > 0.0).map(|f| f / file_fps))
                    .unwrap_or(0.0)
                    .min(file_duration);

                // Un point par bloc `progress=` (1/s avec -stats_period 1).
                if is_progress_line {
                    rate_est.push(file_start.elapsed().as_secs_f64(), done);
                }

                let percent = if file_duration > 0.0 {
                    (done / file_duration * 100.0).clamp(0.0, 99.9)
                } else if total_frames > 0.0 {
                    (current_frame.unwrap_or(0.0) / total_frames * 100.0).clamp(0.0, 99.9)
                } else {
                    0.0
                };

                // Somme des durées des jobs encore en attente. Recalculée en
                // direct depuis la file partagée (plutôt qu'un tableau figé
                // au démarrage) car elle peut avoir été réordonnée — sa
                // longueur, elle, ne change pas, donc la somme reste exacte.
                let remaining_next: f64 = crate::state::pending_durations_sum();

                // `None` tant que la vitesse est inconnue : l'UI affiche « — »
                // (remaining = 0 et speed = 0) au lieu d'un nombre faux.
                let rate = rate_est.rate();
                let (remaining_file, remaining_total) =
                    compute_eta(rate, file_duration, done, remaining_next).unwrap_or((0.0, 0.0));
                let avg_speed = rate.unwrap_or(0.0);

                // Métriques de progression : stores atomiques indépendants,
                // pas de lock. La boucle chaude ci-dessus reste libre de lire
                // CANCEL sans contention même pendant ces écritures.
                store_f64(&PERCENT, percent);
                store_f64(&SPEED, avg_speed);
                store_f64(&REMAINING, remaining_total);

                let _ = app.emit("encode-progress", ProgressEvent {
                    file_index: idx,
                    file_total: total,
                    file_name: file_name.clone(),
                    percent,
                    speed: avg_speed,
                    remaining_file,
                    remaining_total,
                });

                // Recharge la config toutes les 5 s pour prendre en compte un
                // changement Discord (activation, intervalle, champs) en plein fichier.
                if last_cfg_reload.elapsed() >= Duration::from_secs(5) {
                    cfg = resolve_config(load_config());
                    last_cfg_reload = Instant::now();
                }
                let progress_interval = cfg.discord_progress_interval.max(10);

                if discord_on
                    && cfg.discord_enabled
                    && cfg.discord_notify_progress
                    && !cfg.discord_bot_token.is_empty()
                    && !cfg.discord_log_channel_id.is_empty()
                    && last_discord_progress.elapsed() >= Duration::from_secs(progress_interval)
                {
                    last_discord_progress = Instant::now();
                    let token = cfg.discord_bot_token.clone();
                    let channel = cfg.discord_log_channel_id.clone();
                    let fname = file_name.clone();
                    let elapsed_file = file_start.elapsed().as_secs_f64();
                    let pct = percent;
                    let spd = avg_speed;
                    let rem = remaining_total;
                    let fields_progress = crate::commands::discord::fields_for(&cfg, "progress");
                    let note_progress = cfg.discord_custom_notes.get("progress").cloned().unwrap_or_default();
                    tokio::spawn(async move {
                        discord_notify_progress(
                            &token, &channel, &fname,
                            idx, total, pct, spd, rem, elapsed_file,
                            &fields_progress,
                            &note_progress,
                        ).await;
                    });
                }
            }
        }

        let status = child.wait().await;
        // Attendre que la tâche stderr ait fini de lire avant d'utiliser le buffer.
        let _ = stderr_task.await;
        // Matérialise le buffer circulaire en une seule String pour les rapports d'erreur.
        // On ne joint que les dernières lignes (déjà bornées par STDERR_MAX_LINES).
        let ffmpeg_stderr: Option<String> = stderr_buf.lock().ok().and_then(|ring| {
            if ring.is_empty() { return None; }
            let joined: String = ring.iter().map(|s| s.as_str()).collect::<Vec<_>>().join("");
            if joined.trim().is_empty() { None } else { Some(joined) }
        });
        let elapsed = file_start.elapsed().as_secs_f64();
        let cancelled = CANCEL.load(Ordering::Relaxed);
        let skipped   = SKIP.load(Ordering::Relaxed);
        let ok = status.map(|s| s.success()).unwrap_or(false) && !cancelled && !skipped;
        // Succès : le temporaire devient la sortie finale (remplace une sortie existante seulement ici,
        // politique « Écraser »). Échec du renommage (sortie ouverte dans un lecteur…) : erreur, et le
        // fichier encodé est gardé sous son nom temporaire plutôt que supprimé.
        let mut finalize_error: Option<String> = None;
        let ok = ok && match std::fs::rename(&part_out, &job.output_path) {
            Ok(()) => true,
            Err(e) => {
                finalize_error = Some(format!(
                    "Encodage terminé, mais impossible de remplacer « {} » ({e}). Le fichier encodé est conservé sous « {} ».",
                    filename_of(&job.output_path),
                    // Écrit dans la bibliothèque : chemin complet, l'utilisateur le chercherait dans le dossier de sortie.
                    if staging.is_some() { part_out.clone() } else { filename_of(&part_out) },
                ));
                false
            }
        };
        // Mémorise la vitesse mesurée pour amorcer le fichier suivant.
        if ok {
            if let Some(r) = rate_est.measured_rate() { prior_rate = Some(r); }
        }
        // Fichier terminé avec succès : on retire le marqueur tout de suite, pour
        // qu'un crash juste après ne fasse jamais supprimer un fichier complet.
        if ok || finalize_error.is_some() { crate::utils::clear_encode_marker(); }
        // Même raison : la sortie est complète, elle ne doit plus être visée par le nettoyage
        // d'une annulation. Sans cela, annuler pendant les contrôles (VMAF/SSIM peut durer aussi
        // longtemps que l'encodage) supprimait la sortie terminée via `cancel_encoding_and_cleanup`.
        if ok || finalize_error.is_some() { crate::state::release_current_output(); }

        // BUG-02 : un fichier "skipped" (via !skip Discord ou le bouton UI)
        // laissait son fichier de sortie partiel sur le disque — seule
        // l'annulation (cancelled) le supprimait auparavant. On l'inclut
        // désormais dans le même nettoyage que les échecs d'encodage.
        // Le cas "cancelled" reste géré séparément par le nettoyage différé
        // de `cancel_encoding_and_cleanup` (délai de 500 ms pour laisser
        // l'OS relâcher le handle après le kill), donc on ne le duplique pas ici.
        // Seul le temporaire est supprimé : la sortie finale (existante ou non) n'est jamais touchée ici.
        if should_delete_partial(ok, cancelled, skipped) && finalize_error.is_none() {
            let deleted = delete_partial_output(&part_out);
            let out_name = filename_of(&part_out);
            if deleted {
                let _ = app.emit("partial-file-deleted", serde_json::json!({
                    "path": part_out,
                    "name": out_name,
                }));
            } else if skipped && std::path::Path::new(&part_out).exists() {
                let _ = app.emit("partial-file-delete-failed", serde_json::json!({
                    "path": part_out,
                    "name": out_name,
                }));
            }
        }

        let encoded_mb = if ok {
            std::fs::metadata(&job.output_path)
                .map(|m| m.len() as f64 / 1_048_576.0)
                .unwrap_or(0.0)
        } else { 0.0 };

        // Garde-fou « sortie ≥ source » (désactivé par défaut). Placé AVANT la vérification :
        // une sortie supprimée n'a plus rien à vérifier. Seule la SORTIE peut être supprimée,
        // jamais la source (et jamais si les deux chemins désignent le même fichier).
        let mut size_hit = if ok {
            crate::services::size_guard::evaluate(&job.size_guard_mode, &job.video_mode, original_mb, encoded_mb)
        } else { None };
        if let Some(hit) = size_hit.as_mut() {
            let mut warn_msg: Option<String> = None;
            if hit.discarded {
                let can_delete = !same_path(&job.input_path, &job.output_path);
                if can_delete && delete_partial_output(&job.output_path) {
                    let _ = app.emit("partial-file-deleted", serde_json::json!({
                        "path": job.output_path,
                        "name": filename_of(&job.output_path),
                    }));
                } else {
                    // Suppression impossible (fichier verrouillé…) : on garde la sortie et on prévient.
                    hit.discarded = false;
                    warn_msg = Some(format!(
                        "{} Suppression impossible : la sortie est conservée.",
                        crate::services::size_guard::message(&file_name, hit)
                    ));
                }
            } else {
                warn_msg = Some(crate::services::size_guard::message(&file_name, hit));
            }
            if let Some(message) = warn_msg {
                let _ = app.emit("encode-warning", serde_json::json!({
                    "job_id":  job.job_id,
                    "file":    job.input_path,
                    "message": message,
                }));
            }
        }
        let guard_discarded = size_hit.as_ref().map_or(false, |h| h.discarded);
        // Une sortie supprimée n'est ni un succès ni une erreur : le fichier est « ignoré »,
        // sans historique, sans notification d'échec, et ne compte pas dans les totaux.
        let ok = ok && !guard_discarded;
        let skipped = skipped || guard_discarded;
        let encoded_mb = if guard_discarded { 0.0 } else { encoded_mb };

        // Vérification post-encodage (désactivée par défaut) : seulement pour un fichier
        // réellement encodé. ffprobe est bloquant → hors du runtime async. Un résultat
        // `None` (vérification off, ou tâche avortée) n'affiche aucun badge : elle ne doit
        // jamais faire échouer l'encodage lui-même.
        let mut verify_report = if ok && job.verify_enabled {
            let job_for_verify = job.clone();
            let probe = ffprobe_path();
            tokio::task::spawn_blocking(move || {
                crate::services::verify::verify_output(&job_for_verify, std::path::Path::new(&probe))
            })
            .await
            .ok()
        } else { None };
        // Vérification désactivée : contrôle de troncature quand même (sortie bien plus courte que la
        // durée annoncée par la source, ex. téléchargement incomplet). Rapport « échec » réduit à la
        // durée : badge « Sortie tronquée » dans la liste, avertissement, et la sortie n'est pas rangée.
        if ok && !job.verify_enabled {
            let job_for_check = job.clone();
            let probe = ffprobe_path();
            let truncated = tokio::task::spawn_blocking(move || {
                crate::services::verify::check_truncation(&job_for_check, std::path::Path::new(&probe))
            })
            .await
            .ok()
            .flatten();
            if let Some(r) = &truncated {
                let detail = r.checks.first().map(|c| c.message.clone()).unwrap_or_default();
                let _ = app.emit("encode-warning", serde_json::json!({
                    "job_id":  job.job_id,
                    "file":    job.input_path,
                    "message": format!("{file_name} : sortie tronquée — {detail}. La source est peut-être incomplète."),
                }));
            }
            verify_report = truncated;
        }
        // Volume audio de la sortie (désactivé par défaut) : piste muette, écrêtage. Il faut
        // décoder l'audio, donc FFmpeg, bloquant → hors du runtime async. Ne fait JAMAIS échouer
        // l'encodage ; le résultat est un critère du rapport (avertissement au pire).
        let audio_check: Option<crate::models::VerifyCheck> = if ok && job.audio_check_enabled {
            let job_for_audio = job.clone();
            let ffmpeg_for_audio = ffmpeg.clone();
            tokio::task::spawn_blocking(move || {
                let count = crate::services::verify::expected_tracks(&job_for_audio).audio as usize;
                let langs: Vec<String> = crate::services::verify::output_plan(&job_for_audio)
                    .audio
                    .iter()
                    .map(|t| t.lang.clone())
                    .collect();
                crate::services::audio_levels::analyze_output(
                    &ffmpeg_for_audio,
                    &job_for_audio.output_path,
                    count,
                    &langs,
                )
            })
            .await
            .ok()
            .flatten()
        } else { None };

        // Score de qualité optionnel (VMAF / SSIM) : sortie comparée à la source, seulement
        // pour un ré-encodage vidéo réussi. Désactivé par défaut. Ne fait JAMAIS échouer
        // l'encodage : en cas de problème, pas de score et un avertissement.
        // Calculé AVANT l'action sur la source : la comparaison lit la source (elle ne doit pas
        // avoir été déplacée / mise à la corbeille) et le seuil (ci-dessous) doit pouvoir
        // bloquer cette action.
        let quality_metric = crate::services::quality::QualityMetric::parse(job.quality_metric.as_deref());
        let mut quality_score: Option<f32> = None;
        if ok
            && quality_metric.is_enabled()
            && job.video_mode == "encode"
            && !same_path(&job.input_path, &job.output_path)
        {
            let _ = app.emit("encode-quality-start", serde_json::json!({
                "job_id": job.job_id,
                "metric": quality_metric.as_str(),
            }));
            match crate::services::quality::compute_quality_score(
                &ffmpeg, quality_metric, &job.output_path, &job.input_path,
            ).await {
                Ok(score) => quality_score = Some(score),
                Err(msg) => {
                    eprintln!("[WARN][quality] {} : {msg}", job.output_path);
                    // Calcul interrompu par l'utilisateur (annuler / ignorer) : ce n'est pas une
                    // anomalie à signaler, la source est de toute façon protégée plus bas.
                    let user_interrupted = CANCEL.load(Ordering::Acquire) || SKIP.load(Ordering::Acquire);
                    if !user_interrupted {
                        let _ = app.emit("encode-warning", serde_json::json!({
                            "job_id":  job.job_id,
                            "file":    job.input_path,
                            "message": format!("{file_name} : score {} non calculé — {msg}", quality_metric.as_str().to_uppercase()),
                        }));
                    }
                }
            }
            let _ = app.emit("encode-quality-done", serde_json::json!({
                "job_id": job.job_id,
                "metric": quality_metric.as_str(),
                "score":  quality_score,
            }));
        }
        let quality_metric_out: Option<String> = quality_score
            .map(|_| quality_metric.as_str().to_string());

        // Seuil de qualité + volume audio : deviennent des critères du rapport de vérification,
        // dont le statut global décide ensuite de l'action sur la source (`Ok` exigé). Sans
        // rapport (vérification désactivée) il n'y a pas de badge où les afficher : un résultat
        // qui n'est pas OK est alors signalé par un avertissement.
        let quality_check = crate::services::quality::threshold_check(
            quality_metric,
            quality_score,
            job.quality_threshold,
            crate::services::quality::ThresholdMode::parse(&job.quality_threshold_mode),
            job.crf,
            original_mb,
            encoded_mb,
        );
        let extra_checks: Vec<crate::models::VerifyCheck> =
            audio_check.into_iter().chain(quality_check).collect();
        if !extra_checks.is_empty() {
            match verify_report.as_mut() {
                Some(r) => crate::services::verify::append_checks(r, extra_checks),
                None => {
                    for c in extra_checks.iter().filter(|c| c.status != crate::models::VerifyStatus::Ok) {
                        let _ = app.emit("encode-warning", serde_json::json!({
                            "job_id":  job.job_id,
                            "file":    job.input_path,
                            "message": format!("{file_name} : {}", c.message),
                        }));
                    }
                }
            }
        }

        // Réglages par critère (ignorer / plafonner à l'avertissement / exiger l'échec) : appliqués au
        // rapport complet (ffprobe + volume audio + qualité) AVANT l'action sur la source, qui se
        // base sur le statut global résultant.
        if let Some(r) = verify_report.as_mut() {
            crate::services::verify::apply_overrides(r, &job.verify_check_overrides);
        }
        // Rapport de troncature neutralisé par un réglage (« durée : ignorer ») : sans vérification
        // demandée, pas de badge « vérifié » à afficher.
        if !job.verify_enabled && verify_report.as_ref().is_some_and(|r| r.status == crate::models::VerifyStatus::Ok) {
            verify_report = None;
        }
        // Un rapport existe aussi sans vérification demandée (troncature) : il retient alors l'action
        // sur la source et le rangement en bibliothèque comme une vérification en échec.
        let verify_applies = job.verify_enabled || verify_report.is_some();

        if let Some(r) = &verify_report {
            if r.status != crate::models::VerifyStatus::Ok {
                let details: Vec<String> = r.checks.iter()
                    .filter(|c| c.status != crate::models::VerifyStatus::Ok)
                    .map(|c| c.message.clone())
                    .collect();
                eprintln!("[WARN][verify] {} : {:?} — {}", job.output_path, r.status, details.join(" ; "));
            }
        }

        // Action sur la SOURCE (déplacer / corbeille ; défaut « keep » = rien). Après la vérification
        // et seulement si elle est OK (voir `services::source_action::plan`). Une erreur n'affecte
        // jamais l'encodage : la sortie est bonne, la source reste en place et on le dit.
        let source_action_result = if ok {
            use crate::services::source_action as sa;
            let output_has_data = std::fs::metadata(&job.output_path)
                .map(|m| m.is_file() && m.len() > 0)
                .unwrap_or(false);
            let plan = sa::plan(
                &job.source_action,
                verify_applies,
                verify_report.as_ref().map(|r| r.status),
                same_path(&job.input_path, &job.output_path),
                output_has_data,
            );
            // Annulation / skip pendant les contrôles : lus ICI, après VMAF/SSIM et volume audio
            // (et non une fois pour toutes juste après FFmpeg). Un contrôle interrompu n'a produit
            // aucun critère, le rapport resterait `Ok` : sans ce garde, la source partait quand
            // même à la corbeille / dans `_originals` alors que l'utilisateur venait d'annuler.
            let interrupted = CANCEL.load(Ordering::Acquire) || SKIP.load(Ordering::Acquire);
            let plan = sa::hold_if_interrupted(plan, interrupted);
            match plan {
                sa::Plan::Nothing => None,
                sa::Plan::Kept(action, reason) => Some(sa::kept(action, &file_name, &reason)),
                sa::Plan::Run(action) => {
                    let (src, dir, name) = (
                        job.input_path.clone(),
                        job.source_move_dir.clone(),
                        file_name.clone(),
                    );
                    // Déplacement inter-volumes = copie complète : bloquant, hors runtime async.
                    let res = tokio::task::spawn_blocking(move || {
                        sa::run(action, std::path::Path::new(&src), &dir, &name, &sa::system_trash)
                    })
                    .await
                    .unwrap_or_else(|_| {
                        sa::failed(action, &file_name, "tâche interrompue")
                    });
                    Some(res)
                }
            }
        } else { None };
        if let Some(r) = &source_action_result {
            eprintln!("[source-action] {} : {} ({})", job.input_path, r.outcome, r.message);
        }

        // Tri du fichier ENCODÉ dans la bibliothèque (voir `services::library_sort`). Après la
        // vérification ET l'action sur la source (qui lit encore `job.output_path`). Désactivé par
        // défaut. Un échec n'affecte jamais l'encodage : la sortie reste où elle a été écrite.
        // Sortie écrite directement dans la bibliothèque : si le tri est confirmé vers ce même dossier,
        // le fichier est déjà à sa place ; sinon il revient dans le dossier de sortie (plus bas).
        let mut final_output_path = if ok { job.output_path.clone() } else { nominal_output.clone() };
        let library_sort_result = if ok {
            use crate::services::library_sort as ls;
            let output_has_data = std::fs::metadata(&job.output_path)
                .map(|m| m.is_file() && m.len() > 0)
                .unwrap_or(false);
            let plan = ls::plan(
                &job.library_sort,
                verify_applies,
                verify_report.as_ref().map(|r| r.status),
                output_has_data,
            );
            let interrupted = CANCEL.load(Ordering::Acquire) || SKIP.load(Ordering::Acquire);
            match ls::hold_if_interrupted(plan, interrupted) {
                ls::Plan::Nothing => None,
                ls::Plan::Kept(reason) => Some(ls::kept_result(&file_name, &reason)),
                // Validation « avant de déplacer » : on laisse la sortie en place, le front demandera.
                ls::Plan::Run(dest) if ls::defers(&job.library_sort) => Some(ls::pending_result(&file_name, &dest)),
                ls::Plan::Run(dest) if staging.as_ref().is_some_and(|st| st.dir == dest) => {
                    staging.as_ref().map(|st| ls::staged_result(&file_name, st))
                }
                ls::Plan::Run(dest) => {
                    let (out, name) = (job.output_path.clone(), file_name.clone());
                    let if_exists = job.library_sort.config.if_exists.clone();
                    // Déplacement inter-volumes = copie complète : bloquant, hors runtime async.
                    let res = tokio::task::spawn_blocking(move || {
                        ls::run(std::path::Path::new(&out), &dest, &if_exists, &name)
                    })
                    .await
                    .unwrap_or_else(|_| ls::LibrarySortResult {
                        outcome: "failed".into(),
                        dir: None,
                        target: None,
                        message: format!("{file_name} : rangement interrompu, fichier laissé en place."),
                    });
                    if res.outcome == "moved" {
                        if let Some(t) = &res.target {
                            final_output_path = t.clone();
                        }
                    }
                    Some(res)
                }
            }
        } else { None };
        // Écrit dans la bibliothèque mais finalement non rangé (vérification, annulation, échec…) :
        // retour dans le dossier de sortie prévu, et les dossiers créés pour rien sont retirés.
        if let Some(st) = &staging {
            let placed = library_sort_result.as_ref().is_some_and(|r| r.outcome == "moved");
            if !placed {
                if ok && st.target.is_file() {
                    let (from, to) = (st.target.clone(), nominal_output.clone());
                    let back = tokio::task::spawn_blocking(move || {
                        crate::services::library_sort::unstage(&from, std::path::Path::new(&to))
                    })
                    .await
                    .unwrap_or_else(|_| Err("tâche interrompue".to_string()));
                    match back {
                        Ok(p) => final_output_path = p.to_string_lossy().into_owned(),
                        Err(e) => {
                            let _ = app.emit("encode-warning", serde_json::json!({
                                "job_id":  job.job_id,
                                "file":    job.input_path,
                                "message": format!(
                                    "{file_name} : non rangé, mais impossible de le ramener dans le dossier de sortie ({e}). Il reste dans {}.",
                                    st.dir.display()
                                ),
                            }));
                        }
                    }
                }
                st.prune_empty_dirs();
            }
        }
        if let Some(r) = &library_sort_result {
            eprintln!("[library-sort] {} : {} ({})", final_output_path, r.outcome, r.message);
        }

        // Historique par fichier + réglages : base de l'estimation de taille à
        // réglages identiques. Une erreur SQLite ne doit jamais faire échouer l'encodage.
        if ok {
            if let Err(e) = crate::db::record_encoded_file_with_quality(
                &file_name, original_mb, encoded_mb, file_duration, elapsed,
                job.crf, &job.preset, &job.video_mode, &job.video_codec,
                quality_metric_out.as_deref(), quality_score,
            ).await {
                eprintln!("[db] Enregistrement du fichier encodé impossible : {e}");
            }
        }

        // Config fraîche juste avant la notif de fin de fichier.
        cfg = resolve_config(load_config());
        if discord_on && cfg.discord_enabled && !cfg.discord_bot_token.is_empty() && !cfg.discord_log_channel_id.is_empty() {
            let token = cfg.discord_bot_token.clone();
            let channel = cfg.discord_log_channel_id.clone();
            let file_name_clone = file_name.clone();
            
            if ok && cfg.discord_notify_file_done {
                let crf_val = job.crf;
                let preset_val = job.preset.clone();
                // Vidéo copiée : le codec du job est ignoré, on le signale comme pour la notif de démarrage.
                let codec_val = if job.video_mode == "copy" { "copy".to_string() } else { job.video_codec.clone() };
                let fields_file_done = crate::commands::discord::fields_for(&cfg, "file_done");
                let note_file_done = cfg.discord_custom_notes.get("file_done").cloned().unwrap_or_default();
                tokio::spawn(async move {
                    discord_notify_file_done(
                        &token,
                        &channel,
                        &file_name_clone,
                        original_mb,
                        encoded_mb,
                        elapsed,
                        crf_val,
                        &preset_val,
                        &codec_val,
                        &fields_file_done,
                        &note_file_done,
                    ).await;
                });
            } else if !ok && !cancelled && !skipped && cfg.discord_notify_error {
                let fields_error = crate::commands::discord::fields_for(&cfg, "error");
                let note_error = cfg.discord_custom_notes.get("error").cloned().unwrap_or_default();
                let mention_error = crate::services::discord_embed::mention_for(&cfg, "error");
                // Extraire les dernières lignes utiles du stderr FFmpeg (max 800 chars
                // pour rester dans les limites d'un embed Discord).
                let err_msg = ffmpeg_stderr
                    .as_deref()
                    .unwrap_or("Échec de l'encodage")
                    .chars()
                    .rev()
                    .take(800)
                    .collect::<String>()
                    .chars()
                    .rev()
                    .collect::<String>();
                tokio::spawn(async move {
                    discord_notify_error(
                        &token,
                        &channel,
                        &file_name_clone,
                        &err_msg,
                        &fields_error,
                        &note_error,
                        &mention_error,
                    ).await;
                });
            }
        }

        let notify_file = notify.native_file(crate::commands::settings::native_notify_prefs().0);
        if ok {
            // Totaux cumulés de la session, lus par `!status` / `!queue` du bot Discord.
            crate::state::add_done_sizes(original_mb, encoded_mb);
            let gain = if original_mb > 0.0 {
                100.0 * (original_mb - encoded_mb) / original_mb
            } else { 0.0 };
            if notify_file {
                let _ = app.notification()
                    .builder()
                    .title("✅ Encodage terminé")
                    .body(&format!(
                        "{} — {:.0}% de gain ({:.1} MB → {:.1} MB)",
                        file_name, gain, original_mb, encoded_mb,
                    ))
                    .show();
            }
        } else if guard_discarded {
            if notify_file {
                let _ = app.notification()
                    .builder()
                    .title("↩ Sortie supprimée")
                    .body(&format!("{} — pas plus légère que la source, source conservée", file_name))
                    .show();
            }
        } else if cancelled {
            if notify_file {
                let _ = app.notification()
                    .builder()
                    .title("⏹ Fichier annulé")
                    .body(&format!("{} — fichier partiel supprimé", file_name))
                    .show();
            }
        } else if skipped {
            if notify_file {
                let _ = app.notification()
                    .builder()
                    .title("⏭ Fichier ignoré")
                    .body(&format!("{} — passé au suivant", file_name))
                    .show();
            }
        } else {
            if notify_file {
                let _ = app.notification()
                    .builder()
                    .title("❌ Échec d'encodage")
                    .body(&format!("{} — fichier partiel supprimé", file_name))
                    .show();
            }
        }

        results.push(FileResult {
            job_id: job.job_id.clone(), 
            path: job.input_path.clone(),
            name: file_name.clone(),
            status: if cancelled     { "cancelled".to_string() }
                    else if skipped { "skipped".to_string() }
                    else if ok      { "ok".to_string() }
                    else            { "error".to_string() },
            original_mb, encoded_mb, duration_secs: file_duration, encode_secs: elapsed,
            error_msg: if ok || cancelled || skipped { None } else { finalize_error.clone().or_else(|| ffmpeg_stderr.clone()) },
            verify: verify_report.clone(),
            size_guard: size_hit.clone(),
            source_action: source_action_result.clone(),
            library_sort: library_sort_result.clone(),
            quality_metric: quality_metric_out.clone(),
            quality_score,
        });

        let _ = app.emit("encode-file-done", serde_json::json!({
            "job_id":      job.job_id,                   
            "index":       idx,
            "path":        job.input_path,                
            // Sortie réelle (déjà renumérotée si la sortie existait) : « Ouvrir la destination » de l'inspecteur.
            "output_path": final_output_path,
            "name":        filename_of(&job.input_path),
            "status":      if ok      { "ok" }
                           else if skipped { "skipped" }
                           else       { "error" },
            "original_mb": original_mb,
            "encoded_mb":  encoded_mb,
            "encode_secs": elapsed,
            "verify":      verify_report,
            "size_guard":  size_hit,
            "source_action": source_action_result,
            "library_sort":  library_sort_result,
            "quality_metric": quality_metric_out,
            "quality_score":  quality_score,
            "error_msg":   if ok || cancelled || skipped { serde_json::Value::Null }
                           else { serde_json::Value::String(
                               finalize_error.clone().or_else(|| ffmpeg_stderr.clone()).unwrap_or_default()
                           )},
        }));

        { lock_meta().current_out = None; }
        // Échec / annulation / skip : le nettoyage du partiel est déjà fait
        crate::utils::clear_encode_marker();
        idx += 1;
    }

    // Résumé global
    let success_count = results.iter().filter(|r| r.status == "ok").count();
    // Seuls les fichiers réussis comptent : une erreur, une annulation ou un saut n'a pas de sortie, et une sortie
    // supprimée par le garde-fou taille ne doit pas gonfler le gain.
    let counted = |r: &&FileResult| r.status == "ok" && !r.size_guard.as_ref().map_or(false, |h| h.discarded);
    // `fold` depuis 0.0 et non `sum()` : la somme vide d'un f64 vaut -0.0 (affiché « -0,0 Mo »).
    let total_original: f64 = results.iter().filter(counted).fold(0.0, |a, r| a + r.original_mb);
    let total_encoded: f64 = results.iter().filter(counted).fold(0.0, |a, r| a + r.encoded_mb);
    let elapsed_secs = start_all.elapsed().as_secs();

    // Fin de lot. Un lot d'un seul fichier a déjà sa notification « fichier » : pas de doublon.
    let (pref_file, pref_batch) = crate::commands::settings::native_notify_prefs();
    let (notify_file, notify_batch) = (notify.native_file(pref_file), notify.native_batch(pref_batch));
    if notify_batch && !(total == 1 && notify_file) {
        let _ = app.notification()
            .builder()
            .title("📦 RenCodeX — Lot terminé")
            .body(&crate::utils::batch_summary_body(
                success_count, total, total_original, total_encoded, elapsed_secs,
            ))
            .show();
    }

    let scores: Vec<f32> = results.iter().filter_map(|r| r.quality_score).collect();
    let session_quality_score = crate::services::quality::mean_score(&scores);
    let session_quality_metric = results.iter().find_map(|r| {
        r.quality_score.and(r.quality_metric.clone())
    });
    let summary = EncodeSummary {
        files: results,
        total_original_mb: total_original,
        total_encoded_mb: total_encoded,
        total_secs: start_all.elapsed().as_secs_f64(),
        quality_metric: session_quality_metric,
        quality_score: session_quality_score,
    };

    // Teardown de session — même ordre que l'init : ENCODING=false en dernier.
    {
        store_f64(&PERCENT, 0.0);
        store_f64(&SPEED, 0.0);
        store_f64(&REMAINING, 0.0);
        {
            let mut meta = lock_meta();
            meta.current_file = String::new();
            meta.queue_names = Vec::new();
            meta.start_time = None;
        }
        ENCODING.store(false, Ordering::Release);
    }
    // Fin de session : la mise en veille redevient possible.
    drop(sleep_guard);

    // BUG-06 : "encode-done" est écouté côté front (BotTab.svelte, pour
    // réinitialiser l'affichage de progression du panneau Discord) mais
    // n'était jamais émis par le backend. On l'émet ici, une fois la file
    // terminée (que ce soit un succès complet, partiel, ou une annulation).
    let _ = app.emit("encode-done", serde_json::json!({
        "success_count": success_count,
        "total": total,
    }));

    // Action de fin de file (veille, arrêt…) : jamais après une annulation par l'utilisateur.
    let cancelled_by_user = summary.files.iter().any(|f| f.status == "cancelled");
    crate::services::end_action::on_batch_end(&app, cancelled_by_user);

    // Config fraîche : permet d'activer le résumé final après le démarrage.
    cfg = resolve_config(load_config());

    if discord_on
        && cfg.discord_enabled
        && cfg.discord_notify_summary
        && !cfg.discord_bot_token.is_empty()
        && !cfg.discord_log_channel_id.is_empty()
    {
        let fields_summary = crate::commands::discord::fields_for(&cfg, "summary");
        let note_summary = cfg.discord_custom_notes.get("summary").map(|s| s.as_str()).unwrap_or("");
        let mention_summary = crate::services::discord_embed::mention_for(&cfg, "summary");
        discord_notify(&cfg.discord_bot_token, &cfg.discord_log_channel_id, &summary, &fields_summary, note_summary, &mention_summary).await;
    }

    Ok(summary)
}