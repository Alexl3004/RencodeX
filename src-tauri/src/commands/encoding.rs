//! Commandes liées à l'encodage et à FFmpeg

use std::time::Duration;
use tauri::AppHandle;
use tauri::Emitter;
use tauri_plugin_notification::NotificationExt;

use crate::models::{CleanedName, EncodeJob, EncodeSummary, FileAnalysis};
use crate::state::PAUSE;
use std::sync::atomic::Ordering;
use crate::utils::{delete_partial_output, filename_of, resolve_config};
use crate::naming::clean_filename_with_codec as clean_filename_impl;
use crate::services::media::{
    analyze_file as analyze_file_impl, start_encoding as start_encoding_impl,
    build_ffmpeg_args, format_command_line, format_command_multiline,
};
use super::settings::load_config;

#[derive(serde::Serialize, Debug)]
pub struct FfmpegCheckResult {
    pub path: String,
    pub exists: bool,
    pub executable: bool,
    pub version: Option<String>,
}

#[tauri::command]
pub async fn check_ffmpeg(path: String) -> FfmpegCheckResult {
    use std::path::Path;

    let resolved_path = if path.is_empty() {
        resolve_config(load_config()).ffmpeg_path
    } else {
        path
    };

    let p = Path::new(&resolved_path);

    if !p.exists() || !p.is_file() {
        return FfmpegCheckResult {
            path: resolved_path,
            exists: false,
            executable: false,
            version: None,
        };
    }

    let result = tokio::process::Command::new(&resolved_path)
        .arg("-version")
        .creation_flags(0x08000000)
        .output()
        .await;

    match result {
        Err(_) => FfmpegCheckResult {
            path: resolved_path,
            exists: true,
            executable: false,
            version: None,
        },
        Ok(out) => {
            let stdout = String::from_utf8_lossy(&out.stdout);
            let version = stdout
                .lines()
                .next()
                .and_then(|l| l.split("version").nth(1))
                .map(|v| v.split_whitespace().next().unwrap_or("").to_string())
                .filter(|v| !v.is_empty());

            let executable = out.status.success() || !out.stdout.is_empty();

            FfmpegCheckResult {
                path: resolved_path,
                exists: true,
                executable,
                version,
            }
        }
    }
}

#[tauri::command]
pub async fn analyze_file(path: String) -> Result<FileAnalysis, String> {
    analyze_file_impl(path).await
}

#[tauri::command]
pub fn clean_filename(
    raw: String,
    audio_langs: Vec<String>,
    sub_langs: Vec<String>,
    video_codec: Option<String>,
) -> CleanedName {
    // `video_codec` absent (anciens appelants) → HEVC, comportement historique.
    clean_filename_impl(raw, audio_langs, sub_langs, video_codec.as_deref().unwrap_or("hevc"))
}

/// Aperçu de la commande FFmpeg qui serait lancée pour ce job (rien n'est exécuté).
#[tauri::command]
pub async fn preview_ffmpeg_command(job: EncodeJob) -> serde_json::Value {
    let program = crate::utils::ffmpeg_path();
    // La commande affichée est celle qui sera lancée : sans l'AQ temporelle si la carte la refuse.
    let (job, caps_warning) = match crate::services::media::nvenc_caps::prepare(&program, &job).await {
        Some((adapted, message)) => (adapted, Some(message)),
        None => (job, None),
    };
    let program = program.to_string_lossy().to_string();
    let (args, warning) = build_ffmpeg_args(&job);
    serde_json::json!({
        "command":   format_command_line(&program, &args),
        "multiline": format_command_multiline(&program, &args),
        "warning":   warning.or(caps_warning),
    })
}

#[tauri::command]
pub async fn start_encoding(
    app: AppHandle,
    jobs: Vec<EncodeJob>,
    // Politique « sortie déjà existante » : "skip" | "overwrite" | "number".
    // Absente ou inconnue = "skip" (comportement historique, aucune perte de données).
    on_exists: Option<String>,
    // Notifications choisies au récapitulatif pour ce lot (Windows, Discord) ; absentes = réglages enregistrés.
    notify: Option<crate::services::media::BatchNotify>,
    // Tous les fichiers de la file, même hors de ce lot : aucun ne doit être remplacé par une sortie.
    queue_paths: Option<Vec<String>>,
) -> Result<EncodeSummary, String> {
    start_encoding_impl(app, jobs, on_exists, notify, queue_paths).await
}

