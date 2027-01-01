// fileSettingsModel.ts — fenêtre « Paramètres d'encodage » (réglages propres à un fichier) : ce qui la concerne selon le
// contenu des fichiers choisis, et report du brouillon sur chacun d'eux. Pur → testable seul.
//
// La fenêtre ne montre que ce qui a un effet sur ces fichiers. Les pistes « par défaut » (langue audio, sous-titres) n'y
// sont pas : elles se règlent dans l'onglet Pistes, chaque fichier garde donc les siennes.

import type { AppFile } from "../types";
import type { EncodeSettings } from "./filePreset";
import { getRule, KNOWN_CODECS } from "./audioCodecTable";
import { SPEED_LABELS } from "./presetCompare";

export interface SettingsScope {
  /** Codecs audio présents (id = clé des règles), avec leur nombre de pistes, dans l'ordre d'apparition. */
  audio: { id: string; label: string; tracks: number }[];
  /** Piste audio externe ajoutée au Studio : elle peut être réencodée, le débit la concerne. */
  externalAudio: boolean;
  dolbyVision: boolean;
  chapters: boolean;
  /** Polices (pièces jointes) ou jaquette (second flux vidéo). */
  attachments: boolean;
  /** Passages coupés au Studio : la vidéo et l'audio sont réencodés, même en « Copier ». */
  cut: boolean;
}

type ScopeFile = Pick<AppFile, "streams" | "hdr_format" | "chapters" | "custom_chapters" | "cuts" | "external_audios">;

export function settingsScope(files: readonly ScopeFile[]): SettingsScope {
  const audio = new Map<string, number>();
  for (const s of files.flatMap((f) => f.streams)) {
    if (s.codec_type !== "audio") continue;
    const id = s.codec_name.toLowerCase();
    audio.set(id, (audio.get(id) ?? 0) + 1);
  }
  return {
    audio: [...audio].map(([id, tracks]) => ({
      id, tracks, label: KNOWN_CODECS.find((c) => c.id === id)?.label ?? (id.toUpperCase() || "Inconnu"),
    })),
    externalAudio: files.some((f) => !!f.external_audios?.length),
    dolbyVision: files.some((f) => /DV|Dolby/.test(f.hdr_format ?? "")),
    chapters: files.some((f) => !!(f.custom_chapters ?? f.chapters)?.length),
    attachments: files.some((f) =>
      f.streams.some((s) => s.codec_type === "attachment") || f.streams.filter((s) => s.codec_type === "video").length > 1),
    cut: files.some((f) => !!f.cuts?.length),
  };
}

/** La vidéo sera réencodée (choix « Encoder », ou coupe qui l'impose) : qualité, vitesse et codec ont un effet. */
export const encodesVideo = (s: Pick<EncodeSettings, "videoMode">, scope: SettingsScope): boolean =>
  s.videoMode === "encode" || scope.cut;

/** Au moins une piste de ces fichiers sera réencodée : le débit audio a un effet. */
export function encodesAudio(s: Pick<EncodeSettings, "audioCodecRules">, scope: SettingsScope): boolean {
  if (scope.externalAudio || (scope.cut && scope.audio.length > 0)) return true;
  return scope.audio.some((c) => getRule(s.audioCodecRules, c.id).action === "reencode");
}

/** Réglages modifiables dans la fenêtre (les règles audio sont traitées à part, codec par codec). */
const SHOWN = [
  "videoMode", "videoCodec", "crf", "preset", "spatialAq", "temporalAq", "aqStrength", "multipass", "preserveDv",
  "audioBitrate", "container", "titleMode", "encoderTag", "trackTitleMode", "chaptersMode", "metadataMode", "attachmentsMode",
] as const satisfies readonly (keyof EncodeSettings)[];

