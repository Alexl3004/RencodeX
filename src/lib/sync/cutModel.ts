// cutModel.ts — Studio › Couper : passages RETIRÉS de la vidéo (ms, ligne de temps de la source). Pur : aucun store.
//
// Le Rust applique les coupes à l'encodage (services::media::cuts : filtres select/aselect, sous-titres texte
// recalés) ; ici : normaliser la liste, calculer la durée finale, recaler les chapitres envoyés au job, et les aides
// de l'écran (passage sous la tête de lecture, saut pendant l'aperçu).

import type { ChapterInfo, CutRange } from "#lib/stores/types";

/** Passage le plus court accepté (un passage plus court est ignoré). */
export const MIN_CUT_MS = 100;

/** Passages triés, fusionnés, bornés à `[0, durationMs]` ; les passages trop courts sont ignorés. */
export function normalizeCuts(cuts: readonly CutRange[] | null | undefined, durationMs = Infinity): CutRange[] {
  const v = (cuts ?? [])
    .map((c) => ({ start_ms: Math.max(0, Math.round(c.start_ms)), end_ms: Math.min(durationMs, Math.round(c.end_ms)) }))
    .filter((c) => Number.isFinite(c.start_ms) && Number.isFinite(c.end_ms) && c.end_ms - c.start_ms >= MIN_CUT_MS)
    .sort((a, b) => a.start_ms - b.start_ms);
  const out: CutRange[] = [];
  for (const c of v) {
    const last = out[out.length - 1];
    if (last && c.start_ms <= last.end_ms) last.end_ms = Math.max(last.end_ms, c.end_ms);
    else out.push({ ...c });
  }
  return out;
}

/** Durée totale retirée (ms). */
export function removedMs(cuts: readonly CutRange[]): number {
  return normalizeCuts(cuts).reduce((s, c) => s + c.end_ms - c.start_ms, 0);
}

/** Position d'un instant de la source dans la sortie coupée (un instant retiré tombe sur le raccord). */
export function mapMs(t: number, cuts: readonly CutRange[]): number {
  return t - cuts.reduce((s, c) => s + Math.min(Math.max(t - c.start_ms, 0), c.end_ms - c.start_ms), 0);
}

/** Passage retiré qui contient `ms` (début inclus, fin exclue), sinon `null`. */
export function cutAt(cuts: readonly CutRange[], ms: number): CutRange | null {
  return cuts.find((c) => ms >= c.start_ms && ms < c.end_ms) ?? null;
}

/** Ajoute un passage (fusionné avec ceux qu'il touche). */
export function addCut(cuts: readonly CutRange[], a: number, b: number, durationMs = Infinity): CutRange[] {
  return normalizeCuts([...cuts, { start_ms: Math.min(a, b), end_ms: Math.max(a, b) }], durationMs);
}

/** Retire le passage d'indice `i`. */
export function removeCutAt(cuts: readonly CutRange[], i: number): CutRange[] {
  return cuts.filter((_, k) => k !== i);
}

/** Remplace le passage d'indice `i` (bords réglés à la main), puis renormalise. */
export function setCutAt(cuts: readonly CutRange[], i: number, next: CutRange, durationMs = Infinity): CutRange[] {
  return normalizeCuts(cuts.map((c, k) => (k === i ? next : c)), durationMs);
}

/** Deux listes identiques ? */
export function sameCuts(a: readonly CutRange[], b: readonly CutRange[]): boolean {
  return a.length === b.length && a.every((c, i) => c.start_ms === b[i].start_ms && c.end_ms === b[i].end_ms);
}

/**
 * Chapitres de la sortie coupée : chaque chapitre recalé, ceux qui disparaissent entièrement retirés, la fin du dernier
 * ramenée à la durée finale. `null` = rien à envoyer (aucun chapitre).
 */
export function cutChapters(chapters: readonly ChapterInfo[], cuts: readonly CutRange[], durationSecs: number): ChapterInfo[] | null {
  if (chapters.length === 0) return null;
  const n = normalizeCuts(cuts);
  const total = (durationSecs * 1000 - removedMs(n)) / 1000;
  const out: ChapterInfo[] = [];
  for (const c of chapters) {
    const s = mapMs(c.start_secs * 1000, n) / 1000;
    const e = mapMs(c.end_secs * 1000, n) / 1000;
    if (e - s < 0.001) continue;
    out.push({ start_secs: s, end_secs: Math.min(e, total), title: c.title });
  }
  return out;
}

/** « 1 min 30 s », « 12,5 s », « 1 h 02 min ». */
export function describeLength(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  if (s < 60) return `${(Math.round(s * 10) / 10).toString().replace(".", ",")} s`;
  const total = Math.round(s);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, "0")} min`;
  return sec ? `${m} min ${sec} s` : `${m} min`;
}

/** Indice du passage qui contient `ms`, bords compris (sélection après une modification), sinon `null`. */
export function cutIndexNear(cuts: readonly CutRange[], ms: number): number | null {
  const i = cuts.findIndex((c) => ms >= c.start_ms && ms <= c.end_ms);
  return i < 0 ? null : i;
}

/** Passage suivant (`dir` 1) ou précédent (`dir` −1) par rapport à `ms` ; `null` s'il n'y en a pas. Le précédent ignore
 *  le passage où l'on vient d'arriver (marge de 500 ms), pour pouvoir remonter en appuyant plusieurs fois. */
export function neighborCut(cuts: readonly CutRange[], ms: number, dir: 1 | -1): number | null {
  if (dir === 1) {
    const i = cuts.findIndex((c) => c.start_ms > ms + 1);
    return i < 0 ? null : i;
  }
  for (let i = cuts.length - 1; i >= 0; i--) if (cuts[i].start_ms < ms - 500) return i;
  return null;
}

/** Le passage `[s, e]` (ms) est-il déjà entièrement retiré ? */
export function isRemoved(cuts: readonly CutRange[], s: number, e: number): boolean {
  return cuts.some((c) => c.start_ms <= s + 1 && c.end_ms >= e - 1);
}

/** Chapitre qui contient `ms` (début inclus), sinon `null`. */
export function chapterAt(chapters: readonly ChapterInfo[], ms: number): ChapterInfo | null {
  return chapters.find((c) => ms >= c.start_secs * 1000 && ms < c.end_secs * 1000) ?? null;
}
