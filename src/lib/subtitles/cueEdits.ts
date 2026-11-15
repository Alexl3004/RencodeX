// cueEdits.ts — édition des répliques d'un sous-titre (opérations PURES, testées).
// Les opérations portent sur la piste d'ORIGINE (temps du fichier de sous-titre) : le calage (échelle, décalage) s'applique
// par-dessus. Les temps venant de l'interface (position de lecture, champs, frise) sont des temps CALÉS : convertis avec
// `toTrackTime`. Chaque opération renvoie une NOUVELLE piste triée et renumérotée (jamais de mutation), plus l'index de la
// réplique concernée ; une erreur est renvoyée en texte (affichable tel quel).

import type { SubtitleCue, SubtitleTrack } from "./subtitleModel";

/** Durée d'une réplique créée à la position de lecture. */
export const NEW_CUE_MS = 2000;
/** Durée minimale visée par « Corriger les durées ». */
export const MIN_CUE_MS = 700;
/** Plus petit morceau possible quand on coupe une réplique. */
export const MIN_SPLIT_MS = 100;

export type EditResult = { track: SubtitleTrack; index: number | null } | { error: string };

/** Temps calé (vidéo) → temps de la piste d'origine : inverse de `t' = t × scale + offset`. */
export function toTrackTime(realMs: number, scale: number, offsetMs: number): number {
  return Math.max(0, Math.round((realMs - offsetMs) / (scale > 0 ? scale : 1)));
}

/** Trie par début (puis fin), renumérote de 1 à n. `pick` : réplique dont on veut le nouvel index. */
function finish(track: SubtitleTrack, cues: SubtitleCue[], pick: SubtitleCue | null): { track: SubtitleTrack; index: number | null } {
  const sorted = [...cues].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  const renum = sorted.map((c, i) => (c.index === i + 1 ? c : { ...c, index: i + 1 }));
  const index = pick ? sorted.indexOf(pick) : -1; // même position dans `renum`
  return { track: { ...track, cues: renum }, index: index >= 0 ? index : null };
}

const inRange = (track: SubtitleTrack, i: number) => Number.isInteger(i) && i >= 0 && i < track.cues.length;
const NO_CUE = { error: "Aucune réplique sélectionnée." } as const;

export function updateCueText(track: SubtitleTrack, i: number, text: string): EditResult {
  if (!inRange(track, i)) return NO_CUE;
  const cue = { ...track.cues[i], text: text.replace(/\r\n?/g, "\n") };
  const cues = track.cues.map((c, k) => (k === i ? cue : c));
  return finish(track, cues, cue);
}

/** Nouveaux temps (piste d'origine) ; un côté `undefined` est conservé. */
export function updateCueTimes(track: SubtitleTrack, i: number, startMs?: number, endMs?: number): EditResult {
  if (!inRange(track, i)) return NO_CUE;
  const old = track.cues[i];
  const s = Math.round(startMs ?? old.startMs);
  const e = Math.round(endMs ?? old.endMs);
  if (!Number.isFinite(s) || !Number.isFinite(e) || s < 0) return { error: "Temps invalide." };
  if (e <= s) return { error: "La fin doit être après le début." };
  const cue = { ...old, startMs: s, endMs: e };
  return finish(track, track.cues.map((c, k) => (k === i ? cue : c)), cue);
}

/** Nouvelle réplique vide à `atMs` (piste d'origine), raccourcie pour ne pas chevaucher la suivante si possible. */
export function insertCue(track: SubtitleTrack, atMs: number, text = ""): EditResult {
  const start = Math.max(0, Math.round(atMs));
  const next = track.cues.find((c) => c.startMs > start);
  let end = start + NEW_CUE_MS;
  if (next && next.startMs < end && next.startMs - start >= MIN_SPLIT_MS * 5) end = next.startMs;
  const cue: SubtitleCue = { index: 0, startMs: start, endMs: end, text };
  return finish(track, [...track.cues, cue], cue);
}

export function deleteCue(track: SubtitleTrack, i: number): EditResult {
  if (!inRange(track, i)) return NO_CUE;
  const cues = track.cues.filter((_, k) => k !== i);
  const r = finish(track, cues, null);
  return { track: r.track, index: cues.length === 0 ? null : Math.min(i, cues.length - 1) };
}

/** Texte coupé en deux : par lignes s'il y en a plusieurs, sinon au mot le plus proche du milieu. */
export function splitText(text: string): [string, string] {
  const lines = text.split("\n");
  if (lines.length > 1) {
    const mid = Math.ceil(lines.length / 2);
    return [lines.slice(0, mid).join("\n"), lines.slice(mid).join("\n")];
  }
  const words = text.split(" ");
  if (words.length < 2) return [text, ""];
  let best = 1;
  let bestGap = Infinity;
  let len = 0;
  for (let k = 1; k < words.length; k++) {
    len += words[k - 1].length + 1;
    const gap = Math.abs(len - text.length / 2);
    if (gap < bestGap) { bestGap = gap; best = k; }
  }
  return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}

/** Coupe la réplique `i` à `atMs` (piste d'origine). Renvoie l'index de la seconde moitié. */
export function splitCue(track: SubtitleTrack, i: number, atMs: number): EditResult {
  if (!inRange(track, i)) return NO_CUE;
  const c = track.cues[i];
  const at = Math.round(atMs);
  if (at - c.startMs < MIN_SPLIT_MS || c.endMs - at < MIN_SPLIT_MS) {
    return { error: "Placez la lecture à l'intérieur de la réplique pour la couper." };
  }
  const [a, b] = splitText(c.text);
  const first = { ...c, endMs: at, text: a };
  const second: SubtitleCue = { ...c, startMs: at, text: b };
  const cues = track.cues.flatMap((x, k) => (k === i ? [first, second] : [x]));
  return finish(track, cues, second);
}

