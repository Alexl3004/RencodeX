// Modèle pur de la modale de calage des sous-titres (Phase 4) : aucun Svelte, aucun Tauri, aucun état.
// Tout ce qui se décide (bornes, formats, recherche, avant/après, réglages d'affichage) vit ici pour être
// testé sans rendu. Le calcul de re-minutage reste celui de `subtitleModel.ts` (rien n'est réimplémenté).

import { EXT_OFFSET_MAX_MS } from "../stores/files/externalSub";
import {
  SCALE_MAX,
  SCALE_MIN,
  activeCues,
  retimeTrack,
  type SubtitleCue,
  type SubtitleTrack,
} from "./subtitleModel";
import type { SaveOptions, SaveOutputPath } from "./saveModel";

// ── Bornes ───────────────────────────────────────────────────────────────────

/** Décalage accepté : ±10 min (même borne que `offset_ms` des sous-titres externes). */
export const OFFSET_MAX_MS = EXT_OFFSET_MAX_MS;

export type Validation = { ok: true } | { ok: false; error: string };

export function validateOffset(ms: number): Validation {
  if (!Number.isFinite(ms)) return { ok: false, error: "Le décalage doit être un nombre." };
  if (Math.abs(ms) > OFFSET_MAX_MS) {
    return { ok: false, error: `Décalage hors plage : ±${OFFSET_MAX_MS / 60_000} minutes au maximum.` };
  }
  return { ok: true };
}

export function validateScale(scale: number): Validation {
  if (!Number.isFinite(scale)) return { ok: false, error: "L'échelle doit être un nombre." };
  if (scale < SCALE_MIN || scale > SCALE_MAX) {
    return { ok: false, error: `Échelle hors plage : entre ${SCALE_MIN} et ${SCALE_MAX}.` };
  }
  return { ok: true };
}

// ── Formats de temps ─────────────────────────────────────────────────────────

const pad = (n: number, w: number) => String(n).padStart(w, "0");

/** `HH:MM:SS,mmm` (format SRT). Valeur non finie ou négative → 0. */
export function formatTimestamp(ms: number): string {
  const t = Number.isFinite(ms) && ms > 0 ? Math.round(ms) : 0;
  const h = Math.floor(t / 3_600_000);
  const m = Math.floor((t % 3_600_000) / 60_000);
  const s = Math.floor((t % 60_000) / 1000);
  return `${pad(h, 2)}:${pad(m, 2)}:${pad(s, 2)},${pad(t % 1000, 3)}`;
}

/**
 * Saisie « Aller à » : `HH:MM:SS.mmm`, `HH:MM:SS,mmm`, `MM:SS`, `MM:SS.mmm` ou secondes (`90.5`).
 * Renvoie des ms, ou `null` si la saisie est illisible.
 */
export function parseTimeInput(input: string): number | null {
  const s = input.trim().replace(",", ".");
  if (!s) return null;
  const parts = s.split(":");
  if (parts.length > 3 || parts.some((p) => !/^\d+(\.\d+)?$/.test(p))) return null;
  const nums = parts.map(Number);
  const secs = nums.reduce((acc, n) => acc * 60 + n, 0);
  return Number.isFinite(secs) ? Math.round(secs * 1000) : null;
}

/** Seconde entière servant de clé de cache à l'aperçu (`generate_thumbnail` travaille à la seconde). */
export const thumbSecond = (ms: number): number => Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));

/** Argument `timestamp` (`HH:MM:SS`) de `generate_thumbnail`. */
export function thumbTimestamp(ms: number): string {
  const sec = thumbSecond(ms);
  return `${pad(Math.floor(sec / 3600), 2)}:${pad(Math.floor((sec % 3600) / 60), 2)}:${pad(sec % 60, 2)}`;
}

// ── Avant / après ────────────────────────────────────────────────────────────

export interface BeforeAfter {
  beforeStart: number;
  afterStart: number;
  beforeEnd: number;
  afterEnd: number;
}

/** Même formule que `retimeTrack` : `t' = max(0, round(t × scale + offset))`. */
export function computeBeforeAfter(cue: Pick<SubtitleCue, "startMs" | "endMs">, offsetMs: number, scale: number): BeforeAfter {
  const map = (t: number) => Math.max(0, Math.round(t * scale + offsetMs));
  const afterStart = map(cue.startMs);
  return {
    beforeStart: cue.startMs,
    afterStart,
    beforeEnd: cue.endMs,
    afterEnd: Math.max(afterStart, map(cue.endMs)),
  };
}

