// rowSignals.ts — ce que les cellules d'une ligne du tableau affichent (A2b). Pur : aucune
// dépendance Svelte / Tauri, donc testable seul. `FileRow.svelte` ne fait que le rendre.
//
//  - Statut : UN seul signal (icône + infobulle), choisi par priorité (`pickStatusSignal`).
//  - Type de média : libellé court + libellé complet (`mediaKindBadge`), + marqueur de source (`detectionMarker`).
//  - Codec : texte court de la vidéo source (`codecShortLabel`).
//  - Audio / Sous-titres : badge `A{n}` / `S{n}` + infobulle des langues (`trackCountBadge`).

import type { AppFile, VerifyReport } from "#lib/stores/types";
import { PROFILE_LABELS, type ProfileKey } from "#lib/stores/encoding/contentProfiles";
import { sourceVideoInfo } from "#lib/stores/encoding/autoPreset";
import { verifyTooltip } from "#lib/stores/encoding/verify";
import { resolveDetection } from "#lib/stores/files/resolveDetection";
import type { ColumnId } from "./columns";
import { langName } from "#lib/stores/naming";

// ── Disposition ──────────────────────────────────────────────────────────────

/** Alignement du contenu, partagé par l'en-tête et les lignes pour qu'ils restent alignés. */
export type ColumnAlign = "start" | "center" | "end";
export const COLUMN_ALIGN: Readonly<Record<ColumnId, ColumnAlign>> = {
  name: "start",
  status: "center",
  size: "end",
  mediaKind: "center",
  codec: "center",
  audio: "center",
  subs: "center",
};

/** Libellé affiché dans l'en-tête quand le libellé complet (`ColumnDef.label`) ne tient pas. */
export const COLUMN_HEADER_LABEL: Readonly<Partial<Record<ColumnId, string>>> = {
  mediaKind: "Type",
  subs: "Sub",
};

// ── Statut : signal unique ───────────────────────────────────────────────────

/** Du plus au moins prioritaire. Un seul est affiché par ligne. */
export const STATUS_SIGNAL_KINDS = [
  "error",         // 1. Erreur / échec
  "verifyFailed",  // 2. Vérification en échec
  "presetMissing", // 3. Préréglage introuvable
  "copyWarning",   // 4. Alerte copie / H.264
  "quality",       // 5. Qualité (VMAF / SSIM sous le seuil)
  "trackWarning",  // 6. Warning de piste (agrégé)
] as const;
export type StatusSignalKind = (typeof STATUS_SIGNAL_KINDS)[number];

export type StatusSignalTone = "danger" | "warn";

export interface StatusSignal {
  kind: StatusSignalKind;
  tone: StatusSignalTone;
  /** Message de l'infobulle (plusieurs lignes possibles, séparées par « \n »). */
  message: string;
}

export interface StatusSignalInput {
  status: AppFile["status"];
  /** Résumé de l'échec (`summarizeFailure`) — seulement pour `status === "error"`. */
  failure?: { short: string; detail: string } | null;
  verify?: VerifyReport | null;
  /** `filePresetCell(...).missing` : le préréglage propre au fichier n'existe plus. */
  presetMissing?: boolean;
  presetMissingMessage?: string;
  /** `getCopyWarning(...)`. */
  copyWarn?: { title: string } | null;
  /** `getCodecBadge(...)` : H.264 (et HDR perdu). */
  codecBadge?: { title: string; hdrWarn?: { title: string } | null } | null;
  /**
   * Warning de piste agrégé. Pas encore alimenté en A2b : la logique vit dans `TrackPanel.svelte`
   * (extraction prévue en B2). Le slot existe pour que la priorité soit déjà définitive.
   */
  trackWarning?: string | null;
}

/** Contrôle « qualité » d'un rapport de vérification, s'il est à l'état d'avertissement. */
function qualityCheckMessage(verify: VerifyReport | null | undefined): string | null {
  const c = verify?.checks.find((k) => k.id === "quality" && k.status !== "ok");
  return c ? c.message : null;
}

/**
 * Signal à afficher dans la colonne Statut, ou `null` (le texte de statut habituel s'affiche).
 * Ordre : erreur > vérification en échec > préréglage introuvable > alerte copie / H.264 >
 * qualité sous le seuil > warning de piste.
 */
