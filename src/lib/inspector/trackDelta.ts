// trackDelta.ts — différences entre deux états d'une MÊME piste (lot B2b-1), pour l'affichage
// Avant / Après / Diff. Pur : aucune dépendance autre que le type `TrackView`.

import type { TrackView } from "./tracksModel";

export type TrackDelta = { field: string; from: unknown; to: unknown };

/** Langue normalisée pour la comparaison : vide ≡ « und » (pas de faux écart). */
const langKey = (lang: string): string => {
  const l = lang.trim().toLowerCase();
  return l === "" ? "und" : l;
};

/** Champs booléens comparés, dans l'ordre d'affichage : [nom du champ du delta, lecture sur la vue]. */
const BOOL_FIELDS: readonly [string, (v: TrackView) => boolean][] = [
  ["default", (v) => v.isDefault],
  ["forced", (v) => v.isForced],
  ["commentary", (v) => v.isCommentary],
  ["original", (v) => v.isOriginal],
  ["sdh", (v) => v.isSdh],
  ["ad", (v) => v.isAudioDescription],
  ["included", (v) => v.included],
];

/**
 * Écarts entre `before` et `after` ; ne renvoie QUE les champs différents, dans un ordre fixe :
 * lang, title, default, forced, commentary, original, sdh, ad, included, codec.
 *
 * ⚠ Piste vidéo (« non éditable » : seuls sa langue et son titre sont corrigeables, elle est
 *   toujours incluse) : on ne compare que `lang` et `title`. Drapeaux et inclusion sont ignorés.
 * `codec` compare `output.text` (codec de sortie + canaux) et ne concerne que l'audio.
 * `before` et `after` sont deux états de la même piste ; leurs index ne sont pas vérifiés.
 */
export function computeDelta(before: TrackView, after: TrackView): TrackDelta[] {
  const out: TrackDelta[] = [];
  const push = (field: string, from: unknown, to: unknown) => out.push({ field, from, to });

  if (langKey(before.lang) !== langKey(after.lang)) push("lang", before.lang, after.lang);
  if (before.title !== after.title) push("title", before.title, after.title);

  const isVideo = before.kind === "video" || after.kind === "video";
  if (isVideo) return out;

  for (const [field, read] of BOOL_FIELDS) {
    const a = read(before);
    const b = read(after);
    if (a !== b) push(field, a, b);
  }
  if (before.kind === "audio" && after.kind === "audio" && before.output.text !== after.output.text) {
    push("codec", before.output.text, after.output.text);
  }
  return out;
}

/** Y a-t-il au moins un écart ? */
export function hasDelta(delta: TrackDelta[]): boolean {
  return delta.length > 0;
}
