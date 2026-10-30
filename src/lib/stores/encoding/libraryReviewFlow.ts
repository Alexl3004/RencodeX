// libraryReviewFlow.ts — enchaînement de la validation du tri en bibliothèque autour d'un lot (Tauri + store d'UI).
// La logique pure (lignes, exclusion, rangements à exécuter) est dans libraryReview.ts ; ici seulement les appels.
//
//   reviewBeforeBatch  : au lancement, réglage « before ». Renvoie `false` = lot annulé.
//   finishLibraryBatch : en fin de lot. « after » : valide puis déplace ; « off » : récapitulatif ; « before » : rien.

import { invoke } from "@tauri-apps/api/core";
import type { EncodeJob, EncodeSummary, LibraryPreview, LibrarySortResult } from "../types";
import type { LogLevel } from "./encoding.store.svelte";
import { baseName, afterRows, beforeRows, excludeUnchecked, leftInPlace, movesFor, recapRows } from "./libraryReview";
import { librarySortFeedback } from "./librarySort";
import { libraryReviewUi } from "./libraryReviewUi.svelte";

type LogFn = (msg: string, level?: LogLevel) => void;

/** Le tri est-il susceptible de toucher ce job ? (réglage global actif, ou dossier imposé pour ce fichier) */
function mayBeSorted(j: EncodeJob): boolean {
  const ls = j.library_sort;
  return ls.file_mode === "custom" || (ls.file_mode !== "off" && ls.config.enabled);
}

/** Validation au lancement. Les cases décochées sont exclues du tri pour CE lot ; `false` = l'utilisateur annule le lot. */
export async function reviewBeforeBatch(jobs: EncodeJob[], log: LogFn): Promise<boolean> {
  const candidates = jobs.filter(mayBeSorted);
  if (!candidates.length) return true;

  let entries;
  try {
    entries = await Promise.all(candidates.map(async (job) => ({
      job,
      preview: await invoke<LibraryPreview>("preview_library_path", { job: job.library_sort, fileName: baseName(job.output_path) }),
    })));
  } catch (e) {
    // Aperçu impossible : ne pas bloquer le lot, mais le dire (le tri se fera selon les réglages).
    log(`Aperçu du tri en bibliothèque impossible (${e}) — le lot démarre sans validation`, "warn");
    return true;
  }

  const rows = beforeRows(entries);
  if (!rows.length) return true;

  const kept = await libraryReviewUi.ask("before", rows);
  if (kept === null) {
    log("Lot annulé à la validation du tri en bibliothèque", "info");
    return false;
  }
  const n = excludeUnchecked(jobs, rows, new Set(kept));
  if (n > 0) log(`🗂 ${n} fichier${n > 1 ? "s" : ""} exclu${n > 1 ? "s" : ""} du tri pour ce lot (reste dans le dossier de sortie)`, "info");
  return true;
}

/**
 * Fin de lot. Renvoie les résultats de tri modifiés (clé = chemin source) à reporter dans le résumé et la liste :
 * vide quand rien n'a changé (« before », « off »).
 * `startRecapShown` : le récapitulatif de lancement a eu lieu → le récap de fin (« off ») n'est montré qu'en cas d'échec.
 */
export async function finishLibraryBatch(
  summary: EncodeSummary,
  jobs: EncodeJob[],
  log: LogFn,
  opts: { startRecapShown?: boolean } = {},
): Promise<Map<string, LibrarySortResult>> {
  const updates = new Map<string, LibrarySortResult>();
  const review = jobs[0]?.library_sort.config.review;

  if (review === "after") {
    const rows = afterRows(summary.files);
    if (!rows.length) return updates;
    const chosen = await libraryReviewUi.ask("after", rows);
    const checked = new Set(chosen ?? []);

    // Non validés (décochés ou fenêtre fermée) : le fichier reste dans le dossier de sortie.
    for (const r of summary.files) {
      if (r.library_sort?.outcome === "pending" && !checked.has(r.path)) {
        const res = leftInPlace(r, "non rangé dans la bibliothèque (non validé)");
        updates.set(r.path, res);
        log(librarySortFeedback(res).log, "info");
      }
    }
    const moves = movesFor(jobs, summary.files, checked);
    if (moves.length) {
      try {
        const done = await invoke<{ key: string; result: LibrarySortResult }[]>("apply_library_sort", { moves });
        for (const d of done) {
          updates.set(d.key, d.result);
          const fb = librarySortFeedback(d.result);
          log(fb.log, fb.level);
        }
      } catch (e) {
        // Rien n'a bougé : les fichiers restent dans le dossier de sortie.
        log(`Rangement en bibliothèque impossible : ${e}`, "error");
        for (const m of moves) {
          const r = summary.files.find((x) => x.path === m.key);
          if (r) updates.set(m.key, { outcome: "failed", message: `${m.name} : rangement impossible, fichier laissé en place (${e}).` });
        }
      }
    }
    return updates;
  }

  if (review === "off") {
    const rows = recapRows(summary.files);
    // Le récapitulatif de lancement a déjà présenté les destinations : pas de second récap quand tout s'est bien
    // passé. Un échec reste montré (en plus de sa ligne de journal).
    const redundant = opts.startRecapShown && rows.every((r) => r.state !== "failed");
    if (rows.length && !redundant) libraryReviewUi.showRecap(rows);
  }
  return updates;
}
