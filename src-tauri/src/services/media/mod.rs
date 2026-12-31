//! Analyse et encodage des fichiers média.
//!
//! Découpé en sous-modules ; tous les items publics sont ré-exportés ici, donc les chemins
//! `services::media::…` utilisés par le reste du crate et par les tests restent inchangés.
//!
//! - [`analyze`]       : ffprobe → `FileAnalysis` (pistes, HDR / Dolby Vision, chapitres)
//! - [`ffmpeg_args`]   : construction de la ligne de commande FFmpeg
//! - [`metadata_args`] : titres, tags globaux, chapitres, pièces jointes, mention « encodeur »
//! - [`nvenc_caps`]    : options NVENC retirées si la carte les refuse
//! - `keep_video`      : vidéo d'origine reprise si l'encodage n'allège pas le fichier
//! - [`collisions`]    : collisions de fichiers de sortie et numérotation
//! - [`output_guard`]  : mise en place de la sortie, sans jamais remplacer une source de la file
//!
//! `start_encoding` (orchestration de la file, progression, notifications) reste ici.

pub mod playback_probe;
pub mod proxy;
pub mod mkv_subs;
pub mod waveform;
pub mod preview_stream;
mod analyze;
mod collisions;
mod output_guard;
#[cfg(target_os = "windows")]
mod job_object;
mod batch_notify;
pub use batch_notify::BatchNotify;
mod ffmpeg_args;
pub mod cuts;
mod metadata_args;
pub mod nvenc_caps;
mod keep_video;
mod post_encode;
mod file_notices;
mod progress;
mod session;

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

use output_guard::{place_output, Existing, ProtectedFiles};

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

use tokio::process::Command;
use tauri::{AppHandle, Emitter};
use tauri_plugin_notification::NotificationExt;
use crate::services::eta::RateEstimator;

use crate::models::{EncodeJob, FileResult, FileStatus, EncodeSummary};
use std::sync::atomic::Ordering;
use crate::state::{WorkClock, CANCEL, SKIP, CHILD_PID, FILE_INDEX, lock_meta};
use crate::utils::{filename_of, delete_partial_output, ffmpeg_path, resolve_config};
use crate::services::notify::{
    discord_notify,
};
use crate::commands::settings::load_config;

/// Garde de l'écriture directe d'un fichier dans la bibliothèque : à sa destruction (fin d'itération, `continue`,
/// erreur), retire les dossiers créés pour lui s'ils sont restés vides.
struct StagingCleanup(Option<crate::services::library_sort::Staging>);

impl Drop for StagingCleanup {
    fn drop(&mut self) {
        if let Some(st) = &self.0 {
            st.prune_empty_dirs();
        }
    }
}

/// Résultat d'un fichier qui n'a pas été encodé jusqu'au bout (annulé, ignoré, erreur avant ou au lancement de
/// FFmpeg) : aucune sortie, aucun contrôle, aucun rangement.
fn early_result(job: &EncodeJob, status: FileStatus, original_mb: f64, error_msg: Option<String>) -> FileResult {
    FileResult {
        job_id: job.job_id.clone(),
        path: job.input_path.clone(),
        name: filename_of(&job.input_path),
        status,
        original_mb, encoded_mb: 0.0, duration_secs: 0.0, encode_secs: 0.0,
        error_msg,
        verify: None,
        size_guard: None,
        source_action: None,
        library_sort: None,
        quality_metric: None,
        quality_score: None,
    }
}

/// Fin d'un fichier qui n'a pas pu être encodé : annoncée à l'interface comme les autres, puis ajoutée au bilan.
fn finish_early(app: &AppHandle, results: &mut Vec<FileResult>, result: FileResult, output_path: &str) {
    session::emit_file_done(app, results.len(), &result, output_path);
    results.push(result);
}

