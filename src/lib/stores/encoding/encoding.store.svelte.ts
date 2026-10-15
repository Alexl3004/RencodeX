import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { toasts } from "$lib/stores/app/toasts.svelte";
import { stats } from "../app/stats.svelte";
import type {
  ProgressEvent,
  EncodeSummary,
  SubExtractProgress,
  EncodeJob,
} from "../types";
import { formatDuration, formatMb } from "../naming";
import { prefs } from "../prefs/prefs.store.svelte";
import { filesStore } from "../files/files.store.svelte";
import { detectAudioContentKind, cloneDefaultAudioRules } from "./defaultAudio";
import { cleanedTitleOf, sourceTitleOf } from "./outputMetadata";
import { cloneTrackEdits } from "./trackEdits";
import { preflightDiskSpace } from "./diskSpace";
import { formatFailureLog } from "./errorExplain";
import { sizeGuardSkipReason } from "./sizeGuard";
import { sourceActionFeedback } from "./sourceAction";
import { batchSummaryUi } from "./batchSummaryUi.svelte";
import type { AudioCodec, SubtitleTargetCodec, AppFile, OutputExistsPolicy } from "../types";
import { clampCrf, reencodeBlockedReason } from "./reencode";
import { canEncodeOnly } from "$lib/fileTable/contextActions";

// ─── Génère un UUID v4 simple sans dépendance externe ────────────────────────