export interface SyncState {
  currentTrack: SubtitleTrack;
  /** Index (dans `currentTrack.cues`) de la première réplique active à `timeMs`, ou -1. */
  activeCueIndex: number;
  /** Avant/après de la réplique sélectionnée, à défaut de la réplique active ; `null` si aucune. */
  beforeAfter: BeforeAfter | null;
}

/** Index de la première réplique active de `track` à `timeMs` (-1 si aucune). */
export function activeIndexAt(track: SubtitleTrack, timeMs: number): number {
  const first = activeCues(track, timeMs)[0];
  return first ? track.cues.indexOf(first) : -1;
}

/**
 * État dérivé du calage. `retimeTrack` conserve le nombre et l'ordre des répliques : l'index d'une réplique est
 * donc le même dans la piste d'origine et dans la piste calée.
 * `scale` / `offsetMs` hors bornes → `RangeError` (le store valide avant d'appeler).
 */
export function buildSyncState(
  originalTrack: SubtitleTrack,
  offsetMs: number,
  scale: number,
  timeMs = 0,
  selectedIndex: number | null = null,
  /** Temps de la vidéo en lecture : quand il est fourni, il PRIME sur `timeMs` (la vidéo fait référence). */
  videoTimeMs: number | null = null,
): SyncState {
  if (videoTimeMs !== null && Number.isFinite(videoTimeMs)) timeMs = videoTimeMs;
  const v = validateScale(scale);
  if (!v.ok) throw new RangeError(v.error);
  const o = validateOffset(offsetMs);
  if (!o.ok) throw new RangeError(o.error);
  const currentTrack = retimeTrack(originalTrack, { scale, offsetMs });
  const activeCueIndex = activeIndexAt(currentTrack, timeMs);
  const ref = selectedIndex !== null && selectedIndex >= 0 && selectedIndex < originalTrack.cues.length ? selectedIndex : activeCueIndex;
  const beforeAfter = ref >= 0 ? computeBeforeAfter(originalTrack.cues[ref], offsetMs, scale) : null;
  return { currentTrack, activeCueIndex, beforeAfter };
}

export const isDirty = (offsetMs: number, scale: number): boolean => offsetMs !== 0 || scale !== 1;

/** « Ajouter au fichier » passe par `offset_ms` (ffmpeg `-itsoffset`) : une échelle ne s'exprime pas ainsi. */
export function canAddToFile(offsetMs: number, scale: number): boolean {
  return scale === 1 && validateOffset(offsetMs).ok;
}

// ── Liste des répliques ──────────────────────────────────────────────────────

export interface CueRow {
  cue: SubtitleCue;
  /** Position dans la piste (stable, même filtrée). */
  index: number;
}

/** Texte lisible d'une réplique : balises SRT (`<i>`) et codes ASS (`{\an8}`) retirés, lignes jointes par « ⏎ ». */
export function cueLine(text: string): string {
  return cueLines(text).join(" ⏎ ");
}