export function mergeWithNext(track: SubtitleTrack, i: number): EditResult {
  if (!inRange(track, i)) return NO_CUE;
  if (i >= track.cues.length - 1) return { error: "C'est la dernière réplique." };
  const a = track.cues[i];
  const b = track.cues[i + 1];
  const text = [a.text, b.text].filter((t) => t.trim() !== "").join("\n");
  const cue = { ...a, endMs: Math.max(a.endMs, b.endMs), text };
  const cues = track.cues.flatMap((x, k) => (k === i ? [cue] : k === i + 1 ? [] : [x]));
  return finish(track, cues, cue);
}

// ── Nettoyage (toute la piste) : renvoie la piste et le nombre de répliques modifiées ──────────────────

export interface CleanResult { track: SubtitleTrack; changed: number }

/** Applique `fn` au texte de chaque réplique ; une réplique dont le texte devient vide est supprimée. */
function mapTexts(track: SubtitleTrack, fn: (text: string) => string): CleanResult {
  let changed = 0;
  const cues: SubtitleCue[] = [];
  for (const c of track.cues) {
    const text = fn(c.text);
    if (text !== c.text) changed++;
    if (text.trim() === "") continue;
    cues.push(text === c.text ? c : { ...c, text });
  }
  if (changed === 0) return { track, changed };
  return { track: finish(track, cues, null).track, changed };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Remplace partout (texte simple, pas d'expression régulière). */
export function replaceAll(track: SubtitleTrack, find: string, replace: string, caseSensitive = false): CleanResult {
  if (!find) return { track, changed: 0 };
  const re = new RegExp(escapeRe(find), caseSensitive ? "g" : "gi");
  return mapTexts(track, (t) => t.replace(re, () => replace));
}

/** Nombre de répliques contenant `find` (aperçu avant de remplacer). */
export function countMatches(track: SubtitleTrack, find: string, caseSensitive = false): number {
  if (!find) return 0;
  const needle = caseSensitive ? find : find.toLowerCase();
  return track.cues.filter((c) => (caseSensitive ? c.text : c.text.toLowerCase()).includes(needle)).length;
}

/** Retire les indications pour sourds et malentendants : [musique], (rires), ♪…♪ seuls, « NOM : » en début de ligne. */
export function removeHearingImpaired(track: SubtitleTrack): CleanResult {
  return mapTexts(track, (text) =>
    text
      .split("\n")
      .map((line) =>
        line
          .replace(/\[[^\]]*\]/g, "")
          .replace(/\([^)]*\)/g, "")
          .replace(/^\s*(-\s*)?[A-ZÀ-ÖØ-Þ][A-ZÀ-ÖØ-Þ0-9 .'’-]{1,30}\s?:\s*/u, "$1")
          .replace(/^[\s♪♫#]+$/u, "")
          .replace(/\s{2,}/g, " ")
          .trim(),
      )
      .filter((l) => l !== "" && l !== "-")
      .join("\n"),
  );
}

/** Retire les balises de mise en forme (`<i>`, `<font …>`, `{\an8}`…). */
export function stripTags(track: SubtitleTrack): CleanResult {
  return mapTexts(track, (text) => text.replace(/<[^>]+>/g, "").replace(/\{\\[^}]*\}/g, ""));
}

/**
 * Corrige les chevauchements (la fin d'une réplique est ramenée au début de la suivante) puis allonge les répliques trop
 * courtes jusqu'à `minMs` sans empiéter sur la suivante.
 */
export function fixTiming(track: SubtitleTrack, minMs = MIN_CUE_MS): CleanResult {
  let changed = 0;
  const cues = track.cues.map((c) => ({ ...c }));
  for (let k = 0; k < cues.length; k++) {
    const c = cues[k];
    const next = cues[k + 1];
    const before = c.endMs;
    if (next && c.endMs > next.startMs && next.startMs > c.startMs) c.endMs = next.startMs;
    if (c.endMs - c.startMs < minMs) {
      const limit = next ? Math.max(c.endMs, next.startMs) : Infinity;
      c.endMs = Math.min(c.startMs + minMs, limit);
    }
    if (c.endMs !== before) changed++;
  }
  if (changed === 0) return { track, changed };
  return { track: { ...track, cues }, changed };
}

// ── Brouillon conservé entre deux ouvertures ──────────────────────────────────────────────────────────

/** État d'édition d'un sous-titre (piste chargée, piste modifiée, historique) : restauré à la réouverture du calage. */
export interface EditSnapshot {
  base: SubtitleTrack;
  track: SubtitleTrack;
  past: SubtitleTrack[];
  future: SubtitleTrack[];
}

/** Le brouillon correspond-il encore au fichier chargé (même nombre de répliques, mêmes extrémités) ? */
export function snapshotMatches(s: EditSnapshot, loaded: SubtitleTrack): boolean {
  const a = s.base.cues;
  const b = loaded.cues;
  if (a.length !== b.length || a.length === 0) return false;
  const same = (x: SubtitleCue, y: SubtitleCue) => x.startMs === y.startMs && x.endMs === y.endMs && x.text === y.text;
  return same(a[0], b[0]) && same(a[a.length - 1], b[b.length - 1]);
}
