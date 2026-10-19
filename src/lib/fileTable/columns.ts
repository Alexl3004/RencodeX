// Colonnes optionnelles du tableau (masquables, persistées).
export type OptCol = "size" | "audio" | "subs" | "time" | "preset";

export const OPT_COLS: { key: OptCol; label: string }[] = [
  { key: "size", label: "Taille" },
  { key: "audio", label: "Audio" },
  { key: "subs", label: "Sous-titres" },
  { key: "time", label: "Durée" },
  { key: "preset", label: "Préréglage" },
];

export const COLS_KEY = "filetable.hiddenCols";

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem">;

export function loadHiddenCols(storage: ReadStorage = localStorage): OptCol[] {
  try {
    const raw = JSON.parse(storage.getItem(COLS_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((k) => OPT_COLS.some((c) => c.key === k)) : [];
  } catch {
    return [];
  }
}

/** Filtre une liste lue d'un fichier : clés connues uniquement, sans doublon. */
export function sanitizeHiddenCols(raw: unknown): OptCol[] {
  if (!Array.isArray(raw)) return [];
  const out: OptCol[] = [];
  for (const k of raw) {
    const col = OPT_COLS.find((c) => c.key === k);
    if (col && !out.includes(col.key)) out.push(col.key);
  }
  return out;
}

export function saveHiddenCols(hidden: OptCol[], storage: WriteStorage = localStorage): void {
  try {
    storage.setItem(COLS_KEY, JSON.stringify(hidden));
  } catch {
    /* stockage indisponible : on ignore */
  }
}

export function toggleHiddenCol(hidden: OptCol[], key: OptCol): OptCol[] {
  return hidden.includes(key) ? hidden.filter((x) => x !== key) : [...hidden, key];
}

/**
 * Colonnes masquées automatiquement parce qu'elles n'apportent aucune information.
 * « Préréglage » : tous les fichiers suivent les réglages globaux (le bouton Préréglage de la
 * barre d'outils le dit déjà). Dès qu'un fichier a son propre préréglage, ou un préréglage
 * introuvable (à signaler), la colonne revient. `kinds` = `FilePresetState.kind` de chaque fichier.
 */
export function autoHiddenCols(kinds: readonly string[]): OptCol[] {
  return kinds.length > 0 && kinds.every((k) => k === "global") ? ["preset"] : [];
}