export function cueLines(text: string): string[] {
  return text
    .replace(/\{\\[^}]*\}/g, "")
    .replace(/<[^>]+>/g, "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Filtre par sous-chaîne (insensible à la casse et aux accents). Requête vide → toutes les répliques. */
export function filterCues(cues: readonly SubtitleCue[], query: string): CueRow[] {
  const q = fold(query.trim());
  const rows = cues.map((cue, index) => ({ cue, index }));
  if (!q) return rows;
  return rows.filter((r) => fold(cueLine(r.cue.text)).includes(q));
}

function fold(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

// ── Langues du pied de modale ────────────────────────────────────────────────

/** Langues proposées en accès direct (codes de l'app, ISO 639-2/B) ; les autres passent par « Autre ». */
export const LANG_QUICK = ["fre", "eng", "jpn", "ger", "spa", "ita"] as const;

const ISO1_TO_APP: Record<string, string> = {
  fr: "fre", en: "eng", ja: "jpn", de: "ger", es: "spa", it: "ita", pt: "por", ru: "rus", ko: "kor", zh: "chi",
};

/** Code OpenSubtitles (`fr`, `pt-BR`, `zh-CN`…) → code de l'app (`fre`…). Inconnu → `null`. */
export function appLangFromOpenSubtitles(code: string): string | null {
  const base = code.trim().toLowerCase().split(/[-_]/)[0];
  return ISO1_TO_APP[base] ?? (/^[a-z]{3}$/.test(base) ? base : null);
}

/** Saisie libre du champ « Autre » : 3 lettres minuscules, sinon `null`. */
export function normalizeLangCode(input: string): string | null {
  const c = input.trim().toLowerCase();
  return /^[a-z]{3}$/.test(c) ? c : null;
}

// ── Réglages d'affichage de l'aperçu (jamais persistés, jamais écrits dans le SRT) ─────────────────────

export type DisplaySize = "sm" | "md" | "lg" | "xl";
export type DisplayColor = "white" | "yellow" | "cyan" | "red";
export type DisplayBackground = "none" | "soft" | "solid";
export type DisplayPosition = "bottom" | "middle" | "top";

export interface DisplaySettings {
  size: DisplaySize;
  color: DisplayColor;
  background: DisplayBackground;
  position: DisplayPosition;
  outline: boolean;
}

export const DISPLAY_DEFAULTS: Readonly<DisplaySettings> = {
  size: "md",
  color: "white",
  background: "soft",
  position: "bottom",
  outline: true,
};

export const DISPLAY_SIZE_PX: Record<DisplaySize, number> = { sm: 14, md: 18, lg: 24, xl: 32 };

export const DISPLAY_OPTIONS = {
  size: [
    { id: "sm", label: "Petit" }, { id: "md", label: "Normal" }, { id: "lg", label: "Grand" }, { id: "xl", label: "Très grand" },
  ],
  color: [
    { id: "white", label: "Blanc" }, { id: "yellow", label: "Jaune" }, { id: "cyan", label: "Cyan" }, { id: "red", label: "Rouge" },
  ],
  background: [
    { id: "none", label: "Aucun" }, { id: "soft", label: "Semi-transparent" }, { id: "solid", label: "Plein noir" },
  ],
  position: [
    { id: "bottom", label: "Bas" }, { id: "middle", label: "Milieu" }, { id: "top", label: "Haut" },
  ],
} as const;

// ── Calage à deux points ─────────────────────────────────────────────────────

export interface TwoPointDraft {
  /** Index de la réplique (piste d'origine) ; `null` = pas encore choisie. */
  cueIndex: number | null;
  /** Saisie de l'instant vidéo (voir `parseTimeInput`). */
  time: string;
}

/** Instants lus d'un brouillon de calage à deux points, ou message d'erreur (saisie utilisateur). */
export function readTwoPointDrafts(
  track: SubtitleTrack,
  p1: TwoPointDraft,
  p2: TwoPointDraft,
): { cue1: { startMs: number }; video1Ms: number; cue2: { startMs: number }; video2Ms: number } | { error: string } {
  const cue = (p: TwoPointDraft) => (p.cueIndex !== null ? track.cues[p.cueIndex] : undefined);
  const c1 = cue(p1);
  const c2 = cue(p2);
  if (!c1 || !c2) return { error: "Choisissez une réplique pour chacun des deux points." };
  const v1 = parseTimeInput(p1.time);
  const v2 = parseTimeInput(p2.time);
  if (v1 === null || v2 === null) return { error: "Saisissez un instant vidéo valide (HH:MM:SS.mmm) pour chaque point." };
  return { cue1: { startMs: c1.startMs }, video1Ms: v1, cue2: { startMs: c2.startMs }, video2Ms: v2 };
}

// ── Presets fps ──────────────────────────────────────────────────────────────

export const FPS_PRESETS = [
  { id: "23.976>25", from: 23.976, to: 25, label: "23,976 → 25" },
  { id: "25>23.976", from: 25, to: 23.976, label: "25 → 23,976" },
  { id: "24>25", from: 24, to: 25, label: "24 → 25" },
  { id: "25>24", from: 25, to: 24, label: "25 → 24" },
  { id: "23.976>24", from: 23.976, to: 24, label: "23,976 → 24" },
  { id: "24>23.976", from: 24, to: 23.976, label: "24 → 23,976" },
] as const;

// ─── Enregistrement (Phase 7) ────────────────────────────────────────────────

/** État du pied de la modale utile à l'enregistrement. */
export interface FooterState {
  lang: string;
  title: string;
  forced: boolean;
  sdh: boolean;
  outputPath: SaveOutputPath;
  customDir?: string;
}

/** `SaveOptions` depuis le pied de la modale. `overwrite` est faux par défaut (numérotation automatique). */
export function buildSaveOptions(footer: FooterState, overwrite = false): SaveOptions {
  return {
    language: footer.lang.trim() || "und",
    title: footer.title.trim(),
    forced: footer.forced,
    sdh: footer.sdh,
    outputPath: footer.outputPath,
    customDir: footer.outputPath === "custom" ? footer.customDir : undefined,
    overwrite,
  };
}