export function pickStatusSignal(i: StatusSignalInput): StatusSignal | null {
  if (i.status === "error") {
    return {
      kind: "error",
      tone: "danger",
      message: i.failure ? `${i.failure.short}\n${i.failure.detail}` : "Échec de l'encodage",
    };
  }
  if (i.verify?.status === "failed") {
    return { kind: "verifyFailed", tone: "danger", message: verifyTooltip(i.verify) };
  }
  if (i.presetMissing) {
    return {
      kind: "presetMissing",
      tone: "warn",
      message: i.presetMissingMessage ?? "Le préréglage choisi pour ce fichier n'existe plus : les réglages globaux s'appliquent.",
    };
  }
  if (i.copyWarn || i.codecBadge) {
    const lines = i.copyWarn
      ? [i.copyWarn.title]
      : [i.codecBadge!.title, ...(i.codecBadge!.hdrWarn ? [i.codecBadge!.hdrWarn.title] : [])];
    return { kind: "copyWarning", tone: "warn", message: lines.join("\n") };
  }
  const q = qualityCheckMessage(i.verify);
  if (q) return { kind: "quality", tone: "warn", message: q };
  if (i.trackWarning) return { kind: "trackWarning", tone: "warn", message: i.trackWarning };
  return null;
}

/**
 * Le signal remplace-t-il le texte de statut ? Non pendant le travail en direct (analyse,
 * encodage, extraction) : la progression n'est pas un « signal », elle reste visible.
 */
export function signalReplacesStatusText(
  file: Pick<AppFile, "status" | "sub_extract_status">,
  isCurrentEncoding: boolean,
): boolean {
  if (isCurrentEncoding) return false;
  if (file.status === "analysing") return false;
  if (file.sub_extract_status === "paused" || file.sub_extract_status === "extracting") return false;
  return true;
}

// ── Type de média ────────────────────────────────────────────────────────────

const MEDIA_KIND_SHORT: Record<ProfileKey, string> = {
  movie: "Film",
  series: "Série",
  anime: "Animé",
  animation_movie: "Film anim.",
  animation_series: "Série anim.",
};

/** Badge court (« Film anim. ») + libellé complet pour l'infobulle (« Film d'animation »). */
export function mediaKindBadge(key: ProfileKey): { label: string; title: string } {
  return { label: MEDIA_KIND_SHORT[key], title: PROFILE_LABELS[key] };
}

/**
 * Marqueur de source du type de contenu, collé au badge de type (option A : glyphes texte, pas d'icône).
 * `glyph` est décoratif (`aria-hidden`) ; `label` est le nom accessible ET l'infobulle.
 */
export interface DetectionMarker {
  glyph: "✓" | "✎" | "?";
  label: string;
}

/**
 * Lecture seule de `resolveDetection(file).source` : aucune décision n'est prise ici.
 *  - `remote`    → « ✓ » : confirmé par la base TMDB ;
 *  - `override`  → « ✎ » : corrigé à la main ;
 *  - `heuristic` → aucun marqueur (état normal), SAUF base injoignable (`remote_state === "unreachable"`) → « ? ».
 */
export function detectionMarker(file: Parameters<typeof resolveDetection>[0]): DetectionMarker | null {
  const { source } = resolveDetection(file);
  if (source === "remote") return { glyph: "✓", label: "Type confirmé par la base TMDB" };
  if (source === "override") return { glyph: "✎", label: "Type corrigé manuellement" };
  if (file.remote_state === "unreachable") {
    return { glyph: "?", label: "Non vérifié : la base TMDB est injoignable, type estimé d'après le nom et les pistes" };
  }
  return null;
}

// ── Codec vidéo source ───────────────────────────────────────────────────────

const CODEC_SHORT: Record<string, string> = {
  hevc: "HEVC",
  h264: "H.264",
  av1: "AV1",
  vp9: "VP9",
  mpeg4: "MPEG-4",
};

/**
 * Codec vidéo de la source, en texte court. Codec reconnu → libellé usuel ; sinon le nom brut du
 * flux en majuscules (« VC1 ») ; « — » tant que le fichier n'est pas analysé ou sans vidéo.
 */
export function codecShortLabel(file: Pick<AppFile, "streams">): string {
  const streams = file.streams ?? [];
  const bucket = sourceVideoInfo(streams).codec;
  if (bucket) return CODEC_SHORT[bucket] ?? bucket.toUpperCase();
  const raw = streams.find((s) => s.codec_type === "video")?.codec_name;
  return raw ? raw.toUpperCase() : "—";
}

