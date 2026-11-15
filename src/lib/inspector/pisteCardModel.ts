// pisteCardModel.ts — logique pure de `PisteCard.svelte` (lot B2b-2).
//
// Types des callbacks de la carte + règles d'affichage (quels drapeaux, quels écarts, quel codec).
// Aucune dépendance Svelte / Tauri / store : testable seul, comme le reste de `lib/inspector/`.

import { ATTR_FLAGS } from "#lib/stores/encoding/trackEdits";
import type { TrackDelta } from "./trackDelta";
import type { TrackView } from "./tracksModel";

/** Drapeaux d'une piste ; mêmes noms que les `field` de `computeDelta` (hors `included`, `codec`). */
export type TrackFlag = "default" | "forced" | "commentary" | "original" | "sdh" | "ad";

/**
 * Correction groupée émise par la carte. La langue n'y figure pas : elle passe par `onLangChange`
 * (elle déclenche une surcharge de langue côté store, avec ses propres règles d'inclusion).
 * Les valeurs sont ABSOLUES (jamais « bascule ») : appliquer deux fois le même patch est sans effet.
 */
export type TrackEditPatch = {
  title?: string;
  flags?: Partial<Record<TrackFlag, boolean>>;
};

export type PisteCardMode = "before" | "after" | "diff";

// ── Drapeaux ─────────────────────────────────────────────────────────────────

/** Ordre d'affichage = ordre de `computeDelta`. */
export const FLAG_ORDER: readonly TrackFlag[] = ["default", "forced", "commentary", "original", "sdh", "ad"];

/** Champ d'attribut du store pour les drapeaux qui en ont un (libellés réutilisés, pas dupliqués). */
const ATTR_OF: Partial<Record<TrackFlag, (typeof ATTR_FLAGS)[number]["field"]>> = {
  commentary: "commentary",
  original: "original",
  sdh: "hearing_impaired",
  ad: "visual_impaired",
};

export interface FlagDef {
  flag: TrackFlag;
  /** Libellé court (pastille). */
  short: string;
  /** Libellé complet (éditeur, infobulle). */
  label: string;
  hint: string;
}

export function flagDef(flag: TrackFlag): FlagDef {
  const attr = ATTR_OF[flag];
  if (attr) {
    const a = ATTR_FLAGS.find((x) => x.field === attr)!;
    return { flag, short: a.short, label: a.label, hint: a.hint };
  }
  return flag === "default"
    ? { flag, short: "Défaut", label: "Par défaut", hint: "Piste lue par défaut par le lecteur" }
    : { flag, short: "Forcé", label: "Forcé", hint: "Piste affichée / jouée même sans choix de l'utilisateur" };
}

/** Drapeaux éditables d'un type de piste. La vidéo n'en a aucun (langue et titre seulement). */
export function applicableFlags(kind: TrackView["kind"]): TrackFlag[] {
  if (kind === "video") return [];
  return FLAG_ORDER.filter((f) => {
    const attr = ATTR_OF[f];
    return !attr || (ATTR_FLAGS.find((a) => a.field === attr)!.kinds as readonly string[]).includes(kind);
  });
}

export function flagValue(t: TrackView, flag: TrackFlag): boolean {
  switch (flag) {
    case "default": return t.isDefault;
    case "forced": return t.isForced;
    case "commentary": return t.isCommentary;
    case "original": return t.isOriginal;
    case "sdh": return t.isSdh;
    case "ad": return t.isAudioDescription;
  }
}

// ── Écarts (mode « diff ») ───────────────────────────────────────────────────

/** Écart d'un champ, ou `undefined`. */
export function deltaOf(delta: readonly TrackDelta[] | undefined, field: string): TrackDelta | undefined {
  return delta?.find((d) => d.field === field);
}

export type ChipStatus =
  /** Drapeau actif, inchangé. */
  | "on"
  /** Drapeau actif, posé par la modification (mode diff). */
  | "added"
  /** Drapeau actif dans « avant », retiré par la modification (mode diff) : affiché barré. */
  | "removed";

export interface FlagChip extends FlagDef {
  status: ChipStatus;
}

/**
 * Pastilles de la ligne 3 : uniquement les drapeaux à `true` (décision 8). Seule exception, en mode
 * « diff » : un drapeau RETIRÉ (true → false) reste visible, barré — sinon la suppression passerait
 * inaperçue. Sans écart (ou hors diff), aucune pastille n'est « added » / « removed ».
 */
export function flagChips(t: TrackView, mode: PisteCardMode, delta?: readonly TrackDelta[]): FlagChip[] {
  const out: FlagChip[] = [];
  for (const flag of FLAG_ORDER) {
    const d = mode === "diff" ? deltaOf(delta, flag) : undefined;
    const on = flagValue(t, flag);
    if (on) out.push({ ...flagDef(flag), status: d ? "added" : "on" });
    else if (d && d.from === true && d.to === false) out.push({ ...flagDef(flag), status: "removed" });
  }
  return out;
}

