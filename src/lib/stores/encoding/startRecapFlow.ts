// startRecapFlow.ts — récapitulatif de début de lot (Tauri + store d'UI). La logique pure est dans startRecap.ts.
//
//   confirmBatchStart : au lancement. Réunit tri en bibliothèque, contrôles avant
//                       encodage, estimation et sort des sources. `false` = lot annulé ; sinon les choix sont déjà
//                       appliqués aux jobs (pour CE lot seulement : aucun réglage enregistré n'est modifié). Les jobs sont
//                       aussi réordonnés / retirés EN PLACE si l'utilisateur a changé la file : l'appelant relit `jobs`.

import { invoke } from "@tauri-apps/api/core";
import type { EncodeJob, LibraryPreview, OutputExistsPolicy, VideoCodec } from "../types";
import type { LogFn } from "./diskSpace";
import { measuredSizes } from "./measuredSizes.svelte";
import { jobSettings } from "#lib/fileTable/outputEstimate";
import { describeBatchEstimate, estimateBatch, fetchDiskReport, type BatchEstimateView } from "./diskSpace";
import { baseName, beforeRows, dirName, type ReviewRow } from "./libraryReview";
import { collectPreflightWithCollisions } from "./preflightCheck";
import { testNvencDuringReview } from "./nvencPreflight";
import { diskItems, type PreflightItem, type PreflightReport } from "./preflight";
import {
  applyStartDecision, buildStartRows, describeBatchOptions, describeJob, encodeKey, plural, refreshEncodeFields, refreshTrackFields, summarizeTracks, type BatchNotifyChoice,
  type PresetInfo, type StartRecapRow, type TrackSummary,
} from "./startRecap";
import { startRecapUi, type DiskChoices, type LiveEncode } from "./startRecapUi.svelte";

export interface StartRecapContext {
  /** Taille de chaque source en Mo (clé = chemin source). */
  sizes: ReadonlyMap<string, number>;
  /** Politique « sortie déjà existante » appliquée au lot. */
  policy: OutputExistsPolicy;
  /** Toute la file, même hors du lot : aucune de ces vidéos ne peut être remplacée par une sortie. */
  queuePaths?: readonly string[];
  /** Préréglage de chaque fichier (clé = chemin source) ; absent = colonne non renseignée. */
  presets?: ReadonlyMap<string, PresetInfo>;
  /** Même chose d'après l'état actuel (paramètres modifiés pendant la revue). */
  livePresets?: () => ReadonlyMap<string, PresetInfo>;
  /**
   * Jobs des mêmes fichiers d'après l'état ACTUEL. La revue reste ouverte pendant qu'on modifie les pistes (inspecteur)
   * ou les paramètres d'encodage : ses lignes s'en servent en direct, et les jobs du lot reprennent ces choix à la
   * validation. Absent = lignes figées à l'ouverture.
   */
  liveJobs?: () => EncodeJob[];
}

/** Pistes de chaque fichier d'après l'état actuel ; vide si l'aperçu échoue (la revue garde alors sa photo). */
function liveTracksOf(liveJobs: () => EncodeJob[]): ReadonlyMap<string, TrackSummary> {
  try { return new Map(liveJobs().map((j) => [j.input_path, summarizeTracks(j)] as const)); } catch { return new Map(); }
}

/** Paramètres d'encodage de chaque fichier d'après l'état actuel ; vide si l'aperçu échoue. */
function liveEncodeOf(ctx: StartRecapContext): ReadonlyMap<string, LiveEncode> {
  try {
    const presets = ctx.livePresets?.();
    return new Map(ctx.liveJobs!().map((j) => [j.input_path, {
      key: encodeKey(j), detail: describeJob(j), outputName: baseName(j.output_path), outputDir: dirName(j.output_path),
      libraryDir: j.library_sort?.file_mode === "custom" ? j.library_sort.custom_dir : null, preset: presets?.get(j.input_path) ?? null,
    }] as const));
  } catch { return new Map(); }
}

/** Copie des jobs du lot, à jour des paramètres modifiés pendant la revue (les jobs eux-mêmes ne sont pas touchés). */
function currentJobs(jobs: readonly EncodeJob[], ctx: StartRecapContext): EncodeJob[] {
  const copy: EncodeJob[] = JSON.parse(JSON.stringify(jobs));
  try { if (ctx.liveJobs) refreshEncodeFields(copy, ctx.liveJobs()); } catch { /* aperçu impossible : jobs d'ouverture */ }
  return copy;
}

/** Le tri est-il susceptible de toucher ce job ? (réglage global actif, ou dossier imposé pour ce fichier) */
function mayBeSorted(j: EncodeJob): boolean {
  const ls = j.library_sort;
  return ls.file_mode === "custom" || (ls.file_mode !== "off" && ls.config.enabled);
}