/** Les réglages visibles dans la fenêtre sont-ils identiques ? */
export function sameShown(a: EncodeSettings, b: EncodeSettings, scope: SettingsScope): boolean {
  if (SHOWN.some((k) => a[k] !== b[k])) return false;
  return scope.audio.every((c) => sameRule(a, b, c.id));
}

// ── Colonne « Résultat de ces paramètres » ───────────────────────────────────

/** Une ligne du résultat ; `was` : valeur d'avant, seulement si elle change. */
export interface ResultRow { label: string; value: string; was: string | null }

const sameRule = (a: EncodeSettings, b: EncodeSettings, id: string): boolean => {
  const x = getRule(a.audioCodecRules, id), y = getRule(b.audioCodecRules, id);
  return x.action === y.action && (x.action === "copy" || x.targetCodec === y.targetCodec);
};

function audioText(s: EncodeSettings, scope: SettingsScope): string {
  if (scope.audio.length === 0 && !scope.externalAudio) return "Aucun";
  if (!encodesAudio(s, scope)) return "Copié";
  const parts = new Set(scope.audio.map((c) => {
    const r = getRule(s.audioCodecRules, c.id);
    return r.action === "reencode" ? r.targetCodec.toUpperCase() : scope.cut ? "Réencodé" : "Copié";
  }));
  return `${[...parts].join(" et ") || "Réencodé"}, ${s.audioBitrate} kbps`;
}

/** Réglages qui ont leur propre ligne dans le résultat ; les autres sont comptés ensemble. */
const LISTED = new Set<string>(["videoMode", "videoCodec", "crf", "preset", "audioBitrate", "container"]);

/** Nombre de réglages que le brouillon change (chaque codec audio compte pour un). */
export const changeCount = (from: EncodeSettings, to: EncodeSettings, scope: SettingsScope): number =>
  SHOWN.filter((k) => from[k] !== to[k]).length + scope.audio.filter((c) => !sameRule(from, to, c.id)).length;

/** Ce que donneront les réglages de la fenêtre, avec la valeur d'avant pour ceux qui changent. */
export function resultRows(from: EncodeSettings, to: EncodeSettings, scope: SettingsScope): ResultRow[] {
  const row = (label: string, text: (s: EncodeSettings) => string): ResultRow => {
    const value = text(to), was = text(from);
    return { label, value, was: was === value ? null : was };
  };
  const out = [row("Vidéo", (s) => (s.videoMode === "encode" ? "Encoder" : scope.cut ? "Encoder (coupes)" : "Copier"))];
  if (encodesVideo(to, scope)) {
    out.push(
      row("Codec", (s) => (s.videoCodec === "h264" ? "H.264" : "H.265")),
      row("Qualité", (s) => `CQ ${s.crf}`),
      row("Vitesse", (s) => `${s.preset.toUpperCase()} · ${SPEED_LABELS[s.preset] ?? s.preset}`),
    );
  }
  out.push(row("Audio", (s) => audioText(s, scope)), row("Conteneur", (s) => s.container.toUpperCase()));
  const others = SHOWN.filter((k) => !LISTED.has(k) && from[k] !== to[k]).length;
  if (others > 0) out.push({ label: "Autres", value: `${others} réglage${others > 1 ? "s" : ""} modifié${others > 1 ? "s" : ""}`, was: null });
  return out;
}

/** Réglages d'un fichier après « Appliquer » : ceux de la fenêtre ; ce qu'elle ne montre pas reste celui du fichier. */
export function applyDraft(own: EncodeSettings, draft: EncodeSettings, scope: SettingsScope): EncodeSettings {
  const shown = Object.fromEntries(SHOWN.map((k) => [k, draft[k]])) as Pick<EncodeSettings, (typeof SHOWN)[number]>;
  const audioCodecRules = { ...own.audioCodecRules };
  for (const c of scope.audio) audioCodecRules[c.id] = { ...getRule(draft.audioCodecRules, c.id) };
  return { ...own, ...shown, audioCodecRules };
}
