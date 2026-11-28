// libraryReview.ts — tableau « fichier → destination » du tri en bibliothèque (logique pure, sans Tauri ni store).
//
// Trois moments (réglage `library_sort.review`) :
//   · "before" : au lancement du lot, avant l'encodage. Une case décochée = le fichier reste dans le dossier de sortie
//                (le job passe en `file_mode: "off"` pour ce lot ; le réglage du fichier n'est PAS modifié) ;
//   · "after"  : le lot est encodé, les rangements sont `pending` ; le tableau s'ouvre en fin de lot et seules les lignes
//                cochées sont déplacées ;
//   · "off"    : aucune question ; un récapitulatif (lecture seule) des déplacements s'ouvre en fin de lot.

import type { EncodeJob, EncodeSummary, FileResult, LibraryPreview, LibrarySortResult } from "../types";

export type ReviewPhase = "before" | "after" | "recap";

/**
 * ready   : sera (ou peut être) déplacé, sélectionnable ;
 * blocked : tri voulu mais impossible (réglage incomplet…), non sélectionnable ;
 * moved / kept / failed : issue d'un déplacement déjà fait (récapitulatif).
 */
export type ReviewRowState = "ready" | "blocked" | "moved" | "kept" | "failed";

export interface ReviewRow {
  /** Chemin de la SOURCE (clé stable, identique à `EncodeJob.input_path` / `FileResult.path`). */
  key: string;
  /** Nom du fichier encodé. */
  name: string;
  /** Dossier où se trouve (ou se trouvera) le fichier encodé. */
  from: string;
  /** Dossier de destination ; vide si aucun. */
  to: string;
  state: ReviewRowState;
  /** Précision (raison d'un blocage, message d'un échec, fichier renuméroté…). */
  note: string;
  /** Case cochée à l'ouverture. */
  checked: boolean;
  /** La case peut être modifiée. */
  selectable: boolean;
}

const SEP = /[\\/]/;

export function baseName(path: string): string {
  return path.split(SEP).pop() ?? path;
}

/** Dossier d'un chemin (sans le séparateur final) ; vide si le chemin n'a pas de dossier. */
export function dirName(path: string): string {
  const i = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  return i > 0 ? path.slice(0, i) : "";
}

// ─── Avant le lot ────────────────────────────────────────────────────────────

export interface BeforeEntry {
  job: Pick<EncodeJob, "input_path" | "output_path">;
  preview: LibraryPreview;
}

/** Lignes du tableau de lancement. Un fichier que le tri ne concerne pas (`status: "off"`) n'apparaît pas. */
export function beforeRows(entries: readonly BeforeEntry[]): ReviewRow[] {
  const rows: ReviewRow[] = [];
  for (const { job, preview } of entries) {
    if (preview.status === "off") continue;
    const ok = preview.status === "ok";
    rows.push({
      key: job.input_path,
      name: baseName(job.output_path),
      from: dirName(job.output_path),
      to: ok ? (preview.dir ?? "") : "",
      state: ok ? "ready" : "blocked",
      note: ok ? "" : (preview.reason ?? "réglage incomplet"),
      checked: ok,
      selectable: ok,
    });
  }
  return rows;
}

/**
 * Applique les cases décochées : ces jobs ne seront pas triés (`file_mode: "off"`) pour ce lot. Les lignes
 * bloquées ne sont pas concernées (elles ne seront de toute façon pas triées). Retourne le nombre exclu.
 */
export function excludeUnchecked(jobs: EncodeJob[], rows: readonly ReviewRow[], checked: ReadonlySet<string>): number {
  const excluded = new Set(rows.filter((r) => r.selectable && !checked.has(r.key)).map((r) => r.key));
  let n = 0;
  for (const j of jobs) {
    if (!excluded.has(j.input_path)) continue;
    j.library_sort = { ...j.library_sort, file_mode: "off" };
    n++;
  }
  return n;
}

// ─── Fin de lot ──────────────────────────────────────────────────────────────

const hasLibrary = (r: FileResult): r is FileResult & { library_sort: LibrarySortResult } => !!r.library_sort;

/** Lignes « en attente de validation » (mode « avant de déplacer »). */
export function afterRows(results: readonly FileResult[]): ReviewRow[] {
  return results.filter(hasLibrary).filter((r) => r.library_sort.outcome === "pending").map((r) => ({
    key: r.path,
    name: baseName(r.output_path ?? r.name),
    from: dirName(r.output_path ?? ""),
    to: r.library_sort.dir ?? "",
    state: "ready" as const,
    note: "",
    checked: true,
    selectable: true,
  }));
}

