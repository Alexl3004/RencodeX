// Tri / filtre / compteurs du tableau de fichiers — logique pure, sans UI ni store.
import type { AppFile } from "$lib/stores/types";

export type SortKey = "name" | "size" | "duration" | "status";
export type SortDir = "asc" | "desc";
export type StatusFilter =
  | "all" | "ready" | "queued" | "encoding" | "done" | "skipped" | "cancelled" | "error";

export interface SortState {
  key: SortKey | null;
  dir: SortDir;
}

export const STATUS_ORDER: Record<string, number> = {
  encoding: 0, analysing: 1, queued: 2, ready: 3, done: 4, skipped: 5, cancelled: 6, error: 7,
};

/** Cycle d'un clic sur un en-tête : asc → desc → pas de tri. Une autre colonne repart en asc. */
export function nextSort(current: SortState, key: SortKey): SortState {
  if (current.key === key) {
    return current.dir === "asc" ? { key, dir: "desc" } : { key: null, dir: "asc" };
  }
  return { key, dir: "asc" };
}

/** Fichiers « prêts » situés après le fichier en cours : ils sont déjà dans la file. */
export function computePendingPaths(files: AppFile[], currentIdx: number): Set<string> {
  const out = new Set<string>();
  files.forEach((f, i) => {
    if (f.status === "ready" && i > currentIdx) out.add(f.path);
  });
  return out;
}

/** Évite de produire un nouveau Set (donc de relancer filtre/tri) quand le contenu est identique. */
export function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

export type StatusCounts = Record<StatusFilter, number>;

export function computeStatusCounts(files: AppFile[], pending: ReadonlySet<string>): StatusCounts {
  const counts: StatusCounts = {
    all: files.length, ready: 0, queued: 0, encoding: 0,
    done: 0, skipped: 0, cancelled: 0, error: 0,
  };
  for (const f of files) {
    if (f.status === "queued" || (f.status === "ready" && pending.has(f.path))) counts.queued++;
    else if (f.status === "encoding" && !pending.has(f.path)) counts.encoding++;
    else if (f.status === "ready") counts.ready++;
    else if (f.status === "done") counts.done++;
    else if (f.status === "skipped") counts.skipped++;
    else if (f.status === "cancelled") counts.cancelled++;
    else if (f.status === "error") counts.error++;
  }
  return counts;
}

export interface FilterOptions {
  status: StatusFilter;
  text: string;
  sort: SortState;
  pending: ReadonlySet<string>;
}

export function filterAndSortFiles(files: AppFile[], opts: FilterOptions): AppFile[] {
  const { status, text, sort, pending } = opts;
  let result = files;

  if (status !== "all") {
    result = result.filter((f) => {
      if (status === "queued") return f.status === "queued" || pending.has(f.path);
      if (status === "encoding") return f.status === "encoding" && !pending.has(f.path);
      return f.status === status;
    });
  }

  const q = text.trim().toLowerCase();
  if (q) {
    result = result.filter(
      (f) => f.output_name.toLowerCase().includes(q) || f.filename.toLowerCase().includes(q),
    );
  }

  if (sort.key) {
    const key = sort.key;
    const dir = sort.dir === "asc" ? 1 : -1;
    result = [...result].sort((a, b) => {
      if (key === "name") {
        return dir * (a.output_name + a.output_ext).localeCompare(b.output_name + b.output_ext);
      }
      if (key === "size") return dir * (a.size_mb - b.size_mb);
      if (key === "duration") {
        const da = a.result?.duration_secs ?? a.duration_secs ?? 0;
        const db = b.result?.duration_secs ?? b.duration_secs ?? 0;
        return dir * (da - db);
      }
      const sa = STATUS_ORDER[pending.has(a.path) ? "queued" : a.status] ?? 99;
      const sb = STATUS_ORDER[pending.has(b.path) ? "queued" : b.status] ?? 99;
      return dir * (sa - sb);
    });
  }
  return result;
}
