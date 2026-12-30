//! Étapes d'un fichier APRÈS FFmpeg, dans l'ordre de `start_encoding` : garde-fou taille, contrôles (vérification,
//! troncature, volume audio, score de qualité), action sur la source, rangement en bibliothèque.
//!
//! Aucune étape ne fait échouer l'encodage : une erreur devient un avertissement (`encode-warning`) ou un résultat
//! « non fait ». Annuler / ignorer pendant les contrôles retient l'action sur la source et le rangement (lus au moment
//! de chaque étape, pas une fois pour toutes après FFmpeg).

use std::sync::atomic::Ordering;

use tauri::{AppHandle, Emitter};

use crate::models::{EncodeJob, SizeGuardHit, SourceActionResult, VerifyCheck, VerifyReport, VerifyStatus};
use crate::services::library_sort::{LibrarySortResult, Staging};
use crate::state::{CANCEL, SKIP};
use crate::utils::{delete_partial_output, ffprobe_path, filename_of};

use super::same_path;

/// Sortie des événements vers l'interface. L'app réelle passe son `AppHandle` ; les tests un enregistreur, pour
/// vérifier les avertissements sans fenêtre Tauri.
pub(super) trait Events: Sync {
    fn send(&self, event: &str, payload: serde_json::Value);
}

impl Events for AppHandle {
    fn send(&self, event: &str, payload: serde_json::Value) {
        let _ = self.emit(event, payload);
    }
}

/// Avertissement non bloquant du fichier, affiché par l'interface.
pub(super) fn warn(app: &dyn Events, job: &EncodeJob, message: String) {
    app.send("encode-warning", serde_json::json!({
        "job_id":  job.job_id,
        "file":    job.input_path,
        "message": message,
    }));
}

/// L'utilisateur a annulé le lot ou ignoré ce fichier (lu à l'instant de l'appel).
fn interrupted() -> bool {
    CANCEL.load(Ordering::Acquire) || SKIP.load(Ordering::Acquire)
}

/// La sortie existe, est un fichier et n'est pas vide.
fn output_has_data(job: &EncodeJob) -> bool {
    std::fs::metadata(&job.output_path).map(|m| m.is_file() && m.len() > 0).unwrap_or(false)
}

/// Garde-fou « sortie ≥ source » (désactivé par défaut), pour un fichier réussi. Placé AVANT la vérification : une
/// sortie supprimée n'a plus rien à vérifier. Seule la SORTIE peut être supprimée, jamais la source (et jamais si les
/// deux chemins désignent le même fichier). `hit.discarded` = la sortie a bien été supprimée.
/// `not_kept` : mode `keep`, raison pour laquelle la vidéo d'origine n'a pas pu être reprise.
pub(super) fn apply_size_guard(
    app: &dyn Events, job: &EncodeJob, file_name: &str, original_mb: f64, encoded_mb: f64, not_kept: Option<&str>,
) -> Option<SizeGuardHit> {
    let mut size_hit = crate::services::size_guard::evaluate(&job.size_guard_mode, &job.video_mode, original_mb, encoded_mb);
    if let Some(hit) = size_hit.as_mut() {
        let mut warn_msg: Option<String> = None;
        if hit.discarded {
            let can_delete = !same_path(&job.input_path, &job.output_path);
            if can_delete && delete_partial_output(&job.output_path) {
                app.send("partial-file-deleted", serde_json::json!({
                    "path": job.output_path,
                    "name": filename_of(&job.output_path),
                }));
            } else {
                // Suppression impossible (fichier verrouillé…) : on garde la sortie et on prévient.
                hit.discarded = false;
                warn_msg = Some(format!(
                    "{} Suppression impossible : la sortie est conservée.",
                    crate::services::size_guard::message(file_name, hit)
                ));
            }
        } else {
            let mut m = crate::services::size_guard::message(file_name, hit);
            if let Some(reason) = not_kept {
                m.push_str(" Encodage gardé : ");
                m.push_str(reason);
            }
            warn_msg = Some(m);
        }
        if let Some(message) = warn_msg {
            warn(app, job, message);
        }
    }
    size_hit
}