/** Lignes du récapitulatif (lecture seule) : tout ce que le tri a fait ou n'a pas pu faire. */
export function recapRows(results: readonly FileResult[]): ReviewRow[] {
  return results.filter(hasLibrary).filter((r) => r.library_sort.outcome !== "pending").map((r) => {
    const ls = r.library_sort;
    const state: ReviewRowState = ls.outcome === "moved" ? "moved" : ls.outcome === "failed" ? "failed" : "kept";
    const finalName = ls.target ? baseName(ls.target) : "";
    const renamed = state === "moved" && finalName && finalName !== baseName(r.output_path ?? r.name);
    return {
      key: r.path,
      name: baseName(r.output_path ?? r.name),
      from: dirName(r.output_path ?? ""),
      to: state === "moved" || ls.dir ? (ls.dir ?? "") : "",
      state,
      note: renamed ? `renommé « ${finalName} » (un fichier du même nom existait)` : state === "moved" ? "" : ls.message,
      checked: false,
      selectable: false,
    };
  });
}

export interface RecapCounts { moved: number; kept: number; failed: number }

export function recapCounts(rows: readonly ReviewRow[]): RecapCounts {
  return {
    moved: rows.filter((r) => r.state === "moved").length,
    kept: rows.filter((r) => r.state === "kept" || r.state === "blocked").length,
    failed: rows.filter((r) => r.state === "failed").length,
  };
}

/** Rangements différés à exécuter : jobs dont le résultat est `pending` ET dont la ligne est cochée. */
export function movesFor(
  jobs: readonly EncodeJob[],
  results: readonly FileResult[],
  checked: ReadonlySet<string>,
): { key: string; output_path: string; name: string; job: EncodeJob["library_sort"] }[] {
  const byPath = new Map(jobs.map((j) => [j.input_path, j]));
  const out: { key: string; output_path: string; name: string; job: EncodeJob["library_sort"] }[] = [];
  for (const r of results) {
    if (r.library_sort?.outcome !== "pending" || !checked.has(r.path)) continue;
    const job = byPath.get(r.path);
    const output = r.output_path ?? job?.output_path;
    if (!job || !output) continue;
    out.push({ key: r.path, output_path: output, name: baseName(output), job: job.library_sort });
  }
  return out;
}

/** Rangements non validés : ils restent dans le dossier de sortie (résultat « kept » avec la raison). */
export function leftInPlace(r: FileResult, why: string): LibrarySortResult {
  return { outcome: "kept", message: `${baseName(r.output_path ?? r.name)} : ${why}.` };
}

/**
 * Remplace le résultat de tri des fichiers de `updates` (clé = chemin source) dans le résumé du lot ; si le fichier a
 * été déplacé, `output_path` suit le fichier. Pure : ne modifie pas `summary`.
 */
export function patchSummary(summary: EncodeSummary, updates: ReadonlyMap<string, LibrarySortResult>): EncodeSummary {
  return { ...summary, files: summary.files.map((r) => patchResult(r, updates)) };
}

export function patchResult<T extends Pick<FileResult, "path" | "output_path" | "library_sort">>(
  r: T,
  updates: ReadonlyMap<string, LibrarySortResult>,
): T {
  const u = updates.get(r.path);
  if (!u) return r;
  return { ...r, library_sort: u, ...(u.outcome === "moved" && u.target ? { output_path: u.target } : {}) };
}

/**
 * Le résumé renvoyé par `start_encoding` ne porte pas le chemin de sortie (`FileResult` côté Rust n'a pas ce champ) ;
 * l'événement `encode-file-done`, si (chemin réel, déjà renuméroté). On le recopie depuis le résultat déjà posé sur
 * chaque fichier (clé = chemin source) pour que le bilan sache ouvrir le dossier de sortie. Pure.
 */
export function withOutputPaths(
  summary: EncodeSummary,
  outputs: ReadonlyMap<string, string>,
): EncodeSummary {
  if (outputs.size === 0) return summary;
  return {
    ...summary,
    files: summary.files.map((r) => {
      if (r.output_path) return r;
      const out = outputs.get(r.path);
      return out ? { ...r, output_path: out } : r;
    }),
  };
}
