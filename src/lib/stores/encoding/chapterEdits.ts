// chapterEdits.ts
// Édition des chapitres d'un fichier : renommer, supprimer, ajouter à un timecode précis, décaler un début,
// fusionner avec le suivant, importer / exporter en texte, ou en générer toutes les N minutes quand la
// source n'en a pas. Pur (aucune dépendance Svelte / Tauri) → testable seul.
//
// ⚠ Pendant Rust : `chapters_ffmetadata`, `chapters_map_arg` et `active_custom_chapters` dans
//   `services/media/metadata_args.rs`. Même sémantique des deux côtés :
//   - `custom_chapters` absent / null = chapitres de la source (selon `chapters_mode`) ;
//   - liste vide = aucun chapitre en sortie ;
//   - « Supprimer les chapitres » (`chapters_mode === "remove"`) l'emporte sur toute édition ;
//   - la fin d'un chapitre est le début du suivant (le dernier va jusqu'à la fin du fichier).

import type { AppFile, ChapterInfo, ChaptersMode } from "../types";

/** Plafond de chapitres (identique à `MAX_CHAPTERS` côté ffprobe, `services/probe.rs`). */
export const MAX_CHAPTERS = 1000;
/** Intervalle de génération : bornes proposées dans l'éditeur (minutes). */
export const MIN_GENERATE_MINUTES = 1;
export const DEFAULT_GENERATE_MINUTES = 5;

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** « 1:02:03 » / « 12:03 » (secondes entières, arrondi vers le bas). */
export function formatTimecode(secs: number): string {
  const t = Math.max(0, Math.floor(Number.isFinite(secs) ? secs : 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Titre affiché d'un chapitre sans titre : « Chapitre 3 ». */
export function chapterLabel(title: string, index: number): string {
  return title.trim() || `Chapitre ${index + 1}`;
}

/**
 * Remet une liste de chapitres en ordre et recalcule les fins : chaque chapitre finit où le
 * suivant commence, le dernier à `durationSecs` (au moins son propre début).
 * Les débuts négatifs ou non finis sont écartés ; la liste est plafonnée à `MAX_CHAPTERS`.
 */
export function relinkChapters(list: readonly ChapterInfo[], durationSecs: number): ChapterInfo[] {
  const sorted = list
    .filter((c) => Number.isFinite(c.start_secs) && c.start_secs >= 0)
    .map((c) => ({ start_secs: round3(c.start_secs), end_secs: c.end_secs, title: c.title ?? "" }))
    .sort((a, b) => a.start_secs - b.start_secs)
    .slice(0, MAX_CHAPTERS);
  const total = Number.isFinite(durationSecs) ? durationSecs : 0;
  return sorted.map((c, i) => ({
    ...c,
    end_secs: round3(Math.max(c.start_secs, i + 1 < sorted.length ? sorted[i + 1].start_secs : total)),
  }));
}

/** Copie profonde (le brouillon de la fenêtre ne doit jamais partager d'objets avec le store). */
export function cloneChapters(list: readonly ChapterInfo[] | null | undefined): ChapterInfo[] {
  return (list ?? []).map((c) => ({ ...c }));
}

/** Chapitres effectifs d'un fichier : ceux édités s'il y en a, sinon ceux de la source. */
export function effectiveChapters(file: Pick<AppFile, "chapters" | "custom_chapters">): ChapterInfo[] {
  return file.custom_chapters ?? file.chapters ?? [];
}

/** Le fichier a-t-il des chapitres édités à la main ? */
export function hasChapterEdits(file: Pick<AppFile, "custom_chapters">): boolean {
  return file.custom_chapters != null;
}

/** Chapitres édités à envoyer dans le job (copie), ou `null` : source inchangée / suppression demandée. */
export function customChaptersFor(
  file: Pick<AppFile, "custom_chapters">,
  mode: ChaptersMode,
): ChapterInfo[] | null {
  if (mode === "remove" || file.custom_chapters == null) return null;
  return cloneChapters(file.custom_chapters);
}

const sameChapter = (a: ChapterInfo, b: ChapterInfo) =>
  Math.abs(a.start_secs - b.start_secs) < 0.0005 &&
  Math.abs(a.end_secs - b.end_secs) < 0.0005 &&
  (a.title ?? "").trim() === (b.title ?? "").trim();

/** Deux listes de chapitres identiques (débuts, fins et titres) ? */
export function sameChapters(a: readonly ChapterInfo[], b: readonly ChapterInfo[]): boolean {
  return a.length === b.length && a.every((c, i) => sameChapter(c, b[i]));
}

/**
 * Valeur à stocker sur le fichier après édition : `null` (= rien d'édité) quand le brouillon
 * redonne exactement les chapitres de la source, sinon le brouillon recalé.
 */
export function editedChapters(
  draft: readonly ChapterInfo[],
  source: readonly ChapterInfo[] | undefined,
  durationSecs: number,
): ChapterInfo[] | null {
  const next = relinkChapters(draft, durationSecs);
  const src = relinkChapters(source ?? [], durationSecs);
  return sameChapters(next, src) ? null : next;
}

/** Renomme le chapitre `index` (titre vide = titre retiré, affiché « Chapitre N »). */
export function renameChapter(list: readonly ChapterInfo[], index: number, title: string): ChapterInfo[] {
  return list.map((c, i) => (i === index ? { ...c, title } : { ...c }));
}

/**
 * Supprime le chapitre `index` : le précédent absorbe sa durée (via `relinkChapters`).
 * Index hors liste → liste inchangée.
 */
export function removeChapter(list: readonly ChapterInfo[], index: number, durationSecs: number): ChapterInfo[] {
  if (index < 0 || index >= list.length) return cloneChapters(list);
  return relinkChapters(list.filter((_, i) => i !== index), durationSecs);
}

/** Nombre de chapitres qu'une génération toutes les `everyMinutes` minutes produirait. */
export function generatedCount(durationSecs: number, everyMinutes: number): number {
  if (!(durationSecs > 0) || !(everyMinutes > 0)) return 0;
  const step = everyMinutes * 60;
  // Un début tombant pile sur la fin du fichier ne ferait qu'un chapitre de durée nulle.
  return Math.ceil(durationSecs / step - 1e-9);
}

/** Intervalle valide (minutes) : fini, ≥ `MIN_GENERATE_MINUTES`, et pas plus de `MAX_CHAPTERS` chapitres. */
export function isValidInterval(durationSecs: number, everyMinutes: number): boolean {
  return (
    Number.isFinite(everyMinutes) &&
    everyMinutes >= MIN_GENERATE_MINUTES &&
    generatedCount(durationSecs, everyMinutes) <= MAX_CHAPTERS
  );
}

/**
 * Génère un chapitre toutes les `everyMinutes` minutes (0:00, N:00, 2N:00…) jusqu'à la fin du fichier,
 * titrés « Chapitre 1 », « Chapitre 2 »… Liste vide si la durée ou l'intervalle est invalide.
 */
export function generateChapters(durationSecs: number, everyMinutes: number): ChapterInfo[] {
  if (!isValidInterval(durationSecs, everyMinutes)) return [];
  const count = generatedCount(durationSecs, everyMinutes);
  const step = everyMinutes * 60;
  const out: ChapterInfo[] = [];
  for (let i = 0; i < count; i++) {
    out.push({ start_secs: round3(i * step), end_secs: 0, title: `Chapitre ${i + 1}` });
  }
  return relinkChapters(out, durationSecs);
}

// ── Ajout, décalage, fusion ─────────────────────────────────────────────────────────────────────

/** Écart minimal (s) entre deux débuts de chapitres : en dessous, ils seraient confondus. */
export const MIN_CHAPTER_GAP = 0.001;

/**
 * Lit un timecode saisi à la main : `90`, `1:30`, `01:02:03`, `1:02:03.250`, `12:03,5`.
 * Renvoie des secondes (arrondies à la milliseconde) ou `null` si la saisie est invalide.
 */
export function parseTimecode(text: string): number | null {
  const m = /^(\d+)(?::(\d{1,2}))?(?::(\d{1,2}))?(?:[.,](\d{1,3})\d*)?$/.exec(text.trim());
  if (!m) return null;
  const parts = [m[1], m[2], m[3]].filter((p) => p !== undefined).map(Number);
  // « 1:30 » = 1 min 30 s ; « 1:02:03 » = 1 h 2 min 3 s ; « 90 » = 90 s.
  let secs = 0;
  if (parts.length === 1) secs = parts[0];
  else if (parts.length === 2) {
    if (parts[1] >= 60) return null;
    secs = parts[0] * 60 + parts[1];
  } else {
    if (parts[1] >= 60 || parts[2] >= 60) return null;
    secs = parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  const frac = m[4] ? Number(`0.${m[4]}`) : 0;
  const total = round3(secs + frac);
  return Number.isFinite(total) ? total : null;
}

/**
 * Décalage signé en secondes : « +2.5 », « -0:01.5 », « −90 » (le moins typographique est accepté).
 * Sans signe = positif. `null` si illisible.
 */
export function parseSignedTimecode(text: string): number | null {
  const m = /^([+\-−])?\s*(.+)$/.exec(text.trim());
  if (!m) return null;
  const abs = parseTimecode(m[2]);
  if (abs === null) return null;
  return m[1] === "-" || m[1] === "−" ? round3(-abs) : abs;
}

/** « 1:02:03.250 » : timecode complet à la milliseconde (champ de saisie, export texte). */
export function formatTimecodeMs(secs: number, alwaysHours = false): string {
  const ms = Math.max(0, Math.round((Number.isFinite(secs) ? secs : 0) * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const r = ms % 1000;
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  const base = h > 0 || alwaysHours ? `${alwaysHours ? pad(h) : h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  return r > 0 || alwaysHours ? `${base}.${pad(r, 3)}` : base;
}

/** Un début `start` est-il utilisable dans un fichier de `durationSecs` (durée inconnue = pas de borne haute) ? */
function startInRange(start: number, durationSecs: number): boolean {
  if (!Number.isFinite(start) || start < 0) return false;
  return !(durationSecs > 0) || start < durationSecs;
}

/**
 * Ajoute un chapitre débutant à `startSecs`. Le chapitre précédent est raccourci d'autant (via `relinkChapters`).
 * `null` si le début est invalide, hors du fichier, déjà pris par un autre chapitre, ou si le plafond est atteint.
 */
export function addChapter(
  list: readonly ChapterInfo[],
  startSecs: number,
  title: string,
  durationSecs: number,
): ChapterInfo[] | null {
  const start = round3(startSecs);
  if (!startInRange(start, durationSecs)) return null;
  if (list.length >= MAX_CHAPTERS) return null;
  if (list.some((c) => Math.abs(c.start_secs - start) < MIN_CHAPTER_GAP)) return null;
  return relinkChapters([...list, { start_secs: start, end_secs: 0, title: title.trim() }], durationSecs);
}

/**
 * Décale TOUS les chapitres de `deltaSecs` (négatif = plus tôt), par exemple quand la source a une introduction
 * en plus ou en moins. `null` si la liste est vide, si le décalage est nul / invalide, ou si un début sortirait du
 * fichier (avant 0 ou après la durée) : on ne supprime ni ne tronque jamais un chapitre en silence.
 */
export function shiftAllChapters(
  list: readonly ChapterInfo[],
  deltaSecs: number,
  durationSecs: number,
): ChapterInfo[] | null {
  if (list.length === 0 || !Number.isFinite(deltaSecs) || Math.abs(deltaSecs) < MIN_CHAPTER_GAP) return null;
  const moved = list.map((c) => ({ ...c, start_secs: round3(c.start_secs + deltaSecs) }));
  if (moved.some((c) => !startInRange(c.start_secs, durationSecs))) return null;
  return relinkChapters(moved, durationSecs);
}

/**
 * Décale le début du chapitre `index` à `newStartSecs`, sans changer l'ordre : le nouveau début doit rester
 * strictement entre ceux de ses voisins (le premier chapitre peut librement commencer plus tôt ou plus tard).
 * `null` si le début est invalide ou franchit un voisin ; index hors liste → `null`.
 */
export function shiftChapterStart(
  list: readonly ChapterInfo[],
  index: number,
  newStartSecs: number,
  durationSecs: number,
): ChapterInfo[] | null {
  if (index < 0 || index >= list.length) return null;
  const start = round3(newStartSecs);
  if (!startInRange(start, durationSecs)) return null;
  const sorted = relinkChapters(list, durationSecs);
  if (index >= sorted.length) return null;
  const prev = index > 0 ? sorted[index - 1].start_secs : -Infinity;
  const next = index + 1 < sorted.length ? sorted[index + 1].start_secs : Infinity;
  if (start <= prev + MIN_CHAPTER_GAP / 2 || start >= next - MIN_CHAPTER_GAP / 2) return null;
  return relinkChapters(sorted.map((c, i) => (i === index ? { ...c, start_secs: start } : c)), durationSecs);
}

/**
 * Fusionne le chapitre `index` avec le suivant : un seul chapitre, qui commence au début du premier et dure
 * jusqu'à la fin du second. Le titre du premier est conservé (celui du second s'il est vide).
 * Pas de suivant / index hors liste → liste inchangée.
 */
export function mergeWithNext(list: readonly ChapterInfo[], index: number, durationSecs: number): ChapterInfo[] {
  const sorted = relinkChapters(list, durationSecs);
  if (index < 0 || index + 1 >= sorted.length) return sorted;
  const [a, b] = [sorted[index], sorted[index + 1]];
  const merged: ChapterInfo = { ...a, title: a.title.trim() ? a.title : b.title };
  return relinkChapters([...sorted.slice(0, index), merged, ...sorted.slice(index + 2)], durationSecs);
}

// ── Copie vers un autre fichier (« même structure ») ────────────────────────────────────────────

/**
 * Comment replacer des chapitres sur un fichier de durée différente (épisodes d'une saison) :
 *  - `exact` : mêmes timecodes (utile quand seuls l'intro / le début comptent) ;
 *  - `proportional` : début × (durée cible / durée source) ;
 *  - `anchored` : un chapitre de la 1ʳᵉ moitié garde son timecode, un chapitre de la 2ᵈᵉ moitié garde sa
 *    distance à la FIN du fichier (intro en début, générique en fin d'épisode).
 */
export type ChapterCopyMode = "exact" | "proportional" | "anchored";
export const CHAPTER_COPY_MODES: readonly ChapterCopyMode[] = ["exact", "proportional", "anchored"];
export const DEFAULT_CHAPTER_COPY_MODE: ChapterCopyMode = "proportional";

export const CHAPTER_COPY_MODE_LABELS: Record<ChapterCopyMode, string> = {
  exact: "Mêmes timecodes",
  proportional: "Proportionnel à la durée",
  anchored: "Ancré au début / à la fin",
};

export const CHAPTER_COPY_MODE_HINTS: Record<ChapterCopyMode, string> = {
  exact: "Chaque chapitre garde son timecode ; ceux qui dépassent la durée du fichier sont écartés.",
  proportional: "Chaque début est multiplié par (durée du fichier ÷ durée de la source).",
  anchored: "1ʳᵉ moitié : même timecode depuis le début. 2ᵈᵉ moitié : même distance depuis la fin (intro / générique).",
};

export interface TransferredChapters {
  chapters: ChapterInfo[];
  /** Chapitres écartés : hors du fichier cible ou confondus avec un autre. */
  dropped: number;
}

/**
 * Replace les chapitres d'un fichier (`sourceDuration`) sur un autre fichier (`targetDuration`).
 * Les titres sont conservés ; les fins sont recalculées. Durée inconnue d'un côté = timecodes inchangés.
 * Liste source vide → liste vide (« aucun chapitre en sortie » est copiée telle quelle).
 */
export function transferChapters(
  list: readonly ChapterInfo[],
  sourceDuration: number,
  targetDuration: number,
  mode: ChapterCopyMode,
): TransferredChapters {
  const src = relinkChapters(list, sourceDuration);
  const known = sourceDuration > 0 && targetDuration > 0;
  const move = (start: number): number => {
    if (!known || mode === "exact") return start;
    if (mode === "proportional") return start * (targetDuration / sourceDuration);
    return start <= sourceDuration / 2 ? start : targetDuration - (sourceDuration - start);
  };

  const kept: ChapterInfo[] = [];
  let dropped = 0;
  for (const c of src) {
    const start = round3(move(c.start_secs));
    const outside = !startInRange(start, targetDuration);
    const dup = kept.some((k) => Math.abs(k.start_secs - start) < MIN_CHAPTER_GAP);
    if (outside || dup || kept.length >= MAX_CHAPTERS) {
      dropped++;
      continue;
    }
    kept.push({ start_secs: start, end_secs: 0, title: c.title });
  }
  return { chapters: relinkChapters(kept, targetDuration), dropped };
}

// ── Import / export texte ───────────────────────────────────────────────────────────────────────

/**
 * Exporte au format texte « OGM » (celui de mkvmerge / MKVToolNix), qui garde la milliseconde et les titres :
 *   CHAPTER01=00:00:00.000
 *   CHAPTER01NAME=Introduction
 * Les chapitres sans titre sont exportés sans ligne `NAME`.
 */
export function exportChaptersText(list: readonly ChapterInfo[], durationSecs = 0): string {
  const sorted = relinkChapters(list, durationSecs);
  const lines: string[] = [];
  sorted.forEach((c, i) => {
    const n = String(i + 1).padStart(2, "0");
    lines.push(`CHAPTER${n}=${formatTimecodeMs(c.start_secs, true)}`);
    const title = c.title.replace(/[\r\n]+/g, " ").trim();
    if (title) lines.push(`CHAPTER${n}NAME=${title}`);
  });
  return lines.join("\n") + (lines.length ? "\n" : "");
}

export interface ParsedChapters {
  /** Chapitres lus, triés, fins chaînées. */
  chapters: ChapterInfo[];
  /** Lignes ignorées : non reconnues, hors du fichier, ou début en double. */
  skipped: number;
}

/**
 * Lit des chapitres depuis un texte. Deux formes acceptées, détectées automatiquement :
 *  - OGM : `CHAPTER01=00:00:00.000` puis `CHAPTER01NAME=Titre` ;
 *  - une ligne par chapitre : `0:00 Introduction`, `[1:02:03] Titre`, `12:30 - Titre` (le timecode contient un « : »).
 * Les chapitres dont le début dépasse la durée (si connue) ou qui en doublonnent un autre sont comptés dans `skipped`.
 */
export function parseChaptersText(text: string, durationSecs: number): ParsedChapters {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const raw: { start: number; title: string }[] = [];
  let skipped = 0;

  const ogmTimes = new Map<string, number>();
  const ogmNames = new Map<string, string>();
  const order: string[] = [];
  const simple: { start: number; title: string }[] = [];

  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    const ogm = /^CHAPTER(\d+)(NAME)?\s*=\s*(.*)$/i.exec(t);
    if (ogm) {
      const key = String(Number(ogm[1]));
      if (ogm[2]) {
        ogmNames.set(key, ogm[3].trim());
      } else {
        const secs = parseTimecode(ogm[3]);
        if (secs === null) skipped++;
        else {
          if (!ogmTimes.has(key)) order.push(key);
          ogmTimes.set(key, secs);
        }
      }
      continue;
    }
    const m = /^[[(]?(\d+(?::\d{1,2}){1,2}(?:[.,]\d+)?)[\])]?\s*(?:[-–—|:]\s*|\s+)?(.*)$/.exec(t);
    if (m) {
      const secs = parseTimecode(m[1]);
      if (secs !== null) {
        simple.push({ start: secs, title: m[2].trim() });
        continue;
      }
    }
    skipped++;
  }

  for (const key of order) raw.push({ start: ogmTimes.get(key)!, title: ogmNames.get(key) ?? "" });
  // Les noms OGM sans timecode associé sont des lignes inutilisables.
  for (const key of ogmNames.keys()) if (!ogmTimes.has(key)) skipped++;
  raw.push(...simple);

  const kept: ChapterInfo[] = [];
  for (const r of raw.sort((a, b) => a.start - b.start)) {
    const dup = kept.some((c) => Math.abs(c.start_secs - r.start) < MIN_CHAPTER_GAP);
    if (dup || !startInRange(r.start, durationSecs) || kept.length >= MAX_CHAPTERS) {
      skipped++;
      continue;
    }
    kept.push({ start_secs: r.start, end_secs: 0, title: r.title });
  }
  return { chapters: relinkChapters(kept, durationSecs), skipped };
}
