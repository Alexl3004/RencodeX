import { requestPause } from "./pauseRequest";
import { expandAllLangs } from "./allLangs";
import { plainOutput } from "./outputPath";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { cleanupFromEvent, type CancelCleanup, type CleanupEvent } from "#lib/encoding/cancelCleanup";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { stats } from "../app/stats.svelte";
import type {
  ProgressEvent,
  EncodeSummary,
  SubExtractProgress,
  EncodeJob,
} from "../types";
import { formatMb } from "../naming";
import { prefs } from "../prefs/prefs.store.svelte";
import { filesStore } from "../files/files.store.svelte";
import { preflightDiskSpace } from "./diskSpace";
import { preflightNvenc } from "./nvencPreflight";
import { sessionVideoCodec } from "./sessionCodec";
import { sourceActionFeedback } from "./sourceAction";
import { librarySortFeedback } from "./librarySort";
import { finishLibraryBatch, reviewBeforeBatch } from "./libraryReviewFlow";
import { confirmBatchStart, type StartExtras } from "./startRecapFlow";
import { describePreset } from "./startRecap";
import { ReviewedJobs } from "./reviewedJobs";
import { collectPreflight } from "./preflightCheck";
import { detectProfileKey } from "./contentProfiles";
import { patchSummary, patchResult, withOutputPaths } from "./libraryReview";
import { clearLastBatch, loadLastBatch } from "./lastBatch";
import { explainError, formatExplained } from "./errorExplain";
import { batchSummaryUi } from "./batchSummaryUi.svelte";
import { inspector } from "../app/inspector.store.svelte";
import type { AppFile, OutputExistsPolicy, VideoCodec } from "../types";
import { encoderTest } from "../app/encoderTest.svelte";
import { clampCrf, reencodeBlockedReason } from "./reencode";
import { canEncodeOnly } from "#lib/fileTable/contextActions";
import { buildEncodeJob, newJobId } from "./jobBuilder";
import { measuredSizes } from "./measuredSizes.svelte";
import { isSuspect } from "./resultVerdict";
import { jobSettings, type EstimateSettings } from "#lib/fileTable/outputEstimate";
import { fileDoneLog, summarizeBatch, type FileDonePayload } from "./batchOutcome";
import {
  applyProgress,
  applyFileDone,
  applyOutputCollision,
  applyOutputRenamed,
  settlePending,
  markQueued,
  isRetryable,
  resetToReady,
  restoreRetryState,
  prepareReencode,
} from "./fileEvents";
import { sourceDir, trimDir, subtitleBaseName, uniqueSubtitlePath } from "./subExtractModel";

// Réexporté : la barre d'outils et le menu contextuel l'importent d'ici.
export { isRetryable };

// ─── Journal ──────────────────────────────────────────────────────────────────

export type LogLevel = "info" | "warn" | "error" | "success";

export interface LogEntry {
  /** Identifiant stable (clé d'affichage, état replié/déplié). */
  id: number;
  msg: string;
  level: LogLevel;
  /** Détail volumineux affiché à la demande (stderr FFmpeg complet…). */
  detail?: string;
  /** Heure exacte (ms) : regroupement et infobulles du fil d'activité. */
  at?: number;
  /** Moment auquel l'entrée appartient (démarrage, un lot, entre deux lots). */
  section?: LogSection;
}

/** Moment du journal : le fil d'activité range les entrées sous ces repères. */
export interface LogSection {
  id: number;
  kind: "start" | "batch" | "idle";
  /** Début du moment (ms). */
  at: number;
}

// ─── Store encodage ───────────────────────────────────────────────────────────

