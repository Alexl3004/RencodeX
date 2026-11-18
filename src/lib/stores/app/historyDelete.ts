/**
 * historyDelete.ts — sélection de lignes et textes de confirmation pour la suppression dans l'historique
 * (Statistiques › Historique des encodages, Historique par fichier, Extraction). Pur : aucun état, aucun appel au backend.
 */

export type SelState = "none" | "some" | "all";

/** État de la case d'en-tête : aucune, une partie ou toutes les lignes visibles cochées. */
export function selectionState(sel: ReadonlySet<string>, visible: readonly string[]): SelState {
  if (!visible.length) return "none";
  let n = 0;
  for (const k of visible) if (sel.has(k)) n++;
  return n === 0 ? "none" : n === visible.length ? "all" : "some";
}

/**
 * Clic sur la case d'une ligne. Sans Maj : bascule la ligne. Avec Maj et une ligne d'ancrage visible : la plage
 * entre l'ancre et la ligne prend l'état de la ligne cliquée après bascule (comme l'Explorateur). Renvoie un nouvel ensemble.
 */
export function toggleRow(
  sel: ReadonlySet<string>, key: string, ordered: readonly string[], anchor: string | null, shift: boolean,
): { sel: Set<string>; anchor: string } {
  const next = new Set(sel);
  const on = !sel.has(key);
  const a = shift && anchor !== null ? ordered.indexOf(anchor) : -1;
  const b = ordered.indexOf(key);
  if (a >= 0 && b >= 0) {
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) on ? next.add(ordered[i]) : next.delete(ordered[i]);
  } else {
    on ? next.add(key) : next.delete(key);
  }
  return { sel: next, anchor: key };
}

/** Case d'en-tête : tout cocher (lignes visibles) si elles ne le sont pas toutes, sinon tout décocher. */
export function toggleAll(sel: ReadonlySet<string>, visible: readonly string[]): Set<string> {
  const next = new Set(sel);
  if (selectionState(sel, visible) === "all") for (const k of visible) next.delete(k);
  else for (const k of visible) next.add(k);
  return next;
}

/** Garde seulement les clés encore présentes (après un filtre ou une suppression). */
export function pruneSelection(sel: ReadonlySet<string>, present: readonly string[]): Set<string> {
  const p = new Set(present);
  return new Set([...sel].filter((k) => p.has(k)));
}

// ─── Textes de la confirmation ───────────────────────────────────────────────

export type DeleteKind = "encode" | "extract" | "files";

export interface DeleteCopy { title: string; body: string; keep: string; confirm: string }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

/**
 * Titre, message et bouton de la confirmation. `range` : première et dernière date (déjà formatées) des lignes choisies ;
 * `files` : nombre de fichiers que couvrent les sessions choisies (sessions seulement).
 */
export function deleteCopy(kind: DeleteKind, count: number, opts: { range?: [string, string]; files?: number } = {}): DeleteCopy {
  const when = opts.range ? (opts.range[0] === opts.range[1] ? ` du ${opts.range[0]}` : ` du ${opts.range[0]} au ${opts.range[1]}`) : "";
  if (kind === "files") {
    return {
      title: count > 1 ? `Supprimer ${count} fichiers de l'historique ?` : "Supprimer ce fichier de l'historique ?",
      body: `${count > 1 ? `Les ${count} fichiers sélectionnés` : "Le fichier sélectionné"}${when} ${count > 1 ? "seront retirés" : "sera retiré"} de l'historique par fichier et des statistiques d'encodage. Cette suppression est définitive.`,
      keep: "Les fichiers vidéo sur le disque ne sont pas touchés. L'estimation de taille « à réglages identiques » ne s'appuiera plus sur ces lignes.",
      confirm: count > 1 ? `Supprimer ${count} fichiers` : "Supprimer",
    };
  }
  const what = kind === "encode" ? "des encodages" : "des extractions";
  const cover = opts.files !== undefined ? ` (${plural(opts.files, "fichier")})` : "";
  return {
    title: count > 1 ? `Supprimer ${count} sessions ?` : "Supprimer cette session ?",
    body: `${count > 1 ? `Les ${count} sessions sélectionnées` : "La session sélectionnée"}${cover}${when} ${count > 1 ? "seront retirées" : "sera retirée"} de l'historique ${what}. Cette suppression est définitive.`,
    keep: kind === "encode"
      ? "Les fichiers sur le disque, l'historique par fichier et les records ne changent pas."
      : "Les sous-titres extraits sur le disque ne sont pas touchés.",
    confirm: count > 1 ? `Supprimer ${count} sessions` : "Supprimer",
  };
}