function uuid(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// ─── Journal ──────────────────────────────────────────────────────────────────

export type LogLevel = "info" | "warn" | "error" | "success";

export interface LogEntry {
  /** Identifiant stable (clé d'affichage, état replié/déplié). */
  id: number;
  msg: string;
  level: LogLevel;
  /** Détail volumineux affiché à la demande (stderr FFmpeg complet…). */
  detail?: string;
}

/**
 * Un fichier peut-il être relancé par « Réessayer » ? Échec d'encodage, ou
 * ignoré parce que la sortie existait déjà. Partagé avec la barre d'outils et le menu.
 */
export function isRetryable(f: Pick<AppFile, "status" | "error_msg" | "skip_reason">): boolean {
  return (
    (f.status === "error" && f.error_msg !== undefined) ||
    (f.status === "skipped" && f.skip_reason !== undefined)
  );
}

// ─── Store encodage ───────────────────────────────────────────────────────────

function createEncodingStore() {
  let encoding           = $state(false);
  let paused             = $state(false);
  let progress           = $state<ProgressEvent | null>(null);
  let summary            = $state<EncodeSummary | null>(null);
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
  let manuallyCancelled = false;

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

  let _unlisten: UnlistenFn[] = [];

  // ─── Log ─────────────────────────────────────────────────────────────────

  function log(
    msg: string,
    level: LogLevel = "info",
    detail?: string,
  ) {
    const ts = new Date().toLocaleTimeString("fr-FR");
    const entry: LogEntry = { id: ++logSeq, msg: `[${ts}] ${msg}`, level };
    if (detail) entry.detail = detail;
    logs = [...logs, entry];
    if (logs.length > 500) logs = logs.slice(-400);
  }

  function clearLogs() { logs = []; }

  // ─── Écoute des événements Tauri ─────────────────────────────────────────

  async function listenEvents() {
    const u1 = await listen<ProgressEvent>("encode-progress", (e) => {
      progress = e.payload;
      const activePath = encodingFilePaths[e.payload.file_index];
      filesStore.files = filesStore.files.map((f) => {
        if (f.status === "queued" || f.status === "encoding") {
          return { ...f, status: f.path === activePath ? "encoding" : "queued" };
        }
        return f;
      });
    });

    const u2 = await listen<any>("encode-file-done", (e) => {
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

      filesStore.files = filesStore.files.map((f) => {
        if (f.path !== targetPath) return f;
        const newStatus =
          p.status === "ok"        ? "done" :
          p.status === "skipped"   ? "skipped" :
          p.status === "cancelled" ? "cancelled" :
                                     "error";
        const updated = { ...f, status: newStatus } as typeof f;
        if (p.status === "ok") updated.result = p;
        // Garde le message FFmpeg sur la ligne (sinon il faut passer par les logs).
        // Défini même s'il est vide : c'est ce qui rend l'échec « rejouable ».
        updated.error_msg = newStatus === "error" ? String(p.error_msg ?? "") : undefined;
        // Garde-fou taille (mode « supprimer ») : la raison rend le fichier « rejouable »
        // (voir failedFiles) et s'affiche sur la ligne ; sinon pas de raison.
        updated.skip_reason =
          p.status === "skipped" && p.size_guard?.discarded
            ? sizeGuardSkipReason(p.size_guard)
            : undefined;
        updated.video_copy = p.status === "ok" && copyJobIds.has(p.job_id) ? true : undefined;
        return updated;
      });

      if (p.status === "ok") {
        const gain =
          p.original_mb > 0
            ? (((p.original_mb - p.encoded_mb) / p.original_mb) * 100).toFixed(1)
            : null;
        const dur = formatDuration(p.duration_secs);
        const isCopy = copyJobIds.has(p.job_id);
        // Copie vidéo : on le dit, et on n'affiche le gain que s'il est réel
        // (pistes audio/sous-titres retirées…) plutôt qu'un « gain 0.0% » trompeur.
        const gainTxt = isCopy
          ? " — copie vidéo, pas de réencodage" +
            (gain && Math.abs(Number(gain)) >= 0.05 ? `, gain ${gain}%` : "")
          : gain ? ` — gain ${gain}%` : "";
        log(
          `✓ ${p.name}` +
            gainTxt +
            ` (${formatMb(p.encoded_mb)}` +
            (dur ? `, ${dur}` : "") +
            `)`,
          "success",
        );
      } else if (p.status === "skipped") {
        log(
          p.size_guard?.discarded
            ? `↩ ${p.name} — ${sizeGuardSkipReason(p.size_guard)}`
            : `⏭ ${p.name} — ignoré`,
          "warn",
        );
      } else {
        // Une ligne de résumé ; le stderr complet reste consultable en le dépliant.
        const failure = formatFailureLog(p.name, p.error_msg);
        log(failure.msg, "error", failure.detail);
      }

      // Action sur la source (déplacée / corbeille / non faite) : une ligne de journal + un toast,
      // à la suite de la ligne du fichier. Absent = aucune action configurée → rien à dire.
      if (p.source_action) {
        const fb = sourceActionFeedback(p.source_action);
        log(fb.log, fb.level);
        if (fb.level === "success") toasts.success(fb.toast);
        else toasts.warn(fb.toast);
      }
    });
    const u3 = await listen<boolean>("encode-paused", (e) => {
    paused = e.payload;
    if (e.payload) {
        log("Encodage mis en pause (Discord)", "info");
        toasts.warn("Encodage en pause");
    } else {
        log("Encodage repris (Discord)", "info");
        toasts.success("Encodage repris");
    }
});

    const u4 = await listen("encode-cancelled", () => {
        encoding = false;
        paused   = false;
        progress = null;
        // Remettre les fichiers bloqués en "ready" pour qu'un nouveau batch
        // puisse être lancé — ce chemin était absent du handler Discord.
        filesStore.files = filesStore.files.map((f) =>
          f.status === "queued" || f.status === "encoding"
            ? { ...f, status: "ready" as const }
            : f,
        );
        log("Encodage annulé depuis Discord", "warn");
        toasts.warn("Encodage annulé via Discord");
    });

    // BUG-06 : ces événements étaient émis côté Rust (services/media.rs) mais
    // n'avaient jamais de listener côté front, donc l'utilisateur n'était
    // jamais informé d'un repli audio ou d'une suppression de fichier partiel.
    const u5 = await listen<{ job_id: string; file: string; message: string }>(
      "encode-warning",
      (e) => {
        log(`⚠ ${e.payload.message}`, "warn");
        toasts.warn(e.payload.message);
      },
    );

    const u6 = await listen<{ path: string; name: string }>(
      "partial-file-deleted",
      (e) => {
        log(`🗑 Fichier partiel supprimé : ${e.payload.name}`, "info");
      },
    );

    const u7 = await listen<{ path: string; name: string }>(
      "partial-file-delete-failed",
      (e) => {
        log(`⚠ Échec de suppression du fichier partiel : ${e.payload.name}`, "error");
        toasts.error(`Impossible de supprimer le fichier partiel : ${e.payload.name}`);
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
          toasts.warn(`${e.payload.name} : ${e.payload.message}`);
        } else {
          log(`⛔ ${e.payload.name} — ${e.payload.message}`, "error");
          toasts.error(`${e.payload.name} : ${e.payload.message}`);
        }
        const targetPath = jobIdToPath.get(e.payload.job_id);
        if (targetPath) {
          filesStore.files = filesStore.files.map((f) => {
            if (f.path !== targetPath) return f;
            return onlyExists
              ? { ...f, status: "skipped" as const, error_msg: undefined, skip_reason: "Sortie déjà existante" }
              : { ...f, status: "error" as const, error_msg: e.payload.message };
          });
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
    const u10 = await listen<{ job_id: string; from_name: string; name: string; path: string }>(
      "output-renamed",
      (e) => {
        const { job_id, from_name, name } = e.payload;
        log(`↳ ${from_name} existe déjà — sortie écrite sous « ${name} »`, "info");
        const targetPath = jobIdToPath.get(job_id);
        if (!targetPath) return;
        // Le tableau affiche le nom réellement utilisé (sans extension, comme output_name).
        const stem = name.replace(/\.[^./\\]+$/, "");
        filesStore.files = filesStore.files.map((f) =>
          f.path === targetPath ? { ...f, output_name: stem } : f,
        );
      },
    );

    _unlisten = [u1, u2, u3, u4, u5, u6, u7, u8, u9, u10];
  }

  // ─── Encodage ─────────────────────────────────────────────────────────────

  // ─── Construction d'un job (partagée : encodage réel + aperçu de commande) ──

  /** Corrections de pistes d'un fichier (copie : le job ne partage rien avec le store). */
  function trackEditsOf(path: string) {
    return cloneTrackEdits(filesStore.trackEdits[path]);
  }

  function buildJob(f: AppFile, id: string, outputDir: string): EncodeJob {
    // Réglages effectifs : globaux, surchargés par le préréglage propre au fichier.
    const eff    = prefs.settingsFor(f.preset_id);
    const outExt = eff.container === "mp4" ? ".mp4" : ".mkv";
    const dir    = outputDir.replace(/[\\\/]+$/, "");

    // Résoudre la règle audio pour chaque stream selon son codec source
    const rules = eff.audioCodecRules;
    const streamAudioRules: Record<string, { action: "copy" | "reencode"; targetCodec: AudioCodec }> = {};
    f.streams
      .filter((s) => s.codec_type === "audio")
      .forEach((s) => {
        const srcCodec = s.codec_name.toLowerCase();
        const rule = rules[srcCodec] ?? rules["__default__"] ?? { action: "reencode", targetCodec: "aac" };
        streamAudioRules[s.index.toString()] = rule;
      });

    // Résoudre la règle sous-titre pour chaque stream selon son codec source
    const subRules = prefs.subtitleCodecRules;
    const streamSubtitleRules: Record<string, { action: "copy" | "convert"; targetCodec: SubtitleTargetCodec }> = {};
    f.streams
      .filter((s) => s.codec_type === "subtitle")
      .forEach((s) => {
        const srcCodec = s.codec_name.toLowerCase();
        const rule = subRules[srcCodec] ?? subRules["__default__"] ?? { action: "copy", targetCodec: "srt" as SubtitleTargetCodec };
        streamSubtitleRules[s.index.toString()] = rule;
      });

    return {
      job_id:             id,
      input_path:         f.path,
      output_path:        `${dir}\\${f.output_name}${outExt}`,
      audio_langs:        [...(filesStore.fileSelAudio.get(f.path) ?? filesStore.selAudio)],
      sub_langs:          [...(filesStore.fileSelSubs.get(f.path)  ?? filesStore.selSubs)],
      audio_overrides:    filesStore.audioOverrides[f.path] ?? {},
      sub_overrides:      filesStore.subOverrides[f.path]   ?? {},
      streams:            f.streams,
      stream_audio_rules:    streamAudioRules,
      stream_subtitle_rules: streamSubtitleRules,
      duration_secs:      f.duration_secs,
      fps:                     f.fps ?? 25,
      crf:                     f.crf_override ?? eff.crf,   // CRF propre au fichier (ré-encodage depuis le rapport)
      preset:                  eff.preset,
      video_mode:              eff.videoMode,
      audio_bitrate:           eff.audioBitrate,
      spatial_aq:              eff.spatialAq,
      temporal_aq:             eff.temporalAq,
      aq_strength:             eff.aqStrength,
      multipass:               eff.multipass,
      container:               eff.container,
      color_primaries:         f.color_primaries ?? "",
      color_transfer:          f.color_transfer  ?? "",
      color_space:             f.color_space     ?? "",
      hdr_tag:                 f.hdr_format      ?? "",
      preserve_dv:             eff.preserveDv,
      default_sub_lang:        eff.defaultSubLang,
      media_kind:              detectAudioContentKind(f),
      default_audio:           cloneDefaultAudioRules(eff.defaultAudioRules),
      external_subs:           (f.external_subs ?? []).map((s) => ({ ...s, offset_ms: s.offset_ms ?? 0 })),
      // Métadonnées de sortie (globales, surchargées par le préréglage du fichier).
      title_mode:              eff.titleMode,
      cleaned_title:           cleanedTitleOf(f.output_name),
      encoder_tag:             eff.encoderTag,
      track_title_mode:        eff.trackTitleMode,
      chapters_mode:           eff.chaptersMode,
      metadata_mode:           eff.metadataMode,
      source_title:            sourceTitleOf(f.format_tags),
      attachments_mode:        eff.attachmentsMode,
      // Corrections manuelles du panneau « Pistes » (vides = règles automatiques seules).
      track_edits:             trackEditsOf(f.path).edits,
      audio_order:             trackEditsOf(f.path).audio_order,
      sub_order:               trackEditsOf(f.path).sub_order,
      // Vérification post-encodage : réglage global (hors préréglages), désactivé par défaut.
      verify_enabled:          prefs.verifyEnabled,
      verify_duration_tol_secs: prefs.verifyDurationTolSecs,
      verify_duration_tol_pct:  prefs.verifyDurationTolPct,
      verify_check_overrides:   $state.snapshot(prefs.verifyCheckOverrides),
      // Garde-fou « sortie ≥ source » : réglage global (hors préréglages), "off" par défaut.
      size_guard_mode:         prefs.sizeGuardMode,
      // Action sur la source après vérification OK : réglage global, "keep" par défaut. Le dossier est
      // rogné ici (pas à la saisie) ; vide = Rust retombe sur « _originals ».
      source_action:           prefs.sourceAction,
      source_move_dir:         prefs.sourceMoveDir.trim(),
      // Score de qualité (VMAF / SSIM) après encodage : réglage global, "none" par défaut.
      quality_metric:          prefs.qualityMetric,
      // Seuil sur le score (off par défaut ; 0 = défaut de la métrique) et contrôle du volume audio.
      quality_threshold_mode:  prefs.qualityThresholdMode,
      quality_threshold:       prefs.qualityThreshold,
      audio_check_enabled:     prefs.audioCheckEnabled,
    };
  }

  /** Aperçu de la commande FFmpeg d'un fichier, d'après les réglages actuels. */
  async function previewCommand(
    f: AppFile,
    outputDir: string,
  ): Promise<{ command: string; multiline: string; warning: string | null }> {
    return invoke("preview_ffmpeg_command", { job: buildJob(f, uuid(), outputDir) });
  }

  /** Renvoie `true` si un lot a réellement démarré, `false` sinon. */
  async function startEncoding(outputDir: string, opts?: { onExists?: OutputExistsPolicy }): Promise<boolean> {
    const files = filesStore.files;
    if (!files.length || encoding) return false;
    encoding = true;
    currentCommand = null;
    summary  = null;
    batchSummaryUi.close();   // une synthèse ouverte appartient au lot précédent
    manuallyCancelled = false;

    const readyFiles  = files.filter((f) => f.status === "ready");
    const targetFiles =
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
      const id = uuid();
      jobIdToPath.set(id, f.path);          // enregistrement dans la map
      pathToJobId.set(f.path, id);
      const job = buildJob(f, id, outputDir);
      if (job.video_mode === "copy") copyJobIds.add(id);
      return job;
    });

    // ── Espace disque : estimation d'après l'historique (sessions SQLite) ──
    // Avant tout changement de statut : si l'utilisateur renonce, la liste
    // de fichiers reste exactement dans l'état où elle était.
    if (!(await preflightDiskSpace(jobs, log))) {
      encoding = false;
      return false;
    }

    const totalSize = formatMb(targetFiles.reduce((s, f) => s + f.size_mb, 0));
    const selLabel  =
      filesStore.encodeSelectionMode && filesStore.selectedForEncoding.size > 0
        ? ` (sélection : ${filesStore.selectedForEncoding.size}/${readyFiles.length})`
        : "";
    log(
      `── Démarrage de l'encodage — ${jobs.length} fichier${jobs.length > 1 ? "s" : ""}${selLabel} (${totalSize}) ──`,
      "info",
    );

    filesStore.files = filesStore.files.map((f) =>
      targetFiles.some((t) => t.path === f.path) && f.status === "ready"
        ? { ...f, status: "queued" }
        : f,
    );
    jobs.forEach((j, i) => {
      const name = j.input_path.split(/[\\\/]/).pop() ?? j.input_path;
      log(`  [${i + 1}/${jobs.length}] En file : ${name}`, "info");
    });

    encodingFilePaths = targetFiles.map((f) => f.path);

    try {
      summary = await invoke<EncodeSummary>("start_encoding", {
        jobs,
        // Politique « sortie déjà existante » (ignorer / écraser / numéroter).
        // (`opts.onExists` : un ré-encodage depuis le rapport doit remplacer la sortie précédente.)
        onExists: opts?.onExists ?? prefs.onOutputExists,
      });
      await stats.recordSummary(summary);

      const ok        = summary.files.filter((f) => f.status === "ok").length;
      const errors    = summary.files.filter((f) => f.status === "error").length;
      const cancelled = summary.files.filter((f) => f.status === "cancelled").length;
      const skipped   = summary.files.filter((f) => f.status === "skipped").length;
      const gain      =
        summary.total_original_mb > 0
          ? (
              ((summary.total_original_mb - summary.total_encoded_mb) /
                summary.total_original_mb) *
              100
            ).toFixed(1)
          : null;
      const savedMb = summary.total_original_mb - summary.total_encoded_mb;
      const dur     = formatDuration(summary.total_secs);

      log(
        `── Encodage terminé — ${ok}/${jobs.length} réussi${ok > 1 ? "s" : ""}` +
          (errors    > 0 ? `, ${errors} erreur${errors > 1 ? "s" : ""}`          : "") +
          (cancelled > 0 ? `, ${cancelled} annulé${cancelled > 1 ? "s" : ""}`   : "") +
          (skipped   > 0 ? `, ${skipped} ignoré${skipped > 1 ? "s" : ""}`       : "") +
          (gain ? ` — gain global ${gain}%` : "") +
          (dur  ? ` — durée ${dur}` : "") +
          ` ──`,
        errors > 0 && ok === 0 ? "error" : ok === 0 && skipped > 0 ? "warn" : "success",
      );

      if (!manuallyCancelled) {
        // Les toasts proposent d'ouvrir la synthèse de lot (elle reste aussi accessible depuis le footer).
        const recap = { label: "Récapitulatif", onClick: () => batchSummaryUi.open() };
        if (errors > 0 && ok === 0)
          toasts.error(`Batch échoué — ${errors}/${jobs.length} erreurs`, { action: recap });
        else if (errors > 0 || cancelled > 0 || skipped > 0)
          toasts.warn(
            `${ok}/${jobs.length} réussis` +
              (gain ? ` · −${gain}%` : "") +
              (errors > 0 ? ` · ${errors} erreur${errors > 1 ? "s" : ""}` : "") +
              (skipped > 0 ? ` · ${skipped} ignoré${skipped > 1 ? "s" : ""}` : ""),
            { action: recap },
          );
        else
          toasts.success(
            `${ok} fichier${ok > 1 ? "s" : ""} encodé${ok > 1 ? "s" : ""}` +
              (gain ? ` · −${gain}% (${formatMb(savedMb)})` : "") +
              (dur  ? ` · ${dur}` : ""),
            { action: recap },
          );
        // Un lot de plusieurs fichiers ouvre la synthèse seul (réglable : Paramètres › Notifications) ;
        // un fichier isolé garde le simple toast.
        if (jobs.length > 1 && prefs.batchSummaryAuto) batchSummaryUi.open();
      }
    } catch (e) {
      log(`Erreur fatale encodage : ${e}`, "error");
      toasts.fail(e, { title: "Encodage interrompu" });
    } finally {
      encoding              = false;
      paused                = false;
      progress              = null;
      encodingFilePaths     = [];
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

    filesStore.files = filesStore.files.map((f) =>
      saved.has(f.path)
        ? { ...f, status: "ready" as const, error_msg: undefined, skip_reason: undefined }
        : f,
    );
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
    filesStore.files = filesStore.files.map((f) => {
      const prev = saved.get(f.path);
      return prev && f.status === "ready"
        ? { ...f, status: prev.status, error_msg: prev.error_msg, skip_reason: prev.skip_reason }
        : f;
    });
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
    filesStore.files = filesStore.files.map((x) =>
      prev.has(x.path) ? { ...x, status: "ready" as const, error_msg: undefined, skip_reason: undefined } : x,
    );
    filesStore.encodeSelectionMode = true;
    filesStore.selectedForEncoding = new Set(prev.keys());

    const allReady = targets.every((f) => f.status === "ready");
    log(
      targets.length === 1
        ? `▶ ${allReady ? "Encodage" : "Relance"} d'un seul fichier — ${targets[0].filename}`
        : `▶ ${allReady ? "Encodage" : "Relance"} de ${targets.length} fichiers sélectionnés`,
      "info",
    );
    const started = await startEncoding(outputDir);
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
   * Relance UN fichier déjà encodé avec d'autres réglages (CRF et/ou préréglage propres à ce
   * fichier), en remplaçant sa sortie. Les réglages globaux ne sont jamais modifiés.
   * Renvoie `true` si le lot a démarré. Le refus (lot en cours, source partie…) est signalé par toast.
   */
  async function reencodeFile(
    outputDir: string,
    path: string,
    opts: { crf?: number; presetId?: string | null },
  ): Promise<boolean> {
    if (encoding) return false;
    const f = filesStore.files.find((x) => x.path === path);
    if (!f || !f.result) return false;
    const blocked = reencodeBlockedReason(f.result, encoding);
    if (blocked) { toasts.warn(blocked); return false; }

    const crf = opts.crf === undefined ? undefined : clampCrf(opts.crf);
    if (opts.crf !== undefined && crf === null) { toasts.warn("CRF invalide."); return false; }

    const prev = { ...f };
    const prevSel = { mode: filesStore.encodeSelectionMode, paths: new Set(filesStore.selectedForEncoding) };

    filesStore.files = filesStore.files.map((x) => {
      if (x.path !== path) return x;
      const { result: _r, error_msg: _e, skip_reason: _s, ...rest } = x;
      const next: AppFile = { ...rest, status: "ready" };
      if (crf !== undefined && crf !== null) next.crf_override = crf;
      // Autre préréglage : choix manuel → le fichier sort du pilotage automatique (comme setFilePreset).
      if (opts.presetId !== undefined) {
        delete next.preset_auto;
        if (opts.presetId) next.preset_id = opts.presetId; else delete next.preset_id;
      }
      return next;
    });
    // Le nom de sortie dépend du préréglage (codec, conteneur) : on le recalcule avant de lancer.
    if (opts.presetId !== undefined) filesStore.refreshOutputNames();

    filesStore.encodeSelectionMode = true;
    filesStore.selectedForEncoding = new Set([path]);

    log(
      `↻ Ré-encodage — ${f.filename}` +
        (crf !== undefined && crf !== null ? ` (CRF ${crf})` : "") +
        (opts.presetId ? " avec un autre préréglage" : ""),
      "info",
    );
    const started = await startEncoding(outputDir, { onExists: "overwrite" });
    if (started) return true;

    // Lot non démarré (espace disque refusé…) : on rétablit le fichier tel qu'il était.
    filesStore.files = filesStore.files.map((x) => (x.path === path ? prev : x));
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
    // On envoie cancel_encoding directement : le backend gère lui-même le resume
    // si le process est en pause, ce qui ferme la fenêtre de race entre resume ①
    // et kill ② pendant laquelle FFmpeg pouvait encore tenir le handle du fichier.
    await invoke("cancel_encoding");
    paused   = false;
    encoding = false;
    // Marquer les fichiers encore en attente / en cours comme "cancelled" (pas "error")
    filesStore.files = filesStore.files.map((f) =>
      f.status === "queued" || f.status === "encoding"
        ? { ...f, status: "cancelled" as const }
        : f,
    );
    log("Encodage annulé par l'utilisateur", "warn");
    toasts.warn("Encodage annulé");
  }

  async function pauseEncoding() {
    if (!encoding || paused) return;
    const ok = await invoke<boolean>("pause_encoding");
    if (ok) {
      paused = true;
      log("Encodage mis en pause", "info");
      toasts.warn("Encodage en pause");
    } else {
      log("Impossible de mettre en pause (process introuvable ?)", "warn");
    }
  }

  async function resumeEncoding() {
    if (!encoding || !paused) return;
    const ok = await invoke<boolean>("resume_encoding");
    if (ok) {
      paused = false;
      log("Encodage repris", "info");
      toasts.success("Encodage repris");
    } else {
      log("Impossible de reprendre l'encodage", "warn");
    }
  }

  async function skipEncoding() {
    if (!encoding || paused) return;
    await invoke("skip_encoding");
    log("Fichier actuel ignoré, passage au suivant…", "info");
    toasts.warn("Fichier ignoré");
  }

  // ─── Extraction sous-titres ───────────────────────────────────────────────

  async function cancelSubtitleExtraction() {
    if (!extractingSubs) return;
    cancelExtraction = true;
    await invoke("cancel_subtitle_extraction");   // kill FFmpeg immédiatement
    log("Annulation de l'extraction demandée…", "warn");
  }

  async function startSubtitleExtraction(outputDir: string) {
    const files      = filesStore.files;
    const selSubs    = filesStore.selSubs;
    const readyFiles = files.filter((f) => f.status === "ready");

    if (readyFiles.length === 0 || selSubs.size === 0 || extractingSubs) return;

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
          log("Extraction annulée par l'utilisateur", "warn");
          toasts.warn("Extraction annulée");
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
            dir = file.path.split(/[\\\/]/).slice(0, -1).join("\\");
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
          dir = dir.replace(/[\\\/]+$/, "");

          let baseName = "";
          if (prefs.subExtractNaming === "source") {
            baseName =
              file.path.split(/[\\\/]/).pop()?.replace(/\.[^.]+$/, "") ?? "subtitles";
          } else {
            baseName =
              file.cleaned?.title
                ? `${file.cleaned.title} ${file.cleaned.season_episode} ${file.cleaned.source}`
                    .replace(/\s+/g, " ")
                    .trim()
                : file.path.split(/[\\\/]/).pop()?.replace(/\.[^.]+$/, "") ?? "subtitles";
          }

          const activeSubs = filesStore.fileSelSubs.get(file.path) ?? selSubs;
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
            let outputPath = `${dir}\\${baseName}.${track.language}.${prefs.subExtractFormat}`;
            for (let n = 2; usedOutputs.has(outputPath.toLowerCase()); n++) {
              outputPath = `${dir}\\${baseName}.${track.language}.${n}.${prefs.subExtractFormat}`;
            }
            usedOutputs.add(outputPath.toLowerCase());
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
            toasts.success(
              `${extracted.join(", ")} · ${prefs.subExtractFormat.toUpperCase()} extrait${extracted.length > 1 ? "s" : ""}`,
              { title: file.output_name },
            );
          } else {
            toasts.warn("Aucune piste correspondant à la sélection", { title: file.output_name });
          }
          log(`Sous-titres extraits pour ${file.filename} [${extracted.join(", ")}]`, "success");
        } catch (e) {
          const errMsg = String(e);
          filesStore.files = filesStore.files.map((f) =>
            f.path === file.path
              ? { ...f, sub_extract_status: "error", sub_extract_error: errMsg }
              : f,
          );
          toasts.fail(errMsg, { title: `Extraction impossible — ${file.output_name}` });
          log(`Erreur extraction pour ${file.filename} : ${errMsg}`, "error");
        }
      }

      await stats.recordExtraction(filesStore.files, selSubs);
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
    batchSummaryUi.close();
    progress = null;
    currentCommand = null;
  }

  // ─── Exports ──────────────────────────────────────────────────────────────

  return {
    get encoding()           { return encoding; },
    get paused()             { return paused; },
    get progress()           { return progress; },
    get summary()            { return summary; },
    get currentCommand()     { return currentCommand; },
    get logs()               { return logs; },
    get extractingSubs()     { return extractingSubs; },
    get subExtractProgress() { return subExtractProgress; },

    listenEvents,
    startEncoding,
    retryFailed,
    reencodeFile,
    encodeOnly,
    encodeMany,
    previewCommand,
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