function createEncodingStore() {
  let encoding           = $state(false);
  let paused             = $state(false);
  /** Pause demandée, pas encore obtenue : aucun fichier ne s'encode à cet instant (entre deux fichiers). */
  let pausePending       = $state(false);
  /** Numéro de la demande en cours : toute fin de lot l'invalide, même si un autre lot repart aussitôt. */
  let pauseRequestId     = 0;
  let progress           = $state<ProgressEvent | null>(null);
  // Bilan du dernier lot terminé : relu au démarrage (lastBatch) pour survivre à un rechargement.
  let summary            = $state<EncodeSummary | null>(loadLastBatch()?.summary ?? null);
  // Ligne de commande FFmpeg du fichier en cours d'encodage (émise par Rust).
  let currentCommand     = $state<string | null>(null);
  // `detail` : texte replié sous la ligne (ex. stderr FFmpeg complet d'un échec).
  let logs               = $state<LogEntry[]>([]);
  let logSeq             = 0;

  // Extraction sous-titres
  let extractingSubs      = $state(false);
  let subExtractProgress  = $state<SubExtractProgress | null>(null);
  let cancelExtraction    = $state(false);

  // Ordre des chemins du batch en cours (pour résoudre file_index → path)
  let encodingFilePaths = $state<string[]>([]);
  /** Fichier que le backend encode (dernier évènement de progression) ; `null` = aucun, ou pas encore annoncé. */
  let currentPath = $state<string | null>(null);
  /**
   * Jobs du lot tel qu'il est parti (choix du récapitulatif compris : rangement décoché, dossier de sortie…). Lecture
   * seule, pour l'affichage pendant le lot (destination prévue, espace disque restant) ; vidé au lot suivant.
   */
  let batchJobs = $state.raw<readonly EncodeJob[]>([]);
  /** Nettoyage du fichier annulé pendant son encodage, par source (affiché dans la synthèse). Remis à zéro à chaque lot. */
  let cancelCleanup = $state.raw<ReadonlyMap<string, CancelCleanup>>(new Map());
  function recordCleanup(p: CleanupEvent, deleted: boolean) {
    const c = cleanupFromEvent(p, deleted);
    if (c) cancelCleanup = new Map(cancelCleanup).set(c.source, c.cleanup);
  }
  let manuallyCancelled = false;
  /** Avertissements `encode-warning` du lot en cours : texte → nombre de fichiers concernés. */
  const batchWarnings = new Map<string, number>();
  const fileNameOf = (p: string) => p.split(/[\\/]/).pop() ?? p;
  /** Fin de lot : une ligne par avertissement répété, au lieu d'une par fichier. */
  function flushBatchWarnings() {
    for (const [msg, n] of batchWarnings) if (n > 1) log(`${msg} (${n} fichiers du lot)`, "warn");
    batchWarnings.clear();
  }

  // Map job_id → path — source de vérité pour la corrélation des events
  let jobIdToPath = new Map<string, string>();
  // Sens inverse de jobIdToPath — nécessaire pour traduire un drag & drop de
  // ligne (qui manipule des `path`) en job_id attendu par la commande Rust
  // `reorder_queue` (qui, elle, raisonne en job_id pour ne pas dépendre de
  // l'unicité des chemins entre deux batches successifs).
  let pathToJobId = new Map<string, string>();
  // job_id des jobs en « copie vidéo » du lot courant : un gain proche de 0 % y est
  // normal (remux, pas de réencodage) et ne doit pas passer pour un bug.
  let copyJobIds = new Set<string>();
  /** Réglages réels de chaque job du lot : la taille obtenue sert ensuite d'estimation pour ce fichier. */
  let jobEstimateSettings = new Map<string, EstimateSettings>();

  let _unlisten: UnlistenFn[] = [];

  // ─── Log ─────────────────────────────────────────────────────────────────

  // Moment en cours : le démarrage, puis chaque lot (ouvert au lancement) et l'intervalle qui le suit.
  let sectionSeq = 0;
  let section: LogSection = { id: ++sectionSeq, kind: "start", at: Date.now() };
  function openSection(kind: LogSection["kind"]) {
    section = { id: ++sectionSeq, kind, at: Date.now() };
  }

  function log(
    msg: string,
    level: LogLevel = "info",
    detail?: string,
  ) {
    const now = new Date();
    const ts = now.toLocaleTimeString("fr-FR");
    const entry: LogEntry = { id: ++logSeq, msg: `[${ts}] ${msg}`, level, at: now.getTime(), section };
    if (detail) entry.detail = detail;
    logs = [...logs, entry];
    if (logs.length > 500) logs = logs.slice(-400);
  }

  function clearLogs() { logs = []; }

  // ─── Écoute des événements Tauri ─────────────────────────────────────────

  async function listenEvents() {
    const u1 = await listen<ProgressEvent>("encode-progress", (e) => {
      progress = e.payload;
      // Par job : l'ordre de la file peut changer pendant le lot, le rang ne désigne plus alors le bon fichier.
      const path = jobIdToPath.get(e.payload.job_id ?? "") ?? encodingFilePaths[e.payload.file_index];
      if (path && path !== currentPath) inspector.followEncoding(path, currentPath === null);
      currentPath = path ?? null;
      filesStore.files = applyProgress(filesStore.files, path);
    });

    const u2 = await listen<FileDonePayload>("encode-file-done", (e) => {
      const p = e.payload;

      // Si l'annulation vient de l'UI, cancelEncoding() a déjà mis tous les
      // fichiers en "cancelled" — on ignore les events Rust qui arrivent après
      // pour éviter qu'ils écrasent ce statut avec "error".
      if (manuallyCancelled) return;

      // ── Corrélation exclusivement par job_id ─────────────────────────────
      // On retrouve le chemin exact depuis la map construite au moment du lancement.
      // Aucun risque de mismatch même si deux fichiers ont le même nom.
      const targetPath = jobIdToPath.get(p.job_id);
      if (!targetPath) {
        console.warn(`[encode-file-done] job_id inconnu : ${p.job_id}`);
        return;
      }

      const isCopy = copyJobIds.has(p.job_id);
      const used = jobEstimateSettings.get(p.job_id);
      if (used && p.status !== "error" && p.status !== "cancelled" && !isSuspect(p)) {
        // Sortie jugée trop lourde (vidéo d'origine gardée ou sortie supprimée) : c'est la taille de l'encodage qui compte.
        measuredSizes.record(targetPath, p.original_mb, used, p.size_guard?.encoded_mb ?? p.encoded_mb, "encode");
      }
      filesStore.files = applyFileDone(filesStore.files, targetPath, p, isCopy);
      // Retour au Résumé, qui montre le résultat, si le fichier est celui qu'on regarde (réglable).
      inspector.onFileFinished(targetPath);

      const line = fileDoneLog(p, isCopy);
      log(line.msg, line.level, line.detail);

      // Action sur la source (déplacée / corbeille / non faite) : une ligne de journal, à la suite
      // de la ligne du fichier. Absent = aucune action configurée → rien à dire.
      if (p.source_action) {
        const fb = sourceActionFeedback(p.source_action);
        log(fb.log, fb.level);
      }
      // Rangement en bibliothèque (rangé / non fait / impossible) : une ligne de plus. Absent = tri désactivé.
      if (p.library_sort) {
        const fb = librarySortFeedback(p.library_sort);
        log(fb.log, fb.level);
      }
    });
    const u3 = await listen<boolean>("encode-paused", (e) => {
    paused = e.payload;
    dropPauseRequest();
    if (e.payload) {
        log("Encodage mis en pause (Discord)", "info");
    } else {
        log("Encodage repris (Discord)", "info");
    }
});

    const u4 = await listen("encode-cancelled", () => {
        encoding = false;
        paused   = false;
        dropPauseRequest();
        progress = null;
        // Remettre les fichiers bloqués en "ready" pour qu'un nouveau batch
        // puisse être lancé — ce chemin était absent du handler Discord.
        filesStore.files = settlePending(filesStore.files, "ready");
        log("Encodage annulé depuis Discord", "info");
    });

    // BUG-06 : ces événements étaient émis côté Rust (services/media.rs) mais
    // n'avaient jamais de listener côté front, donc l'utilisateur n'était
    // jamais informé d'un repli audio ou d'une suppression de fichier partiel.
    const u5 = await listen<{ job_id: string; file: string; message: string }>(
      "encode-warning",
      (e) => {
        // Même avertissement pour plusieurs fichiers du lot (ex. langues audio absentes sur 200 épisodes) :
        // seul le premier est journalisé, avec son fichier ; le nombre total suit en fin de lot.
        const msg = e.payload.message;
        const n = (batchWarnings.get(msg) ?? 0) + 1;
        batchWarnings.set(msg, n);
        const name = fileNameOf(e.payload.file);
        if (n === 1) log(msg.startsWith(`${name} : `) ? msg : `${name} : ${msg}`, "warn");
      },
    );

    const u6 = await listen<CleanupEvent>(
      "partial-file-deleted",
      (e) => {
        log(`🗑 Fichier partiel supprimé : ${e.payload.name}`, "info");
        recordCleanup(e.payload, true);
      },
    );

    const u7 = await listen<CleanupEvent>(
      "partial-file-delete-failed",
      (e) => {
        log(`Échec de suppression du fichier partiel : ${e.payload.name}`, "error");
        recordCleanup(e.payload, false);
      },
    );

    const u8 = await listen<{ job_id: string; path: string; name: string; duplicate: boolean; already_exists: boolean; message: string }>(
      "output-collision",
      (e) => {
        // Sortie déjà présente : rien n'a échoué, le fichier est simplement ignoré
        // (statut « Ignoré », pas d'erreur rouge, pas de « Réessayer »).
        // Un doublon dans le lot reste une vraie erreur de configuration.
        const onlyExists = e.payload.already_exists && !e.payload.duplicate;
        if (onlyExists) {
          log(`⏭ ${e.payload.name} — ignoré : ${e.payload.message}`, "warn");
        } else {
          log(`⛔ ${e.payload.name} — ${e.payload.message}`, "error");
        }
        const targetPath = jobIdToPath.get(e.payload.job_id);
        if (targetPath) {
          filesStore.files = applyOutputCollision(filesStore.files, targetPath, onlyExists, e.payload.message);
        }
      },
    );

    const u9 = await listen<{ job_id: string; name: string; command: string }>(
      "encode-command",
      (e) => {
        currentCommand = e.payload.command;
        log(`FFmpeg › ${e.payload.name}\n${e.payload.command}`, "info");
      },
    );

    // Sortie déjà existante en mode « numéroter » : le fichier est écrit sous un autre nom.
    const u10 = await listen<{ job_id: string; from_name: string; name: string; path: string; reason?: string }>(
      "output-renamed",
      (e) => {
        const { job_id, from_name, name, reason } = e.payload;
        log(reason === "video_kept"
          ? `↳ Vidéo d'origine gardée — sortie nommée « ${name} »`
          : reason === "existing_kept" ? `↳ « ${from_name} » n'a pas pu être remplacé sans risque — sortie écrite sous « ${name} »`
          : `↳ ${from_name} existe déjà — sortie écrite sous « ${name} »`, "info");
        const targetPath = jobIdToPath.get(job_id);
        if (!targetPath) return;
        filesStore.files = applyOutputRenamed(filesStore.files, targetPath, name);
      },
    );

    _unlisten = [u1, u2, u3, u4, u5, u6, u7, u8, u9, u10];
  }

  // ─── Encodage ─────────────────────────────────────────────────────────────

  // ─── Construction d'un job (partagée : encodage réel + aperçu de commande) ──

  function buildJob(f: AppFile, id: string, outputDir: string): EncodeJob {
    return buildEncodeJob({
      file: f,
      jobId: id,
      outputDir,
      // Réglages effectifs : ceux du fichier s'il en a, sinon globaux surchargés par son préréglage.
      eff: prefs.fileSettings(f),
      subtitleCodecRules: prefs.subtitleCodecRules,
      // Tri du fichier encodé en bibliothèque : réglage global (hors préréglages), désactivé par défaut.
      libraryConfig: $state.snapshot(prefs.librarySort),
      copyName: filesStore.copyNameFor(f),
      selections: {
        audioLangs:     [...(filesStore.audioSelFor(f))],
        subLangs:       [...(filesStore.subSelFor(f))],
        audioOverrides: filesStore.audioOverrides[f.path] ?? {},
        subOverrides:   filesStore.subOverrides[f.path]   ?? {},
        regionOverrides: filesStore.regionOverrides[f.path],
        trackEdits:     filesStore.trackEdits[f.path],
      },
      global: {
        // Vérification post-encodage : réglage global (hors préréglages), désactivé par défaut.
        verify_enabled:           prefs.verifyEnabled,
        verify_duration_tol_secs: prefs.verifyDurationTolSecs,
        verify_duration_tol_pct:  prefs.verifyDurationTolPct,
        verify_check_overrides:   $state.snapshot(prefs.verifyCheckOverrides),
        // Garde-fou « sortie ≥ source » : réglage global (hors préréglages), "keep" par défaut.
        size_guard_mode:          prefs.sizeGuardMode,
        // Action sur la source après vérification OK : réglage global, "keep" par défaut. Le dossier est
        // rogné ici (pas à la saisie) ; vide = Rust retombe sur « _originals ».
        source_action:            prefs.sourceAction,
        source_move_dir:          prefs.sourceMoveDir.trim(),
        // Score de qualité (VMAF / SSIM) après encodage : réglage global, "none" par défaut.
        quality_metric:           prefs.qualityMetric,
        // Seuil sur le score (off par défaut ; 0 = défaut de la métrique) et contrôle du volume audio.
        quality_threshold_mode:   prefs.qualityThresholdMode,
        quality_threshold:        prefs.qualityThreshold,
        audio_check_enabled:      prefs.audioCheckEnabled,
        // Style des sous-titres SRT : envoyé seulement s'il est actif (absent = pistes laissées telles quelles).
        subtitle_style:           prefs.subtitleStyle.enabled ? $state.snapshot(prefs.subtitleStyle) : undefined,
      },
    });
  }

  /**
   * Jobs du lot tel qu'il partirait maintenant (mêmes fichiers que `startEncoding` : prêts, restreints à la
   * sélection d'encodage si elle est active). Sert aux contrôles avant lancement ; rien n'est lancé ni modifié.
   * `job_id` = chemin source : stable d'un appel à l'autre (pas d'identifiant aléatoire).
   */
  function previewJobs(outputDir: string, paths?: readonly string[]): EncodeJob[] {
    const ready = filesStore.files.filter((f) => f.status === "ready");
    // `paths` (optionnel) : jobs de CES fichiers seulement (inspecteur › Aperçu), sans tenir compte de la sélection d'encodage.
    if (paths) {
      const wanted = new Set(paths);
      return ready.filter((f) => wanted.has(f.path)).map((f) => buildJob(f, f.path, outputDir));
    }
    const targets =
      filesStore.encodeSelectionMode && filesStore.selectedForEncoding.size > 0
        ? ready.filter((f) => filesStore.selectedForEncoding.has(f.path))
        : ready;
    return targets.map((f) => buildJob(f, f.path, outputDir));
  }

  /** Aperçu de la commande FFmpeg d'un fichier, d'après les réglages actuels. */
  async function previewCommand(
    f: AppFile,
    outputDir: string,
  ): Promise<{ command: string; multiline: string; warning: string | null }> {
    return invoke("preview_ffmpeg_command", { job: buildJob(f, newJobId(), outputDir) });
  }

  /** Ce qui a été validé à la dernière revue : relancer un fichier annulé ne la redemande pas. */
  const reviewed = new ReviewedJobs();

  /** Renvoie `true` si un lot a réellement démarré, `false` sinon. */
  async function startEncoding(outputDir: string, opts?: { onExists?: OutputExistsPolicy; relaunch?: boolean }): Promise<boolean> {
    const files = filesStore.files;
    if (!files.length || encoding) return false;
    encoding = true;
    currentCommand = null;
    summary  = null;
    batchWarnings.clear();
    batchSummaryUi.close();   // une synthèse ouverte appartient au lot précédent
    manuallyCancelled = false;

    const readyFiles  = files.filter((f) => f.status === "ready");
    let targetFiles =
      filesStore.encodeSelectionMode && filesStore.selectedForEncoding.size > 0
        ? readyFiles.filter((f) => filesStore.selectedForEncoding.has(f.path))
        : readyFiles;

    if (targetFiles.length === 0) {
      encoding = false;
      return false;
    }

    // ── Construire les jobs avec un job_id unique par fichier ─────────────
    jobIdToPath = new Map();
    pathToJobId = new Map();
    copyJobIds  = new Set();

    const jobs: EncodeJob[] = targetFiles.map((f) => {
      const id = newJobId();
      jobIdToPath.set(id, f.path);          // enregistrement dans la map
      pathToJobId.set(f.path, id);
      const job = buildJob(f, id, outputDir);
      if (job.video_mode === "copy") copyJobIds.add(id);
      return job;
    });

    const startRecapShown = prefs.startRecapAuto;

    // Récapitulatif de lancement (tri en bibliothèque, contrôles, estimation, sort des sources) : annuler = le lot ne
    // démarre pas. Avant tout changement de statut (même principe que le préflight disque). Ses choix ne valent que
    // pour ce lot : ils sont appliqués aux jobs, jamais aux réglages enregistrés.
    // Réglage désactivé : on retrouve le comportement d'origine (seul le tableau de tri « avant le lot » peut s'ouvrir).
    // Notifications et synthèse choisies à la revue pour CE lot (absentes = réglages enregistrés).
    let extras: StartExtras = {};
    const policy = opts?.onExists ?? prefs.onOutputExists;
    const queuePaths = filesStore.files.map((f) => f.path);
    // Fichiers annulés relancés tels quels : déjà validés à la revue, ils repartent sans elle si rien ne mérite attention.
    const again = startRecapShown && opts?.relaunch ? reviewed.find(jobs, policy) : null;
    if (again && (await collectPreflight(again.jobs, policy, queuePaths).catch(() => null))?.level === "ok") {
      jobs.splice(0, jobs.length, ...again.jobs);
      extras = again.extras;
      log("Relance sans nouvelle revue : rien n'a changé depuis la précédente", "info");
    } else if (startRecapShown) {
      const sizes = new Map(targetFiles.map((f) => [f.path, f.size_mb] as const));
      // Préréglage de chaque fichier + celui que l'attribution automatique donnerait aujourd'hui (écart signalé).
      const labelOf = (id: string) => prefs.allEncodePresets().find((p) => p.id === id)?.label;
      const batchPaths = targetFiles.map((f) => f.path);
      const inBatch = new Set(batchPaths);
      const presetsNow = () => new Map(filesStore.files.filter((f) => inBatch.has(f.path)).map((f) => [
        f.path,
        describePreset(f, f.streams?.length ? prefs.autoPresetFor(f.streams, detectProfileKey(f)) : null, labelOf),
      ] as const));
      const decided = await confirmBatchStart(jobs, {
        sizes, presets: presetsNow(), livePresets: presetsNow, policy, queuePaths,
        // Pistes et paramètres d'encodage modifiés pendant la revue : relus ici (lignes en direct, puis jobs du lot).
        liveJobs: () => previewJobs(outputDir, batchPaths),
      }, log);
      if (!decided) {
        encoding = false;
        return false;
      }
      extras = decided;
      reviewed.remember(previewJobs(outputDir, batchPaths), jobs, policy, extras);
      // Le récap a pu réordonner la file ou retirer des fichiers (en place dans `jobs`) : tout ce qui suit suit `jobs`.
      const byPath = new Map(targetFiles.map((f) => [f.path, f] as const));
      targetFiles = jobs.flatMap((j) => byPath.get(j.input_path) ?? []);
      jobIdToPath = new Map(jobs.map((j) => [j.job_id, j.input_path] as const));
      pathToJobId = new Map(jobs.map((j) => [j.input_path, j.job_id] as const));
      copyJobIds  = new Set(jobs.filter((j) => j.video_mode === "copy").map((j) => j.job_id));
    } else if (!(await reviewBeforeBatch(jobs, log))) {
      encoding = false;
      return false;
    }
    jobEstimateSettings = new Map(jobs.map((j) => [j.job_id, jobSettings(j)] as const));

    // ── Espace disque : estimation d'après l'historique (sessions SQLite) ──
    // Avant tout changement de statut : si l'utilisateur renonce, la liste de fichiers reste exactement dans l'état
    // où elle était. APRÈS le tableau de tri « avant le lot » : un fichier décoché est écrit dans le dossier de sortie
    // et non dans la bibliothèque, le contrôle doit compter le bon volume.
    // Avec la revue, pas de fenêtre à part : le constat d'espace disque est l'un de ses points d'attention
    // (`collectPreflight`), recalculé en direct quand la revue change les volumes écrits, et cliquer sur « Lancer »
    // vaut « Lancer quand même ».
    if (!startRecapShown && !(await preflightDiskSpace(jobs, log))) {
      encoding = false;
      return false;
    }

    // NVENC : test de 1 s par codec au premier lot de la session (sans GPU compatible, chaque fichier échouerait). Après le
    // récapitulatif (le lot est arrêté) et avant tout changement de statut : renoncer laisse la liste intacte.
    // Avec la revue, le test a déjà tourné pendant qu'elle était ouverte : ne restent que les codecs non testés (préréglage
    // changé dans la revue) ou dont l'échec est arrivé après le clic sur « Lancer ».
    const acknowledged = new Set(extras.nvencAcknowledged ?? []);
    const nvencOk = (c: VideoCodec) => encoderTest.results[c]?.ok === true || acknowledged.has(c);
    if (!(await preflightNvenc(jobs, log, undefined, undefined, nvencOk))) {
      encoding = false;
      return false;
    }

    const totalSize = formatMb(targetFiles.reduce((s, f) => s + f.size_mb, 0));
    const selLabel  =
      filesStore.encodeSelectionMode && filesStore.selectedForEncoding.size > 0
        ? ` (sélection : ${filesStore.selectedForEncoding.size}/${readyFiles.length})`
        : "";
    openSection("batch");
    log(
      `── Démarrage de l'encodage — ${jobs.length} fichier${jobs.length > 1 ? "s" : ""}${selLabel} (${totalSize}) ──`,
      "info",
    );

    filesStore.files = markQueued(filesStore.files, new Set(targetFiles.map((f) => f.path)));
    // Sortie qui tombait sur la source : écrite sous « nom (1) » (outputPath.ts), la file montre ce nom-là.
    // En politique « numéroter », le backend choisit lui-même le premier numéro libre et l'annonce (`output-renamed`).
    const numbering = (opts?.onExists ?? prefs.onOutputExists) === "number";
    for (const j of jobs) {
      if (numbering && !j.replace_output) { j.output_path = plainOutput(j.input_path, j.output_path); continue; }
      const f = targetFiles.find((x) => x.path === j.input_path);
      const name = j.output_path.split(/[\\/]/).pop() ?? "";
      if (f && name.startsWith(`${f.output_name} (1).`)) filesStore.files = applyOutputRenamed(filesStore.files, j.input_path, name);
    }
    jobs.forEach((j, i) => {
      const name = j.input_path.split(/[\\\/]/).pop() ?? j.input_path;
      log(`  [${i + 1}/${jobs.length}] En file : ${name}`, "info");
    });

    encodingFilePaths = targetFiles.map((f) => f.path);
    currentPath = null;
    batchJobs = jobs.map((j) => ({ ...j }));
    cancelCleanup = new Map();

    try {
      summary = await invoke<EncodeSummary>("start_encoding", {
        jobs,
        // Politique « sortie déjà existante » (ignorer / écraser / numéroter).
        // (`opts.onExists` : un ré-encodage depuis le rapport doit remplacer la sortie précédente.)
        onExists: opts?.onExists ?? prefs.onOutputExists,
        // Notifications Windows / Discord de ce lot seulement (revue) ; absent = réglages enregistrés.
        notify: extras.notify ?? null,
        // Toute la file : aucune vidéo d'origine ne peut être remplacée, même hors de ce lot.
        queuePaths: filesStore.files.map((f) => f.path),
      });
      flushBatchWarnings();
      // Chemin de sortie réel de chaque fichier (posé par `encode-file-done`) : le bilan en a besoin pour son dossier.
      summary = withOutputPaths(summary, new Map(
        filesStore.files.flatMap((f) => (f.result?.output_path ? [[f.path, f.result.output_path] as [string, string]] : [])),
      ));
      await stats.recordSummary(summary, sessionVideoCodec(jobs, summary));

      const out = summarizeBatch(summary, jobs.length);
      log(out.logMsg, out.logLevel);

      // Tri en bibliothèque, fin de lot : validation « avant de déplacer » (puis déplacement) ou récapitulatif.
      // Jamais bloquant pour la suite : une erreur ici est journalisée, le lot reste terminé.
      try {
        const updates = await finishLibraryBatch(summary, jobs, log, { startRecapShown });
        if (updates.size > 0) {
          summary = patchSummary(summary, updates);
          filesStore.files = filesStore.files.map((f) => (f.result ? { ...f, result: patchResult(f.result as never, updates) as never } : f));
        }
      } catch (e) {
        log(`Rangement en bibliothèque : erreur inattendue (${e})`, "error");
      }

      // Un lot de plusieurs fichiers ouvre son bilan seul (réglable : Paramètres › Notifications) : la revue de fin de
      // lot, à la place de la file. Sinon elle reste accessible depuis le bouton « Voir le bilan » de la barre du bas.
      // Annulé à la main : la synthèse s'ouvre aussi (elle propose de relancer), sauf si un autre lot est déjà parti
      // (`encoding` est retombé à faux dès l'annulation).
      const replaced = manuallyCancelled && encoding;
      if (!replaced && jobs.length > 1 && (extras.summary ?? prefs.batchSummaryAuto)) batchSummaryUi.open();
    } catch (e) {
      log(`Erreur fatale encodage : ${e}`, "error", formatExplained(explainError(e)));
    } finally {
      openSection("idle");   // ce qui suit n'appartient plus au lot
      encoding              = false;
      paused                = false;
      dropPauseRequest();
      progress              = null;
      encodingFilePaths     = [];
      currentPath           = null;
      jobIdToPath           = new Map();   // nettoyage de la map
      pathToJobId           = new Map();
      copyJobIds            = new Set();
      filesStore.selectedForEncoding = new Set();
      filesStore.clearStateSelection();
      filesStore.encodeSelectionMode = false;
    }
    return true;
  }

  // ─── Relance des fichiers en échec ──────────────────────────────────────────

  /**
   * Fichiers à relancer : encodages en échec (les erreurs d'analyse n'ont pas
   * d'`error_msg`) et fichiers ignorés parce que leur sortie existait déjà
   * (`skip_reason`) — typiquement une fois cette sortie supprimée. Un fichier
   * passé à la main (« skip ») n'a pas de `skip_reason` et n'est pas concerné.
   */
  function failedFiles(): AppFile[] {
    return filesStore.files.filter(isRetryable);
  }

  /**
   * Remet les fichiers en échec dans la file et relance un lot avec eux seuls.
   * `onlyPaths` restreint la relance à ces fichiers (menu contextuel) ; sans lui,
   * tous les échecs sont relancés (bouton « Réessayer » de la barre d'outils).
   */
  async function retryFailed(outputDir: string, onlyPaths?: string[]): Promise<void> {
    if (encoding) return;
    const only   = onlyPaths ? new Set(onlyPaths) : null;
    const failed = failedFiles().filter((f) => !only || only.has(f.path));
    if (failed.length === 0) return;

    const saved   = new Map(
      failed.map((f) => [f.path, { status: f.status, error_msg: f.error_msg, skip_reason: f.skip_reason }] as const),
    );
    const prevSel = { mode: filesStore.encodeSelectionMode, paths: new Set(filesStore.selectedForEncoding) };

    filesStore.files = resetToReady(filesStore.files, new Set(saved.keys()));
    // startEncoding ne traite que les « ready » : on restreint le lot aux échecs.
    filesStore.encodeSelectionMode = true;
    filesStore.selectedForEncoding = new Set(saved.keys());

    const nSkipped = failed.filter((f) => f.status === "skipped").length;
    log(
      `↻ Nouvelle tentative — ${failed.length} fichier${failed.length > 1 ? "s" : ""}` +
        (nSkipped > 0 && nSkipped === failed.length ? " ignoré" + (nSkipped > 1 ? "s" : "")
         : nSkipped > 0 ? ` (dont ${nSkipped} ignoré${nSkipped > 1 ? "s" : ""})`
         : " en échec"),
      "info",
    );
    const started = await startEncoding(outputDir);
    if (started) return;

    // Lot non démarré (espace disque refusé…) : on rétablit l'état d'avant.
    filesStore.files = restoreRetryState(filesStore.files, saved);
    filesStore.encodeSelectionMode = prevSel.mode;
    filesStore.selectedForEncoding = prevSel.paths;
  }

  // ─── Lancer UN fichier seul, ou une sélection (menu clic droit / raccourci) ──

  /**
   * Encode uniquement `paths` : fichiers prêts, annulés ou passés à la main (les autres sont ignorés).
   * Ils sont remis « prêts » puis le lot est restreint à eux seuls. Si le lot ne démarre pas, l'état
   * d'avant est rétabli. Renvoie `true` si le lot a démarré.
   */
  async function encodeMany(outputDir: string, paths: string[]): Promise<boolean> {
    if (encoding) return false;
    const wanted  = new Set(paths);
    const targets = filesStore.files.filter((x) => wanted.has(x.path) && canEncodeOnly(x));
    if (targets.length === 0) return false;

    const prev = new Map(targets.map((f) => [f.path, { ...f }] as const));
    const prevSel = { mode: filesStore.encodeSelectionMode, paths: new Set(filesStore.selectedForEncoding) };
    filesStore.files = resetToReady(filesStore.files, new Set(prev.keys()));
    filesStore.encodeSelectionMode = true;
    filesStore.selectedForEncoding = new Set(prev.keys());

    const allReady = targets.every((f) => f.status === "ready");
    log(
      targets.length === 1
        ? `▶ ${allReady ? "Encodage" : "Relance"} d'un seul fichier — ${targets[0].filename}`
        : `▶ ${allReady ? "Encodage" : "Relance"} de ${targets.length} fichiers sélectionnés`,
      "info",
    );
    const started = await startEncoding(outputDir, { relaunch: targets.every((f) => f.status === "cancelled") });
    if (started) return true;

    filesStore.files = filesStore.files.map((x) => prev.get(x.path) ?? x);
    filesStore.encodeSelectionMode = prevSel.mode;
    filesStore.selectedForEncoding = prevSel.paths;
    return false;
  }

  /** Encode uniquement `path` (voir `encodeMany`). */
  function encodeOnly(outputDir: string, path: string): Promise<boolean> {
    return encodeMany(outputDir, [path]);
  }

  // ─── Ré-encodage ciblé depuis le rapport de vérification ──────────────────

  /**
   * Relance des fichiers déjà encodés avec d'autres réglages (CQ et/ou préréglage propres à ces
   * fichiers), en remplaçant leur sortie. Les réglages globaux ne sont jamais modifiés.
   * Renvoie `true` si le lot a démarré. Le refus (lot en cours, source partie…) est écrit dans le journal.
   */
  async function reencodeMany(
    outputDir: string,
    paths: readonly string[],
    opts: { crf?: number; presetId?: string | null },
  ): Promise<boolean> {
    if (encoding) return false;
    const wanted = new Set(paths);
    const done = filesStore.files.filter((x) => wanted.has(x.path) && x.result);
    const targets = done.filter((f) => reencodeBlockedReason(f.result, encoding) === null);
    if (targets.length === 0) {
      const blocked = done.length > 0 ? reencodeBlockedReason(done[0].result, encoding) : null;
      if (blocked) log(blocked, "warn");
      return false;
    }

    const crf = opts.crf === undefined ? undefined : clampCrf(opts.crf);
    if (opts.crf !== undefined && crf === null) { log("CQ invalide.", "warn"); return false; }

    const prev = new Map(targets.map((f) => [f.path, { ...f }] as const));
    const prevSel = { mode: filesStore.encodeSelectionMode, paths: new Set(filesStore.selectedForEncoding) };

    filesStore.files = filesStore.files.map((x) =>
      prev.has(x.path) ? prepareReencode(x, { crf, presetId: opts.presetId }) : x,
    );
    // Le nom de sortie dépend du préréglage (codec, conteneur) : on le recalcule avant de lancer.
    if (opts.presetId !== undefined) filesStore.refreshOutputNames();

    filesStore.encodeSelectionMode = true;
    filesStore.selectedForEncoding = new Set(prev.keys());

    log(
      `↻ Ré-encodage — ${targets.length === 1 ? targets[0].filename : `${targets.length} fichiers`}` +
        (crf !== undefined && crf !== null ? ` (CQ ${crf})` : "") +
        (opts.presetId ? " avec un autre préréglage" : ""),
      "info",
    );
    const started = await startEncoding(outputDir, { onExists: "overwrite" });
    if (started) return true;

    // Lot non démarré (espace disque refusé…) : on rétablit les fichiers tels qu'ils étaient.
    filesStore.files = filesStore.files.map((x) => prev.get(x.path) ?? x);
    filesStore.refreshOutputNames();
    filesStore.encodeSelectionMode = prevSel.mode;
    filesStore.selectedForEncoding = prevSel.paths;
    return false;
  }

  // ─── Réordonnancement de la file en cours d'encodage ───────────────────────
  //
  // Traduit le drag & drop d'une ligne "queued" (raisonnant en `path`, côté
  // UI) vers la commande Rust `reorder_queue` (qui raisonne en `job_id`, seul
  // identifiant stable côté backend — deux jobs de batches différents peuvent
  // partager un même `path` s'il a été ré-encodé). Ne touche jamais au
  // fichier en cours d'encodage : seuls les jobs encore dans `PENDING_QUEUE`
  // côté Rust peuvent être déplacés, ce que `reorder_pending_queue` garantit.
  async function reorderQueue(fromPath: string, toPath: string) {
    if (!encoding) return;
    const fromJobId = pathToJobId.get(fromPath);
    const toJobId   = pathToJobId.get(toPath);
    if (!fromJobId || !toJobId || fromJobId === toJobId) return;

    try {
      const moved = await invoke<boolean>("reorder_queue", {
        fromJobId,
        toJobId,
      });
      if (moved) {
        // Le backend a bien déplacé le job dans sa file d'attente : on
        // répercute le même déplacement côté UI pour rester synchronisé.
        filesStore.reorderFiles(fromPath, toPath);
      }
      // `moved === false` : l'un des deux jobs a déjà démarré/terminé entre
      // le drag et le drop (race bénigne) — on laisse l'affichage tel quel,
      // il se resynchronisera au prochain événement `encode-file-done`.
    } catch (e) {
      log(`Erreur réordonnancement de la file : ${e}`, "error");
    }
  }

  async function cancelEncoding() {
    manuallyCancelled = true;
    dropPauseRequest();
    // On envoie cancel_encoding directement : le backend gère lui-même le resume
    // si le process est en pause, ce qui ferme la fenêtre de race entre resume ①
    // et kill ② pendant laquelle FFmpeg pouvait encore tenir le handle du fichier.
    await invoke("cancel_encoding");
    paused   = false;
    encoding = false;
    // Marquer les fichiers encore en attente / en cours comme "cancelled" (pas "error")
    filesStore.files = settlePending(filesStore.files, "cancelled");
    log("Encodage annulé par l'utilisateur", "info");
  }

  function dropPauseRequest() {
    pauseRequestId++;
    pausePending = false;
  }

  /** Sans effet pendant la revue (rien n'est lancé). Entre deux fichiers, la demande est retenue et s'applique dès que le suivant démarre (voir pauseRequest.ts). */
  async function pauseEncoding() {
    if (!encoding || paused || pausePending || encodingFilePaths.length === 0) return;
    const id = ++pauseRequestId;
    pausePending = true;
    try {
      const outcome = await requestPause(() => invoke<boolean>("pause_encoding"), () => id === pauseRequestId && encoding && !paused);
      if (outcome === "paused") {
        paused = true;
        log("Encodage mis en pause", "info");
      }
    } catch (e) {
      log(`Impossible de mettre en pause : ${e}`, "error");
    } finally {
      if (id === pauseRequestId) pausePending = false;
    }
  }

  async function resumeEncoding() {
    if (!encoding || !paused) return;
    const ok = await invoke<boolean>("resume_encoding");
    if (ok) {
      paused = false;
      log("Encodage repris", "info");
    } else {
      log("Impossible de reprendre l'encodage", "warn");
    }
  }

  async function skipEncoding() {
    if (!encoding || paused) return;
    await invoke("skip_encoding");
    log("Fichier actuel ignoré, passage au suivant…", "info");
  }

  // ─── Extraction sous-titres ───────────────────────────────────────────────

  async function cancelSubtitleExtraction() {
    if (!extractingSubs) return;
    cancelExtraction = true;
    await invoke("cancel_subtitle_extraction");   // kill FFmpeg immédiatement
    log("Annulation de l'extraction demandée…", "info");
  }

  async function startSubtitleExtraction(outputDir: string) {
    const files      = filesStore.files;
    const readyFiles = files.filter((f) => f.status === "ready");

    // Sélection effective par fichier (choix manuel > règle de pistes > globale) : rien à faire si elle est vide partout.
    if (readyFiles.length === 0 || readyFiles.every((f) => filesStore.wantedSubsFor(f).size === 0) || extractingSubs) return;

    const targetFiles =
      filesStore.selectedForExtraction.size > 0
        ? readyFiles.filter((f) => filesStore.selectedForExtraction.has(f.path))
        : readyFiles;
    if (targetFiles.length === 0) return;

    extractingSubs     = true;
    cancelExtraction   = false;
    subExtractProgress = null;

    // Remettre le flag côté Rust à zéro AVANT de démarrer la boucle.
    // Sans ça, un CANCEL_EXTRACTION resté à true depuis une session précédente
    // ferait échouer immédiatement la première extract_subtitles.
    await invoke("reset_subtitle_extraction");

    filesStore.files = filesStore.files.map((f) => ({
      ...f,
      sub_extract_status: targetFiles.some((t) => t.path === f.path)
        ? "none"
        : f.sub_extract_status,
      sub_extract_error: targetFiles.some((t) => t.path === f.path)
        ? undefined
        : f.sub_extract_error,
    }));

    try {
      const total = targetFiles.length;
      // Chemins de sortie déjà attribués pendant ce lot (insensible à la casse :
      // le système de fichiers Windows l'est). Évite que deux pistes de même
      // langue — ou deux fichiers au nom nettoyé identique — s'écrasent.
      const usedOutputs = new Set<string>();
      for (let i = 0; i < total; i++) {
        if (cancelExtraction) {
          // Remettre tous les fichiers non encore traités à "none".
          const remaining = targetFiles.slice(i);
          filesStore.files = filesStore.files.map((f) =>
            remaining.some((t) => t.path === f.path) && f.sub_extract_status === "none"
              ? { ...f, sub_extract_status: "none" }
              : f,
          );
          log("Extraction annulée par l'utilisateur", "info");
          break;
        }

        const file = targetFiles[i];
        subExtractProgress = { file_index: i, file_total: total, file_name: file.filename, percent: 0 };

        filesStore.files = filesStore.files.map((f) =>
          f.path === file.path ? { ...f, sub_extract_status: "extracting" } : f,
        );

        try {
          const tracks = await invoke<{ index: number; language: string; codec: string }[]>(
            "list_subtitle_tracks",
            { path: file.path },
          );

          let dir = "";
          if (prefs.subExtractPathMode === "source") {
            dir = sourceDir(file.path);
          } else if (prefs.subExtractPathMode === "downloads") {
            try {
              const pathApi = await import("@tauri-apps/api/path");
              dir = await pathApi.downloadDir();
            } catch {
              dir = outputDir;
            }
          } else {
            dir = prefs.subExtractCustomPath || outputDir;
          }
          dir = trimDir(dir);

          const baseName = subtitleBaseName(file, prefs.subExtractNaming);

          const activeSubs = filesStore.wantedSubsFor(file);
          const extracted: string[] = [];

          let trackCancelled = false;
          for (const track of tracks) {
            // Vérification du flag entre chaque piste (annulation en cours de fichier).
            if (cancelExtraction) {
              trackCancelled = true;
              break;
            }
            if (!activeSubs.has(track.language)) continue;
            // Première piste : `nom.fre.srt` ; suivantes de même langue : `nom.fre.2.srt`, `nom.fre.3.srt`…
            const outputPath = uniqueSubtitlePath(usedOutputs, dir, baseName, track.language, prefs.subExtractFormat);
            try {
              await invoke("extract_subtitles", {
                sourcePath: file.path,
                trackIndex: track.index,
                outputPath,
              });
              extracted.push(track.language.toUpperCase());
            } catch (e) {
              // Si FFmpeg a été tué par cancel_subtitle_extraction, l'erreur
              // est "cancelled" — on brise la boucle proprement.
              if (String(e).includes("cancelled") || cancelExtraction) {
                trackCancelled = true;
                break;
              }
              throw e; // autre erreur : remontée vers le catch externe
            }
          }

          if (trackCancelled) {
            filesStore.files = filesStore.files.map((f) =>
              f.path === file.path ? { ...f, sub_extract_status: "none" } : f,
            );
            break; // sortie de la boucle fichiers
          }

          filesStore.files = filesStore.files.map((f) =>
            f.path === file.path ? { ...f, sub_extract_status: "done" } : f,
          );

          if (extracted.length > 0) {
            log(`Sous-titres extraits pour ${file.filename} [${extracted.join(", ")}]`, "success");
          } else {
            log(`Aucune piste correspondant à la sélection pour ${file.filename}`, "warn");
          }
        } catch (e) {
          const errMsg = String(e);
          filesStore.files = filesStore.files.map((f) =>
            f.path === file.path
              ? { ...f, sub_extract_status: "error", sub_extract_error: errMsg }
              : f,
          );
          log(`Erreur extraction pour ${file.filename} : ${errMsg}`, "error");
        }
      }

      await stats.recordExtraction(filesStore.files, expandAllLangs(filesStore.selSubs, filesStore.subLangs));
    } catch (e) {
      log(`Erreur globale lors de l'extraction : ${e}`, "error");
    } finally {
      extractingSubs     = false;
      cancelExtraction   = false;
      subExtractProgress = null;
    }
  }

  // ─── Reset ────────────────────────────────────────────────────────────────

  function clearSummary() {
    summary  = null;
    clearLastBatch();
    batchSummaryUi.close();
    progress = null;
    currentCommand = null;
  }

  // ─── Exports ──────────────────────────────────────────────────────────────

  return {
    get encoding()           { return encoding; },
    get paused()             { return paused; },
    get pausePending()       { return pausePending; },
    get progress()           { return progress; },
    get currentPath()        { return currentPath; },
    get summary()            { return summary; },
    get batchJobs()          { return batchJobs; },
    get cancelCleanup()      { return cancelCleanup; },
    get currentCommand()     { return currentCommand; },
    get logs()               { return logs; },
    get extractingSubs()     { return extractingSubs; },
    get subExtractProgress() { return subExtractProgress; },

    listenEvents,
    startEncoding,
    retryFailed,
    reencodeMany,
    encodeOnly,
    encodeMany,
    previewCommand,
    previewJobs,
    cancelEncoding,
    reorderQueue,
    pauseEncoding,
    resumeEncoding,
    skipEncoding,
    startSubtitleExtraction,
    cancelSubtitleExtraction,
    clearSummary,
    clearLogs,
    log,
  };
}

export const encodingStore = createEncodingStore();