// ── Audio / Sous-titres ──────────────────────────────────────────────────────

export interface TrackCountBadge {
  /** « A2 », « S0 »… */
  text: string;
  /** Vrai si n = 0 : badge grisé. */
  empty: boolean;
  /** Infobulle : langues (« FRE · ENG ») + précisions éventuelles. */
  title: string;
}

/**
 * Badge `A{n}` / `S{n}`. `langs` = langues effectives de la colonne (déjà triées), `n` = nombre de
 * langues distinctes — pas de pistes : la colonne parle des langues, comme son infobulle.
 * `excluded` : langues présentes dans la source mais pas dans la sortie (listées à part).
 * `note` : ex. « pistes personnalisées », ajoutée à la fin de la liste des langues.
 */
export function trackCountBadge(
  prefix: "A" | "S",
  langs: readonly string[],
  opts: { excluded?: readonly string[]; note?: string } = {},
): TrackCountBadge {
  const n = langs.length;
  const noun = prefix === "A" ? "audio" : "sous-titre";
  const up = (l: readonly string[]) => l.map((x) => `${langName(x.toLowerCase())} (${x.toUpperCase()})`).join(" · ");
  let title = n === 0 ? `Aucune piste ${noun}` : up(langs);
  if (opts.note) title += ` — ${opts.note}`;
  if (opts.excluded && opts.excluded.length > 0) title += `\nExclues de la sortie : ${up(opts.excluded)}`;
  return { text: `${prefix}${n}`, empty: n === 0, title };
}

// ── Étiquettes de langue (colonnes Audio / Sous-titres) ──────────────────────

export interface LangChip {
  /** Code en minuscules, affiché tel quel en texte (« fre », « eng », « und »). */
  code: string;
  /** Langue présente dans la source mais absente de la sortie : étiquette grisée. */
  excluded: boolean;
  /** Nom complet (« Français »), pour l'infobulle de l'étiquette. */
  name: string;
}

export interface LangChips {
  chips: LangChip[];
  /** Nombre de langues masquées faute de place (« +2 »). 0 = tout tient. */
  more: number;
  /** Infobulle : toutes les langues, puis celles exclues de la sortie / la précision éventuelle. */
  title: string;
  /** Aucune langue (colonne vide : tiret). */
  empty: boolean;
}

/** Largeur approximative (px) d'une étiquette de 3 lettres + espacement, utilisée pour décider combien tiennent. */
export const LANG_CHIP_PX = 28;
/** Marge intérieure horizontale d'une cellule (2 × 8 px). */
export const CELL_PAD_PX = 16;

/** Nombre d'étiquettes qui tiennent dans une colonne de `widthPx` (au moins 1). */
export function langChipCapacity(widthPx: number): number {
  if (!Number.isFinite(widthPx)) return 1;
  return Math.max(1, Math.floor((widthPx - CELL_PAD_PX) / LANG_CHIP_PX));
}

/**
 * Étiquettes de langue d'une colonne. `langs` = langues effectives (déjà triées), `excluded` = celles
 * qui ne seront pas dans la sortie. Si tout ne tient pas dans `capacity`, la dernière place devient
 * « +N » (les langues actives passent avant les exclues).
 */
export function langChips(
  langs: readonly string[],
  opts: { excluded?: readonly string[]; note?: string; capacity?: number; noun?: "audio" | "sous-titre" } = {},
): LangChips {
  const excl = new Set(opts.excluded ?? []);
  const up = (l: readonly string[]) => l.map((x) => x.toUpperCase()).join(" · ");
  const noun = opts.noun ?? "audio";
  let title = langs.length === 0 ? `Aucune piste ${noun}` : up(langs);
  if (opts.note) title += ` — ${opts.note}`;
  if (excl.size > 0) title += `\nExclues de la sortie : ${up([...excl])}`;

  const ordered = [...langs.filter((l) => !excl.has(l)), ...langs.filter((l) => excl.has(l))];
  const cap = Math.max(1, opts.capacity ?? ordered.length);
  const fits = ordered.length <= cap;
  const shown = fits ? ordered : ordered.slice(0, Math.max(1, cap - 1));
  return {
    chips: shown.map((l) => ({ code: l.toLowerCase(), excluded: excl.has(l), name: langName(l.toLowerCase()) })),
    more: ordered.length - shown.length,
    title,
    empty: langs.length === 0,
  };
}