/** Lignes « fichier → destination » ; vide si le tri ne concerne personne ou si l'aperçu échoue (dit dans le journal). */
async function libraryRows(jobs: EncodeJob[], log: LogFn): Promise<Map<string, ReviewRow>> {
  const candidates = jobs.filter(mayBeSorted);
  if (!candidates.length) return new Map();
  try {
    const entries = await Promise.all(candidates.map(async (job) => ({
      job,
      preview: await invoke<LibraryPreview>("preview_library_path", { job: job.library_sort, fileName: baseName(job.output_path) }),
    })));
    return new Map(beforeRows(entries).map((r) => [r.key, r]));
  } catch (e) {
    // Aperçu impossible : ne pas bloquer le lot, mais le dire (le tri se fera selon les réglages).
    log(`Aperçu du tri en bibliothèque impossible (${e}) — le récapitulatif s'ouvre sans destinations`, "warn");
    return new Map();
  }
}

async function safePreflight(
  jobs: EncodeJob[],
  policy: OutputExistsPolicy,
  queuePaths?: readonly string[],
): Promise<{ report: PreflightReport; collisionsFor: (p: OutputExistsPolicy) => PreflightItem[] } | null> {
  try { return await collectPreflightWithCollisions(jobs, policy, queuePaths); } catch { return null; }
}

async function safeEstimate(jobs: EncodeJob[], sizes: ReadonlyMap<string, number>): Promise<BatchEstimateView | null> {
  try {
    const est = await estimateBatch(jobs.map((j) => ({
      size_mb: sizes.get(j.input_path) ?? 0,
      video_mode: j.video_mode,
      crf: j.crf,
      preset: j.preset,
      video_codec: j.video_codec,
      duration_secs: j.duration_secs,
      source_compact: j.source_compact === true,
      measured_mb: measuredSizes.find(j.input_path, sizes.get(j.input_path) ?? 0, jobSettings(j))?.outMb ?? null,
    })));
    return est ? describeBatchEstimate(est) : null;
  } catch { return null; }
}

/** Copie des jobs avec les choix en cours de la revue (mêmes règles que la validation). */
function withChoices(jobs: readonly EncodeJob[], rows: readonly StartRecapRow[], choices: DiskChoices): EncodeJob[] {
  const copy: EncodeJob[] = JSON.parse(JSON.stringify(jobs));
  applyStartDecision(copy, rows, { ...choices, sources: new Map() });
  return copy;
}

/**
 * Constats d'espace disque pour les choix en cours de la revue : les choix sont appliqués à une COPIE des jobs (mêmes
 * règles que la validation, `applyStartDecision`), puis le contrôle est refait. Les jobs du lot ne sont pas touchés.
 * `null` = contrôle impossible.
 */
export async function diskItemsFor(
  jobs: readonly EncodeJob[],
  rows: readonly StartRecapRow[],
  choices: DiskChoices,
): Promise<PreflightItem[] | null> {
  const copy = withChoices(jobs, rows, choices);
  if (copy.length === 0) return [];
  const report = await fetchDiskReport(copy);
  return report ? diskItems(report) : null;
}

/** Choix de la revue qui ne vivent pas dans les jobs : notifications et synthèse de CE lot (absents = réglages). */
export interface StartExtras {
  notify?: BatchNotifyChoice;
  summary?: boolean;
  /**
   * Codecs NVENC dont l'échec du test était affiché dans la revue AVANT le clic sur « Lancer » : l'utilisateur a lancé
   * en connaissance de cause, le test d'après la revue ne redemande pas pour eux.
   */
  nvencAcknowledged?: VideoCodec[];
}