// ── En-tête ──────────────────────────────────────────────────────────────────

export const KIND_LETTER: Record<TrackView["kind"], string> = { video: "V", audio: "A", subtitle: "S" };
export const KIND_LABEL: Record<TrackView["kind"], string> = { video: "Vidéo", audio: "Audio", subtitle: "Sous-titres" };

/**
 * En-têtes de groupe du tableau des pistes (Vidéo / Audio / Sous-titres) : pour chaque position qui ouvre une série de
 * pistes de même type, le type et la taille de la série. Les pistes gardent l'ordre reçu (celui de la sortie) : aucun
 * regroupement n'est imposé, une source entrelacée donne simplement plusieurs séries. Vide quand il n'y a qu'un seul type
 * (un en-tête unique n'apprendrait rien).
 */
export function kindHeads(tracks: readonly { kind: TrackView["kind"] }[]): Map<number, { kind: TrackView["kind"]; count: number }> {
  const heads = new Map<number, { kind: TrackView["kind"]; count: number }>();
  if (new Set(tracks.map((t) => t.kind)).size < 2) return heads;
  let start = -1;
  tracks.forEach((t, i) => {
    if (i === 0 || tracks[i - 1].kind !== t.kind) {
      start = i;
      heads.set(i, { kind: t.kind, count: 1 });
    } else {
      heads.get(start)!.count++;
    }
  });
  return heads;
}

/** Code de langue affiché : vide ≡ « und » (même équivalence que `computeDelta`). */
export const langCode = (lang: string): string => (lang.trim() === "" ? "und" : lang.trim());

/** Code affiché avec la région, façon BCP 47 : « fre-CA » (sans région : « fre »). */
export const langTag = (lang: string, region: string): string =>
  region ? `${langCode(lang)}-${region}` : langCode(lang);

let regionNames: Intl.DisplayNames | null | undefined;

/** Nom français d'une région (« CA » → « Canada ») ; le code tel quel si Intl ne le connaît pas. */
export function regionName(code: string): string {
  try {
    regionNames ??= typeof Intl !== "undefined" && "DisplayNames" in Intl ? new Intl.DisplayNames(["fr"], { type: "region" }) : null;
    return regionNames?.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

/** Libellé de langue avec la région : « Français (Canada) » (sans région : libellé seul). */
export const langLabelWithRegion = (label: string, region: string): string =>
  region ? `${label} (${regionName(region)})` : label;

/** Régions proposées dans les propriétés d'une piste audio (mêmes que les règles de piste par défaut). */
export const REGION_CHOICES = ["FR", "CA", "BE", "CH"] as const;

/**
 * Codec affiché. « Avant » : codec de la source seul. « Après » / « diff » : codec de SORTIE pour l'audio
 * et les sous-titres (AC-3 → AAC…) ; pour la vidéo ré-encodée, la transformation « H264 → HEVC »
 * (un codec identique ou une vidéo copiée n'affiche que le codec).
 */
export function displayCodec(t: TrackView, mode: PisteCardMode): string {
  if (mode === "before") return t.codec;
  if (t.kind === "video") return t.output.changed ? `${t.codec} → ${t.output.text}` : t.codec;
  return t.output.text;
}

/** Une piste hors de la sortie (audio / sous-titre non retenu) : la vidéo est toujours incluse. */
export const isExcluded = (t: TrackView): boolean => t.kind !== "video" && !t.included;

/** Texte de l'infobulle d'avertissement (messages de `trackWarnings.ts` fournis par le parent). */
export function warningTip(messages: readonly string[] | undefined): string {
  return messages && messages.length > 0 ? messages.join("\n") : "Cette piste porte un avertissement.";
}

/** Affichage d'une valeur de delta (langue, titre, codec). */
export const fmtDelta = (v: unknown): string => (typeof v === "string" ? v : String(v ?? ""));

// ── Éditeurs ─────────────────────────────────────────────────────────────────

/** Éditeurs visibles : carte éditable, dépliée, et pas en mode « avant » (état source, non modifiable). */
export const showEditors = (editable: boolean, expanded: boolean, mode: PisteCardMode): boolean =>
  editable && expanded && mode !== "before";

/**
 * Codes proposés par le sélecteur de langue : ceux que le projet connaît (`LANG_ORDER`, ordre du
 * tableau) + la langue actuelle de la piste si elle n'en fait pas partie (ex. « fil », « und » vide).
 */
export function langOptions(known: readonly string[], current: string): string[] {
  const cur = langCode(current);
  return known.includes(cur) ? [...known] : [...known, cur];
}