/// Annule l'encodage en cours et supprime le fichier partiel associé.
///
/// Logique commune à la commande Tauri `cancel_encoding` (déclenchée depuis
/// l'interface) et à `!cancel` / au bouton "cancel" du bot Discord.
/// BUG-02 : avant ce refactor, le bot Discord appelait `kill_ffmpeg_process()`
/// directement et ignorait le chemin de sortie renvoyé, donc le fichier
/// partiel n'était jamais supprimé. En centralisant le nettoyage ici, les
/// deux points d'entrée bénéficient de la même suppression.
pub async fn cancel_encoding_and_cleanup(app: AppHandle) {
    // kill_ffmpeg_process() intègre le resume atomique si FFmpeg est en pause :
    // il appelle resume_process(pid) avant TerminateProcess/SIGKILL pour que le
    // process relâche son handle sur le fichier de sortie avant d'être tué.
    // Lue avant le kill : la boucle d'encodage libère l'état du fichier dès que FFmpeg s'arrête.
    let source = crate::state::current_source();
    let out_opt = crate::state::kill_ffmpeg_process();
    // Lus maintenant : la boucle d'encodage passe au fichier suivant (ou s'arrête) avant la suppression différée.
    let prune_dirs = crate::state::current_prune_dirs();
    let notify = crate::commands::settings::native_notify_prefs().1;

    let Some(out_path) = out_opt else {
        // Annulé entre deux fichiers : aucun partiel à supprimer.
        if notify {
            notify_cancelled(&app, "La file d'attente a été interrompue.");
        }
        return;
    };
    tokio::spawn(async move {
        // Laisse le temps à l'OS de libérer le handle après le kill
        tokio::time::sleep(Duration::from_millis(500)).await;
        let mut deleted = delete_partial_output(&out_path);
        // Disque saturé par un gros fichier : le handle peut rester tenu plus longtemps après le kill.
        for _ in 0..10 {
            if deleted || !std::path::Path::new(&out_path).exists() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(500)).await;
            deleted = delete_partial_output(&out_path);
        }
        // Écriture directe dans la bibliothèque : le dossier de titre créé pour ce fichier ne doit pas rester vide.
        // Après la suppression du temporaire seulement (avant, il n'est pas vide et rien ne serait retiré).
        let dirs: Vec<std::path::PathBuf> = prune_dirs.iter().map(std::path::PathBuf::from).collect();
        let dirs_removed = crate::services::library_sort::prune_empty_dirs(&dirs);
        // `reason` distingue ce nettoyage de la sortie supprimée par le garde-fou taille (même événement) ;
        // `source` : fichier annulé, pour l'afficher sur sa ligne de la synthèse.
        let payload = serde_json::json!({
            "path": out_path,
            "name": filename_of(&out_path),
            "reason": "cancel",
            "source": source,
            "dirs_removed": dirs_removed,
        });
        if deleted {
            let _ = app.emit("partial-file-deleted", payload);
        } else {
            // La suppression a échoué (handle encore tenu, droits insuffisants…)
            // On émet un événement distinct plutôt que de rater silencieusement.
            let _ = app.emit("partial-file-delete-failed", payload);
            eprintln!("[cancel_encoding] Echec suppression fichier partiel : {out_path}");
        }
        // Notification après le nettoyage : elle dit ce qui s'est réellement passé.
        if notify {
            notify_cancelled(&app, if deleted {
                "La file d'attente a été interrompue · fichier partiel supprimé"
            } else {
                "La file d'attente a été interrompue · fichier partiel NON supprimé (voir la synthèse)"
            });
        }
    });
}

fn notify_cancelled(app: &AppHandle, body: &str) {
    let _ = app.notification().builder().title("⏹ Encodage annulé").body(body).show();
}

#[tauri::command]
pub async fn cancel_encoding(app: AppHandle) {
    cancel_encoding_and_cleanup(app).await;
}

#[tauri::command]
pub fn pause_encoding() -> bool {
    crate::state::pause_ffmpeg_process()
}

#[tauri::command]
pub fn resume_encoding() -> bool {
    crate::state::resume_ffmpeg_process()
}

#[tauri::command]
pub fn skip_encoding() {
    crate::state::skip_ffmpeg_process();
}

/// Réordonne deux fichiers pas encore démarrés dans la file d'attente,
/// pendant que l'encodage est en cours (drag & drop d'une ligne "queued").
/// N'a aucun effet sur le fichier en cours d'encodage — seuls les jobs
/// encore en attente peuvent être déplacés.
///
/// Renvoie `false` si l'un des deux jobs n'est plus dans la file (déjà
/// démarré/terminé entre le drag et le drop) : l'UI doit alors ignorer le
/// déplacement local et laisser l'ordre affiché inchangé.
#[tauri::command]
pub fn reorder_queue(from_job_id: String, to_job_id: String) -> bool {
    crate::state::reorder_pending_queue(&from_job_id, &to_job_id)
}

#[tauri::command]
pub fn get_paused() -> bool {
    PAUSE.load(Ordering::Relaxed)
}