/// Résultat des contrôles d'un fichier.
#[derive(Default)]
pub(super) struct Checks {
    /// Rapport de vérification (ou de troncature seule) ; `None` = pas de badge.
    pub verify_report: Option<VerifyReport>,
    /// Le rapport retient l'action sur la source et le rangement (vérification demandée, ou troncature relevée).
    pub verify_applies: bool,
    /// Métrique du score obtenu (`"vmaf"` / `"ssim"`) ; `None` sans score.
    pub quality_metric_out: Option<String>,
    pub quality_score: Option<f32>,
}

/// Contrôles après encodage (`ok` = fichier réellement encodé ; sinon seuls les critères sans mesure s'appliquent,
/// comme avant l'extraction de cette étape) : vérification ffprobe ou, sans elle, contrôle de troncature ; volume
/// audio ; score VMAF / SSIM et son seuil ; réglages par critère. Bloquant (ffprobe, FFmpeg) → hors runtime async.
pub(super) async fn run_checks(
    app: &dyn Events,
    job: &EncodeJob,
    ffmpeg: &std::path::Path,
    file_name: &str,
    ok: bool,
    original_mb: f64,
    encoded_mb: f64,
) -> Checks {
    // Vérification post-encodage (désactivée par défaut) : seulement pour un fichier réellement encodé. Un résultat
    // `None` (vérification off, ou tâche avortée) n'affiche aucun badge : elle ne doit jamais faire échouer l'encodage.
    let mut verify_report = if ok && job.verify_enabled {
        let job_for_verify = job.clone();
        let probe = ffprobe_path();
        tokio::task::spawn_blocking(move || {
            crate::services::verify::verify_output(&job_for_verify, std::path::Path::new(&probe))
        })
        .await
        .ok()
    } else { None };
    // Vérification désactivée : contrôle de troncature quand même (sortie bien plus courte que la durée annoncée par la
    // source, ex. téléchargement incomplet). Rapport « échec » réduit à la durée : badge « Sortie tronquée » dans la
    // liste, avertissement, et la sortie n'est pas rangée.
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
            warn(app, job, format!("{file_name} : sortie tronquée — {detail}. La source est peut-être incomplète."));
        }
        verify_report = truncated;
    }
    // Volume audio de la sortie (désactivé par défaut) : piste muette, écrêtage. Il faut décoder l'audio, donc FFmpeg.
    // Ne fait JAMAIS échouer l'encodage ; le résultat est un critère du rapport (avertissement au pire).
    let audio_check: Option<VerifyCheck> = if ok && job.audio_check_enabled {
        let job_for_audio = job.clone();
        let ffmpeg_for_audio = ffmpeg.to_path_buf();
        tokio::task::spawn_blocking(move || {
            let count = crate::services::verify::expected_tracks(&job_for_audio).audio as usize;
            let langs: Vec<String> = crate::services::verify::output_plan(&job_for_audio)
                .audio
                .iter()
                .map(|t| t.lang.clone())
                .collect();
            crate::services::audio_levels::analyze_output(&ffmpeg_for_audio, &job_for_audio.output_path, count, &langs)
        })
        .await
        .ok()
        .flatten()
    } else { None };

    // Score de qualité optionnel (VMAF / SSIM) : sortie comparée à la source, seulement pour un ré-encodage vidéo
    // réussi. Calculé AVANT l'action sur la source : la comparaison lit la source (elle ne doit pas avoir été déplacée /
    // mise à la corbeille) et le seuil (ci-dessous) doit pouvoir bloquer cette action.
    let quality_metric = crate::services::quality::QualityMetric::parse(job.quality_metric.as_deref());
    let mut quality_score: Option<f32> = None;
    let score_measurable = ok && job.video_mode == "encode" && !same_path(&job.input_path, &job.output_path);
    if score_measurable && quality_metric.is_enabled() {
        app.send("encode-quality-start", serde_json::json!({
            "job_id": job.job_id,
            "metric": quality_metric.as_str(),
        }));
        match crate::services::quality::compute_quality_score(ffmpeg, quality_metric, &job.output_path, &job.input_path).await {
            Ok(score) => quality_score = Some(score),
            Err(msg) => {
                eprintln!("[WARN][quality] {} : {msg}", job.output_path);
                // Calcul interrompu par l'utilisateur (annuler / ignorer) : ce n'est pas une anomalie à signaler, la
                // source est de toute façon protégée plus loin.
                if !interrupted() {
                    warn(app, job, format!("{file_name} : score {} non calculé — {msg}", quality_metric.as_str().to_uppercase()));
                }
            }
        }
        app.send("encode-quality-done", serde_json::json!({
            "job_id": job.job_id,
            "metric": quality_metric.as_str(),
            "score":  quality_score,
        }));
    }
    let quality_metric_out: Option<String> = quality_score.map(|_| quality_metric.as_str().to_string());

    // Seuil de qualité + volume audio : deviennent des critères du rapport de vérification, dont le statut global décide
    // ensuite de l'action sur la source (`Ok` exigé). Sans rapport (vérification désactivée) il n'y a pas de badge où
    // les afficher : un résultat qui n'est pas OK est alors signalé par un avertissement.
    // Seuil jugé seulement là où un score est mesurable (mêmes conditions que le calcul ci-dessus) : pas pour un fichier
    // en échec, annulé ou ignoré (aucune sortie), ni en copie vidéo (rien de réencodé), ni quand la sortie remplace la
    // source (plus rien à comparer). Sinon « Score … indisponible, source conservée » s'affichait à tort.
    let quality_check = if score_measurable {
        crate::services::quality::threshold_check(
            quality_metric,
            quality_score,
            job.quality_threshold,
            crate::services::quality::ThresholdMode::parse(&job.quality_threshold_mode),
            job.crf,
            original_mb,
            encoded_mb,
        )
    } else {
        None
    };
    let extra_checks: Vec<VerifyCheck> = audio_check.into_iter().chain(quality_check).collect();
    if !extra_checks.is_empty() {
        match verify_report.as_mut() {
            Some(r) => crate::services::verify::append_checks(r, extra_checks),
            None => {
                for c in extra_checks.iter().filter(|c| c.status != VerifyStatus::Ok) {
                    warn(app, job, format!("{file_name} : {}", c.message));
                }
            }
        }
    }

    // Réglages par critère (ignorer / plafonner à l'avertissement / exiger l'échec) : appliqués au rapport complet
    // (ffprobe + volume audio + qualité) AVANT l'action sur la source, qui se base sur le statut global résultant.
    if let Some(r) = verify_report.as_mut() {
        crate::services::verify::apply_overrides(r, &job.verify_check_overrides);
    }
    // Rapport de troncature neutralisé par un réglage (« durée : ignorer ») : sans vérification demandée, pas de badge
    // « vérifié » à afficher.
    if !job.verify_enabled && verify_report.as_ref().is_some_and(|r| r.status == VerifyStatus::Ok) {
        verify_report = None;
    }
    // Un rapport existe aussi sans vérification demandée (troncature) : il retient alors l'action sur la source et le
    // rangement en bibliothèque comme une vérification en échec.
    let verify_applies = job.verify_enabled || verify_report.is_some();

    if let Some(r) = &verify_report {
        if r.status != VerifyStatus::Ok {
            let details: Vec<String> = r.checks.iter()
                .filter(|c| c.status != VerifyStatus::Ok)
                .map(|c| c.message.clone())
                .collect();
            eprintln!("[WARN][verify] {} : {:?} — {}", job.output_path, r.status, details.join(" ; "));
        }
    }

    Checks { verify_report, verify_applies, quality_metric_out, quality_score }
}