pub async fn start_encoding(
    app: AppHandle,
    jobs: Vec<EncodeJob>,
    on_exists: Option<String>,
    notify: Option<BatchNotify>,
    queue_paths: Option<Vec<String>>,
) -> Result<EncodeSummary, String> {
    let on_exists = OnExists::parse(on_exists.as_deref());
    // Notifications choisies au récapitulatif pour CE lot ; absentes = réglages enregistrés.
    let notify = notify.unwrap_or_default();
    let discord_on = notify.discord_allowed();
    session::begin(&jobs);

    // Bloque la mise en veille du système pendant toute la file : un lot de
    // plusieurs heures ne doit pas être interrompu. Garde RAII : relâchée aussi
    // sur `?`, retour anticipé ou panic.
    let sleep_guard = crate::services::power::prevent_sleep();
    // Relevés de la machine pour le récap de fin de lot ; arrêtés aussi sur un retour anticipé.
    let monitor = crate::services::batch_monitor::BatchMonitor::start();

    let ffmpeg = ffmpeg_path();
    let total = jobs.len();
    let start_all = WorkClock::start();
    let mut results: Vec<FileResult> = Vec::new();

    // Charger la configuration avec resolve_config pour prendre en compte les variables d'environnement
    // `mut` : la config est rechargée en cours de file (voir plus bas) pour que
    // les changements Discord faits pendant l'encodage soient pris en compte.
    let mut cfg = resolve_config(load_config());
    
    // Notification Discord de début de lot (si activée).
    file_notices::discord_batch_start(&cfg, &jobs, discord_on);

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

    // Jamais remplacées : les sources de toute la file (pas seulement de ce lot) et les sorties que ce lot a écrites.
    let mut written = ProtectedFiles::default();
    let sources = ProtectedFiles::new(
        jobs.iter()
            .flat_map(|j| {
                std::iter::once(j.input_path.as_str())
                    .chain(j.external_audios.iter().map(|a| a.path.as_str()))
                    .chain(j.external_subs.iter().map(|s| s.path.as_str()))
            })
            .chain(queue_paths.iter().flatten().map(String::as_str)),
    );

    // File d'attente mutable : permet à l'UI de réordonner les fichiers
    // "queued" pendant que le fichier courant encode (drag & drop en cours
    // d'encodage). On dépile en tête plutôt que d'itérer `jobs` directement,
    // pour que les réordonnancements demandés via la commande `reorder_queue`
    // pendant le traitement d'un fichier soient bien pris en compte pour les
    // suivants.
    crate::state::set_pending_queue(jobs.clone());
    // Vitesse finale du dernier fichier réussi : sert d'estimation de départ au
    // fichier suivant (voir services::eta).
    let mut prior_rate: Option<f64> = None;
    // Sorties déjà attribuées dans ce lot (minuscules) : sert à numéroter aussi les
    // doublons entre jobs du même lot, pas seulement ceux déjà présents sur le disque.
    let mut claimed: std::collections::HashSet<String> = std::collections::HashSet::new();
    while let Some(mut job) = crate::state::pop_next_job() {
        // Rang du fichier : un résultat par fichier déjà traité, quelle que soit la façon dont il s'est terminé.
        let idx = results.len();
        // Relit la config à chaque fichier (réglages Discord modifiables à chaud).
        cfg = resolve_config(load_config());
        if CANCEL.load(Ordering::Relaxed) {
            results.push(early_result(&job, FileStatus::Cancelled, 0.0, None));
            continue;
        }

        // Politique « sortie déjà existante ». En mode « numéroter », on cherche le
        // premier « nom (N).ext » libre (disque + sorties déjà attribuées au lot).
        // Si aucun n'est libre, on retombe sur « ignorer » : jamais d'écrasement par surprise.
        let mut policy = if job.replace_output { OnExists::Overwrite } else { on_exists };
        // « Écraser » ne vise jamais une vidéo source de la file, ni une sortie que ce lot vient d'écrire : numérotée.
        let duplicate = collisions.get(&job.job_id).is_some_and(|c| c.duplicate);
        let taken_by_batch = !duplicate && written.contains(&job.output_path);
        if policy == OnExists::Overwrite && (sources.contains(&job.output_path) || taken_by_batch) {
            policy = OnExists::Number;
        }
        if policy == OnExists::Number {
            let wanted = job.output_path.clone();
            let taken = |p: &str| {
                std::path::Path::new(p).exists() || claimed.contains(&p.to_lowercase())
            };
            let chosen = if taken(&wanted) {
                numbered_output_path(&wanted, taken)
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
        let output_is_source = sources.contains(&job.output_path);
        let collision = effective_collision(policy, collisions.get(&job.job_id), output_is_source);
        let is_duplicate_in_batch = collision.as_ref().is_some_and(|c| c.duplicate);
        let output_already_exists = collision.as_ref().is_some_and(|c| c.already_exists);
        if collision.is_some() {
            let reason = if is_duplicate_in_batch {
                "Plusieurs fichiers de la file produisent le même nom de sortie."
            } else if output_is_source {
                "La sortie porte le nom d'une vidéo d'origine de la file : elle ne sera pas écrasée."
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
            results.push(early_result(job, if only_exists { FileStatus::Skipped } else { FileStatus::Error }, 0.0, if only_exists { None } else { Some(reason.to_string()) }));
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
            results.push(early_result(job, FileStatus::Error, 0.0, Some(msg.clone())));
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
        // Garde du fichier : quelle que soit l'issue (succès, échec, annulation, sortie anticipée), les dossiers créés
        // pour l'écriture directe sont retirés s'ils sont restés vides en fin d'itération. Un fichier rangé les remplit,
        // ils restent donc ; une annulation retire aussi les siens après la suppression différée du temporaire.
        let staging_guard = StagingCleanup(staging);
        let staging = staging_guard.0.as_ref();
        let staged_job = staging.map(|st| EncodeJob {
            output_path: st.target.to_string_lossy().into_owned(),
            ..job.clone()
        });
        let job = staged_job.as_ref().unwrap_or(job);

        // Reset du flag skip pour ce fichier — skip_ffmpeg_process() le remettra
        // à true si l'utilisateur demande à passer ce fichier spécifiquement.
        SKIP.store(false, Ordering::Relaxed);

        let file_start = WorkClock::start();
        let original_mb = std::fs::metadata(&job.input_path)
            .map(|m| m.len() as f64 / 1_048_576.0).unwrap_or(0.0);

        // FFmpeg écrit dans un fichier temporaire (`film.mkv.part`), renommé en sortie finale au succès
        // seulement : une annulation, un échec ou un crash ne détruisent jamais une sortie existante
        // (politique « Écraser ») ni un fichier complet. Un reste d'un lot précédent est écrasé.
        let part_out = crate::utils::part_path(&job.output_path);
        let _ = std::fs::remove_file(&part_out);
        // L'annulation supprime `current_out` : c'est le temporaire, jamais la sortie finale.
        {
            let mut m = lock_meta();
            m.current_out = Some(part_out.clone());
            m.current_source = Some(job.input_path.clone());
            // Écriture directe : dossiers créés pour ce fichier, retirés après la suppression différée d'une annulation.
            m.current_prune_dirs = staging
                .as_ref()
                .map(|st| st.created_dirs().iter().map(|d| d.to_string_lossy().into_owned()).collect())
                .unwrap_or_default();
        }
        // Marqueur anti-crash : si l'app plante pendant cet encodage, le fichier
        // temporaire sera supprimé au prochain démarrage (voir recover_from_crash).
        crate::utils::write_encode_marker(&part_out);

        // Chapitres édités : fichier FFMETADATA relu par FFmpeg, retiré à la fin de l'itération.
        let _chapters_file = match ChaptersFile::create(job) {
            Ok(f) => f,
            Err(e) => {
                finish_early(&app, &mut results, early_result(job, FileStatus::Error, original_mb, Some(e)), &nominal_output);
                crate::utils::clear_encode_marker();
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

        // Sous-titres externes dans un ancien encodage : copies UTF-8, supprimées à la fin de l'itération.
        let (_utf8_files, utf8_job, utf8_warnings) = crate::services::subtitles::charset::prepare(job);
        for message in utf8_warnings {
            let _ = app.emit("encode-warning", serde_json::json!({
                "job_id":  job.job_id,
                "file":    job.input_path,
                "message": message,
            }));
        }
        let job = utf8_job.as_ref().unwrap_or(job);

        // AQ temporelle refusée par la carte : retirée, sinon FFmpeg n'ouvre pas l'encodeur.
        let caps_job = nvenc_caps::prepare(ffmpeg.as_ref(), job).await;
        if let Some((_, message)) = &caps_job {
            let _ = app.emit("encode-warning", serde_json::json!({
                "job_id":  job.job_id,
                "file":    job.input_path,
                "message": message,
            }));
        }
        let job = caps_job.as_ref().map_or(job, |(j, _)| j);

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
                finish_early(&app, &mut results, early_result(job, FileStatus::Error, original_mb, Some(format!("FFmpeg n'a pas pu démarrer : {e}"))), &nominal_output);
                crate::utils::clear_encode_marker();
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
            finish_early(&app, &mut results, early_result(job, FileStatus::Skipped, original_mb, None), &nominal_output);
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
                finish_early(&app, &mut results, early_result(job, FileStatus::Error, original_mb, Some("Impossible de lire la sortie de ffmpeg (stdout indisponible)".to_string())), &nominal_output);
                continue;
            }
        };
        // stderr drainé en arrière-plan (dernières lignes gardées pour les rapports d'erreur).
        let stderr_tail = progress::StderrTail::spawn(child.stderr.take().unwrap());

        // Estimateur de vitesse (fenêtre glissante sur out_time, démarrage exclu).
        // On n'utilise volontairement PAS `speed=` de ffmpeg : cumulatif depuis
        // le lancement du process, il est sous-estimé au début (surtout NVENC).
        let mut rate_est = RateEstimator::new(prior_rate);
        let file_duration = job.duration_secs;
        let file_name = filename_of(&job.input_path);

        {
            // Le PID est déjà stocké plus haut (BUG-03). On met à jour les
            // métadonnées stables ici (une fois par fichier, jamais depuis la
            // boucle chaude).
            FILE_INDEX.store(idx, Ordering::Relaxed);
            lock_meta().current_file = file_name.clone();
        }

        let ctx = progress::ProgressCtx {
            app: &app, job_id: &job.job_id, idx, total, file_name: &file_name, file_duration,
            file_fps: job.fps.max(1.0), file_start, discord_on,
        };
        progress::follow(stdout, &ctx, &mut cfg, &mut rate_est).await;

        let status = child.wait().await;
        // Attendre que la lecture de stderr soit finie avant d'utiliser le tampon.
        let ffmpeg_stderr: Option<String> = stderr_tail.finish().await;
        // Encodage pas plus léger que la source : la vidéo d'origine est copiée à la place (mode « keep »). Avant le
        // renommage, donc avant de toucher à une sortie existante.
        let keep = if status.as_ref().is_ok_and(|s| s.success()) {
            keep_video::run(ffmpeg.as_ref(), job, &part_out, original_mb).await
        } else {
            keep_video::Outcome::NotNeeded
        };
        let (kept_job, kept_hit, not_kept) = match keep {
            keep_video::Outcome::Kept(mut j, hit) => {
                let renamed = j.copy_output_name.as_deref()
                    .and_then(|n| keep_video::renamed_output(&j.output_path, n, |p| std::path::Path::new(p).exists()));
                if let Some(path) = renamed {
                    j.output_path = path;
                }
                (Some(j), Some(hit), None)
            }
            keep_video::Outcome::Refused(reason) => (None, None, Some(reason)),
            keep_video::Outcome::NotNeeded => (None, None, None),
        };
        let encode_output = job.output_path.clone();
        let job = kept_job.as_deref().unwrap_or(job);
        let elapsed = file_start.elapsed().as_secs_f64();
        let cancelled = CANCEL.load(Ordering::Relaxed);
        let skipped   = SKIP.load(Ordering::Relaxed);
        let ok = status.map(|s| s.success()).unwrap_or(false) && !cancelled && !skipped;
        // Succès : le temporaire devient la sortie finale (un fichier existant n'est remplacé qu'ici, politique
        // « Écraser », et jamais une vidéo source : voir `output_guard`). Échec du renommage (sortie ouverte dans un
        // lecteur…) : erreur, et le fichier encodé est gardé sous son nom temporaire plutôt que supprimé.
        let mut finalize_error: Option<String> = None;
        let existing = match policy {
            OnExists::Overwrite if job.replace_output => Existing::Replace,
            OnExists::Overwrite => Existing::Recycle,
            _ => Existing::Keep,
        };
        let placed = if ok {
            let (part, target) = (part_out.clone(), job.output_path.clone());
            let keep = [sources.clone(), written.clone()];
            // Corbeille : appel système bloquant, hors runtime async.
            Some(tokio::task::spawn_blocking(move || {
                let trash = crate::services::source_action::system_trash;
                place_output(std::path::Path::new(&part), &target, existing, &[&keep[0], &keep[1]], &trash)
            })
            .await
            .unwrap_or_else(|e| Err(e.to_string())))
        } else {
            None
        };
        let mut existing_kept = false;
        let mut placed_job: Option<EncodeJob> = None;
        let ok = match placed {
            None => false,
            Some(Ok(path)) => {
                let path = path.to_string_lossy().into_owned();
                written.insert(&path);
                if path != job.output_path {
                    existing_kept = true;
                    placed_job = Some(EncodeJob { output_path: path, ..job.clone() });
                }
                true
            }
            Some(Err(e)) => {
                finalize_error = Some(format!(
                    "Encodage terminé, mais impossible de remplacer « {} » ({e}). Le fichier encodé est conservé sous « {} ».",
                    filename_of(&job.output_path),
                    // Écrit dans la bibliothèque : chemin complet, l'utilisateur le chercherait dans le dossier de sortie.
                    if staging.is_some() { part_out.clone() } else { filename_of(&part_out) },
                ));
                false
            }
        };
        let job = placed_job.as_ref().unwrap_or(job);
        // Autre nom que prévu (vidéo d'origine gardée, fichier en place conservé) : même correction pour le dossier de
        // sortie prévu et la bibliothèque.
        let renamed = job.output_path != encode_output;
        let nominal_output = if renamed {
            std::path::Path::new(&nominal_output)
                .with_file_name(filename_of(&job.output_path))
                .to_string_lossy()
                .into_owned()
        } else {
            nominal_output
        };
        let renamed_staging = staging.filter(|_| renamed).map(|st| st.with_target(job.output_path.as_str().into()));
        let staging = renamed_staging.as_ref().or(staging);
        if ok && renamed {
            let _ = app.emit("output-renamed", serde_json::json!({
                "job_id":    job.job_id,
                "from":      encode_output,
                "from_name": filename_of(&encode_output),
                "path":      job.output_path,
                "name":      filename_of(&job.output_path),
                "reason":    if existing_kept { "existing_kept" } else { "video_kept" },
            }));
        }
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

        // Étapes après FFmpeg (voir `post_encode`) : garde-fou taille, contrôles, action sur la source, rangement.
        let size_hit = match kept_hit {
            _ if !ok => None,
            Some(hit) => Some(hit),
            None => post_encode::apply_size_guard(&app, job, &file_name, original_mb, encoded_mb, not_kept),
        };
        let video_kept = size_hit.as_ref().is_some_and(|h| h.video_kept);
        let guard_discarded = size_hit.as_ref().is_some_and(|h| h.discarded);
        // Une sortie supprimée n'est ni un succès ni une erreur : le fichier est « ignoré »,
        // sans historique, sans notification d'échec, et ne compte pas dans les totaux.
        let ok = ok && !guard_discarded;
        let skipped = skipped || guard_discarded;
        let encoded_mb = if guard_discarded { 0.0 } else { encoded_mb };

        let checks = post_encode::run_checks(&app, job, &ffmpeg, &file_name, ok, original_mb, encoded_mb).await;
        let source_action_result = if ok { post_encode::run_source_action(job, &file_name, &checks).await } else { None };
        let (library_sort_result, final_output_path) =
            post_encode::sort_into_library(&app, job, &file_name, ok, &checks, staging, &nominal_output).await;
        let post_encode::Checks { verify_report, quality_metric_out, quality_score, .. } = checks;

        // Historique par fichier + réglages : base de l'estimation de taille à
        // réglages identiques. Une erreur SQLite ne doit jamais faire échouer l'encodage.
        // Sortie coupée ou incomplète : sa taille ne dit rien du préréglage, elle fausserait les estimations.
        let usable = ok && verify_report.as_ref().is_none_or(|v| v.status != crate::models::VerifyStatus::Failed);
        if usable {
            if let Err(e) = crate::db::record_encoded_file_with_quality(
                &file_name, original_mb, encoded_mb, file_duration, elapsed,
                job.crf, &job.preset, &job.video_mode, &job.video_codec,
                quality_metric_out.as_deref(), quality_score, job.source_compact,
            ).await {
                eprintln!("[db] Enregistrement du fichier encodé impossible : {e}");
            }
        }

        // Config fraîche juste avant la notif de fin de fichier.
        cfg = resolve_config(load_config());
        if discord_on {
            file_notices::discord_file_done(&cfg, job, &file_name, ok, cancelled, skipped, original_mb, encoded_mb, elapsed, ffmpeg_stderr.as_deref());
        }

        if usable {
            // Totaux cumulés de la session, lus par `!status` / `!queue` du bot Discord.
            crate::state::add_done_sizes(original_mb, encoded_mb);
        }
        if notify.native_file(crate::commands::settings::native_notify_prefs().0) {
            file_notices::native_file_done(&app, &file_name, ok, ok && !usable, guard_discarded, cancelled, skipped, original_mb, encoded_mb, video_kept);
        }

        let result = FileResult {
            job_id: job.job_id.clone(),
            path: job.input_path.clone(),
            name: file_name.clone(),
            status: if cancelled     { FileStatus::Cancelled }
                    else if skipped { FileStatus::Skipped }
                    else if ok      { FileStatus::Ok }
                    else            { FileStatus::Error },
            original_mb, encoded_mb, duration_secs: file_duration, encode_secs: elapsed,
            error_msg: if ok || cancelled || skipped { None } else { finalize_error.or(ffmpeg_stderr) },
            verify: verify_report,
            size_guard: size_hit,
            source_action: source_action_result,
            library_sort: library_sort_result,
            quality_metric: quality_metric_out,
            quality_score,
        };
        session::emit_file_done(&app, idx, &result, &final_output_path);
        results.push(result);

        crate::state::release_current_output();
        // Échec / annulation / skip : le nettoyage du partiel est déjà fait
        crate::utils::clear_encode_marker();
    }

    // Résumé global
    let success_count = results.iter().filter(|r| r.usable()).count();
    let summary = session::summarize(results, start_all, monitor.finish().await);
    let (total_original, total_encoded) = (summary.total_original_mb, summary.total_encoded_mb);
    let elapsed_secs = start_all.elapsed().as_secs();

    // Fin de lot. Un lot d'un seul fichier a déjà sa notification « fichier » : pas de doublon.
    let (pref_file, pref_batch) = crate::commands::settings::native_notify_prefs();
    let (notify_file, notify_batch) = (notify.native_file(pref_file), notify.native_batch(pref_batch));
    if notify_batch && !(total == 1 && notify_file) {
        let _ = app.notification()
            .builder()
            .title("📦 RenCodeX — Lot terminé")
            .body(crate::utils::batch_summary_body(
                success_count, total, total_original, total_encoded, elapsed_secs,
            ))
            .show();
    }

    session::end();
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
    let cancelled_by_user = summary.files.iter().any(|f| f.status == FileStatus::Cancelled);
    crate::services::end_action::on_batch_end(&app, cancelled_by_user);

    // Config fraîche : permet d'activer le résumé final après le démarrage.
    cfg = resolve_config(load_config());

    if discord_on
        && cfg.discord_messages_on()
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