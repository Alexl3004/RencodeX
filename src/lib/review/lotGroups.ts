// lotGroups.ts — regroupement par œuvre des écrans du lot (revue avant encodage, synthèse de fin) : un panneau par œuvre,
// aplati en une seule liste (têtes et lignes) pour que la revue ne monte que les lignes visibles.

export interface LotGroup<T> { key: string; rows: T[] }

export type LotItem<T> =
  | { type: "head"; key: string; group: LotGroup<T>; closed: boolean }
  /** `solo` : œuvre d'un seul fichier, sans tête. `first` / `last` : bords du panneau. */
  | { type: "row"; key: string; row: T; solo: boolean; first: boolean; last: boolean };

/**
 * Groupes de lignes de même œuvre. `ordered` : seules les lignes qui se SUIVENT sont réunies, l'ordre d'encodage reste
 * donc celui qu'on lit ; sinon, chaque œuvre n'a qu'un groupe, à la place de sa première ligne.
 */
export function lotGroups<T>(rows: readonly T[], workOf: (r: T) => string, ordered: boolean): LotGroup<T>[] {
  const out: LotGroup<T>[] = [];
  const seen = new Map<string, LotGroup<T>>();
  const used = new Map<string, number>();
  for (const r of rows) {
    const w = workOf(r);
    const at = ordered ? (out.at(-1)?.key.replace(/#\d+$/, "") === w ? out.at(-1) : undefined) : seen.get(w);
    if (at) { at.rows.push(r); continue; }
    const n = used.get(w) ?? 0;
    used.set(w, n + 1);
    const g: LotGroup<T> = { key: `${w}#${n}`, rows: [r] };
    seen.set(w, g);
    out.push(g);
  }
  return out;
}

/** Têtes et lignes dans l'ordre d'affichage ; un groupe replié ne garde que sa tête. */
export function lotItems<T>(groups: readonly LotGroup<T>[], closed: ReadonlySet<string>, keyOf: (r: T) => string): LotItem<T>[] {
  return groups.flatMap((g): LotItem<T>[] => {
    const solo = g.rows.length === 1;
    const shut = !solo && closed.has(g.key);
    const rows = shut ? [] : g.rows.map((row, i): LotItem<T> => ({ type: "row", key: keyOf(row), row, solo, first: solo, last: i === g.rows.length - 1 }));
    return solo ? rows : [{ type: "head", key: `head:${g.key}`, group: g, closed: shut }, ...rows];
  });
}