/// Action sur la SOURCE (déplacer / corbeille ; défaut « keep » = rien), pour un fichier réussi. Après les contrôles
/// et seulement s'ils sont OK (voir `services::source_action::plan`). Une erreur n'affecte jamais l'encodage : la
/// sortie est bonne, la source reste en place et on le dit.
pub(super) async fn run_source_action(job: &EncodeJob, file_name: &str, checks: &Checks) -> Option<SourceActionResult> {
    use crate::services::source_action as sa;
    let plan = sa::plan(
        &job.source_action,
        checks.verify_applies,
        checks.verify_report.as_ref().map(|r| r.status),
        same_path(&job.input_path, &job.output_path),
        output_has_data(job),
    );
    // Annulation / skip pendant les contrôles : lus ICI, après VMAF/SSIM et volume audio. Un contrôle interrompu n'a
    // produit aucun critère, le rapport resterait `Ok` : sans ce garde, la source partait quand même à la corbeille /
    // dans `_originals` alors que l'utilisateur venait d'annuler.
    let result = match sa::hold_if_interrupted(plan, interrupted()) {
        sa::Plan::Nothing => None,
        sa::Plan::Kept(action, reason) => Some(sa::kept(action, file_name, &reason)),
        sa::Plan::Run(action) => {
            let (src, dir, name) = (job.input_path.clone(), job.source_move_dir.clone(), file_name.to_string());
            // Déplacement inter-volumes = copie complète : bloquant, hors runtime async.
            let res = tokio::task::spawn_blocking(move || {
                sa::run(action, std::path::Path::new(&src), &dir, &name, &sa::system_trash)
            })
            .await
            .unwrap_or_else(|_| sa::failed(action, file_name, "tâche interrompue"));
            Some(res)
        }
    };
    if let Some(r) = &result {
        eprintln!("[source-action] {} : {} ({})", job.input_path, r.outcome, r.message);
    }
    result
}

