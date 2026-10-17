// expandedRows.ts
// Lignes du tableau dépliées (panneau de pistes). Pur → testable seul.
//
// Le nombre de lignes dépliées en même temps se règle ICI, à un seul endroit :
//   MAX_EXPANDED_ROWS = 1         → une seule ligne ouverte (déplier une autre referme la première)
//   MAX_EXPANDED_ROWS = Infinity  → autant de lignes que l'on veut

export const MAX_EXPANDED_ROWS = 1;

/** Déplie / replie `path`. Au-delà de `max`, les lignes dépliées les plus anciennes sont refermées. */
export function toggleExpanded(
  current: ReadonlySet<string>,
  path: string,
  max: number = MAX_EXPANDED_ROWS,
): Set<string> {
  const next = new Set(current);
  if (next.has(path)) {
    next.delete(path);
    return next;
  }
  next.add(path);
  // Un Set garde l'ordre d'insertion : le premier élément est le plus ancien.
  while (next.size > Math.max(1, max)) {
    next.delete(next.values().next().value as string);
  }
  return next;
}

/** Retire les chemins qui ne sont plus dans la liste (fichier supprimé, filtré…). */
export function pruneExpanded(current: ReadonlySet<string>, alive: ReadonlySet<string>): Set<string> {
  const next = new Set<string>();
  for (const p of current) if (alive.has(p)) next.add(p);
  return next;
}