/** Récapitulatif avant le lot. Renvoie `null` si l'utilisateur annule (aucun job n'est alors modifié). */
export async function confirmBatchStart(jobs: EncodeJob[], ctx: StartRecapContext, log: LogFn): Promise<StartExtras | null> {
  if (jobs.length === 0) return {};

  const [library, preflight, estimate] = await Promise.all([
    libraryRows(jobs, log),
    safePreflight(jobs, ctx.policy, ctx.queuePaths),
    safeEstimate(jobs, ctx.sizes),
  ]);

  // Seuls les jobs en réglage « valider avant le lot » peuvent décocher leur rangement ici ; les autres l'affichent.
  const editable = new Set(jobs.filter((j) => j.library_sort.config.review === "before").map((j) => j.input_path));
  const rows = buildStartRows(jobs, library, ctx.sizes, editable, ctx.presets);

  /** Rangement recalculé après un changement de destination, de nom ou de préréglage : les lignes le suivent. */
  const refreshLibrary = async (now: EncodeJob[]) => {
    const fresh = await libraryRows(now, log);
    for (const r of rows) r.library = fresh.get(r.key) ?? null;
    return fresh;
  };

  const asked = startRecapUi.ask({
    rows,
    options: describeBatchOptions(jobs, ctx.policy),
    preflight: preflight?.report ?? null,
    collisionsFor: preflight?.collisionsFor,
    estimate,
    moveDir: jobs[0].source_move_dir,
    liveTracks: ctx.liveJobs ? () => liveTracksOf(ctx.liveJobs!) : undefined,
    liveEncode: ctx.liveJobs ? () => liveEncodeOf(ctx) : undefined,
    recheck: async (policy, choices) => {
      const now = currentJobs(jobs, ctx);
      const chosen = choices ? withChoices(now, rows, choices) : now;
      const [p, e, lib] = await Promise.all([safePreflight(chosen, policy, ctx.queuePaths), safeEstimate(now, ctx.sizes), refreshLibrary(now)]);
      return { items: p?.report.items ?? null, collisionsFor: p?.collisionsFor, estimate: e, library: lib };
    },
    diskFor: (choices) => diskItemsFor(currentJobs(jobs, ctx), rows, choices),
    outputsFor: (choices, policy) => safePreflight(withChoices(currentJobs(jobs, ctx), rows, choices), policy, ctx.queuePaths),
  });
  // Test de la carte graphique lancé dès l'ouverture : son résultat arrive dans les points d'attention de la revue.
  let decided = false;
  const acknowledged = new Set<VideoCodec>();
  const gpu = testNvencDuringReview(jobs, log, (item, failed) => {
    if (!decided) for (const c of failed) acknowledged.add(c);
    startRecapUi.setPreflightItem("nvenc", item);
  }).catch(() => [] as VideoCodec[]);
  const decision = await asked;
  decided = true;
  // « Lancer » cliqué avant la fin du test : on l'attend (environ 1 s), pour ne pas lancer un second test en parallèle.
  await gpu;
  if (decision === null) {
    log("Lot annulé au récapitulatif de lancement", "info");
    return null;
  }

  // Pistes et réglages modifiés pendant la revue : le lot part avec ce qui est affiché, pas avec la photo prise à l'ouverture.
  if (ctx.liveJobs) {
    try {
      const fresh = ctx.liveJobs();
      const encoded = refreshEncodeFields(jobs, fresh);
      if (encoded > 0) {
        await refreshLibrary(jobs);   // « Lancer » a pu devancer le dernier contrôle
        log(`Réglages mis à jour pour ${encoded} ${plural(encoded, "fichier")} (modifiés pendant le récapitulatif)`, "info");
      }
      const n = refreshTrackFields(jobs, fresh);
      if (n > 0) log(`🎚 Pistes mises à jour pour ${n} ${plural(n, "fichier")} (modifiées pendant le récapitulatif)`, "info");
    } catch { /* aperçu impossible : pistes et paramètres restent ceux de l'ouverture */ }
  }

  const done = applyStartDecision(jobs, rows, decision);
  if (jobs.length === 0) {
    log("Aucun fichier dans le lot : rien à encoder", "info");
    return null;
  }
  if (done.batchExcluded > 0) {
    const n = done.batchExcluded;
    log(`➖ ${n} ${plural(n, "fichier retiré", "fichiers retirés")} de ce lot (non encodé${n > 1 ? "s" : ""}, reste dans la liste)`, "info");
  }
  if (done.reordered) log("↕ Ordre de la file modifié au récapitulatif", "info");
  if (done.outputDirChanged > 0 && decision.outputDir) {
    const n = done.outputDirChanged;
    log(`📁 Dossier de sortie de ce lot : ${decision.outputDir} (${n} ${plural(n, "fichier")})`, "info");
  }
  if (done.libraryExcluded > 0) {
    const n = done.libraryExcluded;
    log(`🗂 ${n} ${plural(n, "fichier exclu", "fichiers exclus")} du tri pour ce lot (reste dans le dossier de sortie)`, "info");
  }
  if (done.sourceOverridden > 0) {
    const n = done.sourceOverridden;
    log(`🧹 Sort de la source modifié pour ${n} ${plural(n, "fichier")} (ce lot seulement, appliqué si la vérification est OK)`, "info");
  }
  if (done.verifyForced > 0) {
    const n = done.verifyForced;
    log(`✔ Vérification activée pour ${n} ${plural(n, "fichier")} afin de pouvoir traiter la source`, "info");
  }
  return { notify: decision.notify, summary: decision.summary, nvencAcknowledged: [...acknowledged] };
}