/// Tri du fichier ENCODÉ dans la bibliothèque (voir `services::library_sort`), après les contrôles ET l'action sur la
/// source (qui lit encore `job.output_path`). Désactivé par défaut. Un échec n'affecte jamais l'encodage : la sortie
/// reste où elle a été écrite.
///
/// Sortie écrite directement dans la bibliothèque (`staging`) : si le tri est confirmé vers ce même dossier, le fichier
/// est déjà à sa place ; sinon il revient dans le dossier de sortie prévu (`nominal_output`). Les dossiers créés pour
/// rien sont retirés par la garde du fichier (voir `start_encoding`).
///
/// Renvoie le résultat du tri et le chemin final de la sortie.
pub(super) async fn sort_into_library(
    app: &dyn Events,
    job: &EncodeJob,
    file_name: &str,
    ok: bool,
    checks: &Checks,
    staging: Option<&Staging>,
    nominal_output: &str,
) -> (Option<LibrarySortResult>, String) {
    use crate::services::library_sort as ls;
    let mut final_output_path = if ok { job.output_path.clone() } else { nominal_output.to_string() };
    let result = if ok {
        let plan = ls::plan(&job.library_sort, checks.verify_applies, checks.verify_report.as_ref().map(|r| r.status), output_has_data(job));
        match ls::hold_if_interrupted(plan, interrupted()) {
            ls::Plan::Nothing => None,
            ls::Plan::Kept(reason) => Some(ls::kept_result(file_name, &reason)),
            // Validation « après » : on laisse la sortie en place, le front demandera.
            ls::Plan::Run(dest) if ls::defers(&job.library_sort) => Some(ls::pending_result(file_name, &dest)),
            ls::Plan::Run(dest) if staging.is_some_and(|st| st.dir == dest) => staging.map(|st| ls::staged_result(file_name, st)),
            ls::Plan::Run(dest) => {
                let (out, name) = (job.output_path.clone(), file_name.to_string());
                let if_exists = job.library_sort.config.if_exists.clone();
                // Déplacement inter-volumes = copie complète : bloquant, hors runtime async.
                let res = tokio::task::spawn_blocking(move || ls::run(std::path::Path::new(&out), &dest, &if_exists, &name))
                    .await
                    .unwrap_or_else(|_| LibrarySortResult {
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

    // Écrit dans la bibliothèque mais finalement non rangé (vérification, annulation, échec…) : retour dans le dossier
    // de sortie prévu.
    if let Some(st) = staging {
        let placed = result.as_ref().is_some_and(|r| r.outcome == "moved");
        if !placed && ok && st.target.is_file() {
            let (from, to) = (st.target.clone(), nominal_output.to_string());
            let back = tokio::task::spawn_blocking(move || ls::unstage(&from, std::path::Path::new(&to)))
                .await
                .unwrap_or_else(|_| Err("tâche interrompue".to_string()));
            match back {
                Ok(p) => final_output_path = p.to_string_lossy().into_owned(),
                Err(e) => warn(app, job, format!(
                    "{file_name} : non rangé, mais impossible de le ramener dans le dossier de sortie ({e}). Il reste dans {}.",
                    st.dir.display()
                )),
            }
        }
    }
    if let Some(r) = &result {
        eprintln!("[library-sort] {} : {} ({})", final_output_path, r.outcome, r.message);
    }
    (result, final_output_path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    /// Enregistre les événements au lieu de les envoyer à une fenêtre.
    #[derive(Default)]
    struct Recorder(Mutex<Vec<(String, serde_json::Value)>>);

    impl Events for Recorder {
        fn send(&self, event: &str, payload: serde_json::Value) {
            self.0.lock().unwrap().push((event.to_string(), payload));
        }
    }

    impl Recorder {
        fn warnings(&self) -> Vec<String> {
            self.0.lock().unwrap().iter()
                .filter(|(e, _)| e == "encode-warning")
                .map(|(_, p)| p["message"].as_str().unwrap_or_default().to_string())
                .collect()
        }
    }

    /// Fixture du contrat (seuil VMAF 94 en avertissement), sortie introuvable, sans vérification ni volume audio :
    /// aucun outil externe n'a de fichier à lire.
    fn job(video_mode: &str) -> EncodeJob {
        let mut job: EncodeJob = serde_json::from_str(include_str!(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../shared/encode_job_contract.json"
        )))
        .expect("fixture EncodeJob");
        job.output_path = std::env::temp_dir()
            .join("rencodex-post-encode-test-absent.mkv")
            .to_string_lossy()
            .into_owned();
        job.verify_enabled = false;
        job.audio_check_enabled = false;
        job.video_mode = video_mode.into();
        job
    }

    async fn checks(job: &EncodeJob, ok: bool) -> (Checks, Vec<String>) {
        let rec = Recorder::default();
        let c = run_checks(&rec, job, std::path::Path::new("ffmpeg-absent"), "Film.mkv", ok, 1000.0, 400.0).await;
        (c, rec.warnings())
    }

    #[tokio::test]
    async fn failed_cancelled_or_skipped_file_gets_no_quality_warning() {
        let (c, warnings) = checks(&job("encode"), false).await;
        assert!(warnings.is_empty(), "aucun avertissement attendu, obtenu : {warnings:?}");
        assert!(c.verify_report.is_none());
        assert!(c.quality_score.is_none());
        assert!(!c.verify_applies);
    }

    #[tokio::test]
    async fn video_copy_gets_no_quality_warning() {
        // Copie vidéo : rien de réencodé, donc pas de score à juger.
        let (c, warnings) = checks(&job("copy"), true).await;
        assert!(warnings.is_empty(), "aucun avertissement attendu, obtenu : {warnings:?}");
        assert!(c.quality_score.is_none());
    }

    #[tokio::test]
    async fn reencoded_file_whose_score_failed_still_warns() {
        // Réencodage réussi mais score impossible (FFmpeg introuvable ici) : le seuil reste signalé.
        let (c, warnings) = checks(&job("encode"), true).await;
        assert!(warnings.iter().any(|w| w.contains("indisponible")), "{warnings:?}");
        assert!(c.quality_score.is_none());
    }
}
