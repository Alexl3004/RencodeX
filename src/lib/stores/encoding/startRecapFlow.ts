// startRecapFlow.ts — récapitulatif de début de lot (Tauri + store d'UI). La logique pure est dans startRecap.ts.
//
//   confirmBatchStart : au lancement. Réunit tri en bibliothèque, contrôles avant
//                       encodage, estimation et sort des sources. `false` = lot annulé ; sinon les choix sont déjà
//                       appliqués aux jobs (pour CE lot seulement : aucun réglage enregistré n'est modifié). Les jobs sont
//                       aussi réordonnés / retirés EN PLACE si l'utilisateur a changé la file : l'appelant relit `jobs`.

import { invoke } from "@tauri-apps/api/core";
import type { EncodeJob, LibraryPreview, OutputExistsPolicy, VideoCodec } from "../types";
import type { LogFn } from "./diskSpace";
import { describeBatchEstimate, estimateBatch, fetchDiskReport, type BatchEstimateView } from "./diskSpace";
import { baseName, beforeRows, type ReviewRow } from "./libraryReview";
import { collectPreflightWithCollisions } from "./preflightCheck";
import { testNvencDuringReview } from "./nvencPreflight";
import { diskItems, type PreflightItem, type PreflightReport } from "./preflight";
import {
  applyStartDecision, buildStartRows, describeBatchOptions, plural, refreshTrackFields, summarizeTracks, type BatchNotifyChoice,
  type PresetInfo, type StartRecapRow, type TrackSummary,
} from "./startRecap";
import { startRecapUi, type DiskChoices } from "./startRecapUi.svelte";

export interface StartRecapContext {
  /** Taille de chaque source en Mo (clé = chemin source). */
  sizes: ReadonlyMap<string, number>;
  /** Politique « sortie déjà existante » appliquée au lot. */
  policy: OutputExistsPolicy;
  /** Préréglage de chaque fichier (clé = chemin source) ; absent = colonne non renseignée. */
  presets?: ReadonlyMap<string, PresetInfo>;
  /**
   * Jobs des mêmes fichiers d'après l'état ACTUEL (pistes comprises). La revue reste ouverte pendant qu'on modifie
   * les pistes dans l'inspecteur : la colonne « Pistes » s'en sert en direct, et les jobs du lot en reprennent les
   * pistes à la validation. Absent = pistes figées à l'ouverture.
   */
  liveJobs?: () => EncodeJob[];
}

/** Pistes de chaque fichier d'après l'état actuel ; vide si l'aperçu échoue (la revue garde alors sa photo). */
function liveTracksOf(liveJobs: () => EncodeJob[]): ReadonlyMap<string, TrackSummary> {
  try { return new Map(liveJobs().map((j) => [j.input_path, summarizeTracks(j)] as const)); } catch { return new Map(); }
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
): Promise<{ report: PreflightReport; collisionsFor: (p: OutputExistsPolicy) => PreflightItem[] } | null> {
  try { return await collectPreflightWithCollisions(jobs, policy); } catch { return null; }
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
    })));
    return est ? describeBatchEstimate(est) : null;
  } catch { return null; }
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
  const copy: EncodeJob[] = JSON.parse(JSON.stringify(jobs));
  applyStartDecision(copy, rows, { ...choices, sources: new Map() });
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
    safePreflight(jobs, ctx.policy),
    safeEstimate(jobs, ctx.sizes),
  ]);

  // Seuls les jobs en réglage « valider avant le lot » peuvent décocher leur rangement ici ; les autres l'affichent.
  const editable = new Set(jobs.filter((j) => j.library_sort.config.review === "before").map((j) => j.input_path));
  const rows = buildStartRows(jobs, library, ctx.sizes, editable, ctx.presets);

  const asked = startRecapUi.ask({
    rows,
    options: describeBatchOptions(jobs, ctx.policy),
    preflight: preflight?.report ?? null,
    collisionsFor: preflight?.collisionsFor,
    estimate,
    moveDir: jobs[0].source_move_dir,
    liveTracks: ctx.liveJobs ? () => liveTracksOf(ctx.liveJobs!) : undefined,
    diskFor: (choices) => diskItemsFor(jobs, rows, choices),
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

  // Pistes modifiées pendant la revue : le lot part avec ce qui est affiché, pas avec la photo prise à l'ouverture.
  if (ctx.liveJobs) {
    try {
      const n = refreshTrackFields(jobs, ctx.liveJobs());
      if (n > 0) log(`🎚 Pistes mises à jour pour ${n} ${plural(n, "fichier")} (modifiées pendant le récapitulatif)`, "info");
    } catch { /* aperçu impossible : les pistes restent celles de l'ouverture */ }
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
