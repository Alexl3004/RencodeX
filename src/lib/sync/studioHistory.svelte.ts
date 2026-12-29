// studioHistory.svelte.ts — Studio : un seul Annuler / Rétablir pour les répliques, les chapitres, les coupes et les
// décalages. Chaque outil garde son propre brouillon ; ici, seulement l'ORDRE des modifications et comment les défaire.

export interface HistoryEntry {
  /** Outil d'origine : ses étapes disparaissent avec lui (piste changée). */
  tool: string;
  undo: () => void;
  redo: () => void;
}

export const HISTORY_LIMIT = 300;
/** Réglages successifs d'une même valeur (touche maintenue) regroupés en une étape. */
export const COALESCE_MS = 600;

export function createHistory(now: () => number = Date.now) {
  let past = $state.raw<HistoryEntry[]>([]);
  let future = $state.raw<HistoryEntry[]>([]);
  let last: { key: string; at: number } | null = null;

  return {
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    /** Une modification vient d'être faite. `key` : la fusionne avec la précédente si elle a la même clé et la suit de près. */
    did(e: HistoryEntry, key: string | null = null) {
      const at = now();
      const prev = past[past.length - 1];
      if (key !== null && prev && last?.key === key && at - last.at < COALESCE_MS) past = [...past.slice(0, -1), { ...e, undo: prev.undo }];
      else past = [...past.slice(-(HISTORY_LIMIT - 1)), e];
      future = [];
      last = key !== null ? { key, at } : null;
    },
    undo(): boolean {
      const e = past[past.length - 1];
      if (!e) return false;
      past = past.slice(0, -1);
      future = [...future, e];
      last = null;
      e.undo();
      return true;
    },
    redo(): boolean {
      const e = future[future.length - 1];
      if (!e) return false;
      future = future.slice(0, -1);
      past = [...past, e];
      last = null;
      e.redo();
      return true;
    },
    /** Étapes d'un brouillon repris (visite précédente). `undone` : de la plus lointaine à la prochaine à rétablir. */
    seed(done: readonly HistoryEntry[], undone: readonly HistoryEntry[]) {
      past = [...past, ...done].slice(-HISTORY_LIMIT);
      future = [...future, ...undone];
      last = null;
    },
    /** L'outil n'est plus là : ses étapes ne peuvent plus être rejouées d'ici. */
    drop(tool: string) {
      past = past.filter((e) => e.tool !== tool);
      future = future.filter((e) => e.tool !== tool);
      last = null;
    },
  };
}

export type StudioHistory = ReturnType<typeof createHistory>;

/** Brouillon d'une liste (chapitres, passages), gardé par fichier d'une visite à l'autre. */
export interface Draft<T> {
  value: T;
  past: T[];
  /** La prochaine valeur à rétablir est la dernière. */
  future: T[];
}
const DRAFT_LIMIT = 100;

/**
 * Relie un brouillon à l'historique commun : ses étapes précédentes y sont reprises, `commit` en ajoute une.
 * `show` affiche la valeur courante (état du composant).
 */
export function trackDraft<T>(h: StudioHistory, tool: string, d: Draft<T>, show: (v: T) => void) {
  const go = (v: T) => { d.value = v; show(v); };
  const step = (before: T, after: T): HistoryEntry => ({
    tool,
    undo: () => { d.past.pop(); d.future.push(after); go(before); },
    redo: () => { d.future.pop(); d.past.push(before); go(after); },
  });
  const undone: HistoryEntry[] = [];
  d.future.reduceRight((before, after) => { undone.unshift(step(before, after)); return after; }, d.value);
  h.seed(d.past.map((before, i) => step(before, d.past[i + 1] ?? d.value)), undone);
  return (next: T) => {
    const before = d.value;
    d.past.push(before);
    if (d.past.length > DRAFT_LIMIT) d.past.shift();
    d.future.length = 0;
    go(next);
    h.did(step(before, next));
  };
}

/** Enveloppe les réglages d'une valeur (décalage, calage) : chacun devient une étape s'il a changé quelque chose. */
export function recorder<T>(h: StudioHistory, tool: string, get: () => T, set: (v: T) => void, same: (a: T, b: T) => boolean = Object.is) {
  return <R>(run: () => R, key: string | null = null): R => {
    const before = get();
    const r = run();
    const after = get();
    if (!same(before, after)) h.did({ tool, undo: () => set(before), redo: () => set(after) }, key);
    return r;
  };
}
