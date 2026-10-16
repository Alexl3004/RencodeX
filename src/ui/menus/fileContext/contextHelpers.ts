// Helpers purs partagés par FileContextMenu et ses sous-menus.
import { encoder } from "$lib/stores/encoder.svelte";
import { LANG_NAMES, LANG_ORDER, sortedLangs } from "$lib/stores/naming";
import type { AppFile, StreamInfo } from "$lib/stores/types";

/** Position du clic + fichier ciblé (null côté parent = menu fermé). */
export type CtxMenuState = { x: number; y: number; file: AppFile };

export type SubName = "lang" | "und" | "preset" | "kind" | "more";

export const FLY_LABELS: Record<SubName, string> = {
  preset: "Préréglages d'encodage",
  kind:   "Type de contenu",
  lang:   "Changer les pistes",
  und:    "Assigner une langue",
  more:   "Plus d'actions",
};

// Langues assignables (sans "und"), triées selon LANG_ORDER
export const ASSIGNABLE_LANGS = Object.entries(LANG_NAMES)
  .filter(([code]) => code !== "und")
  .sort(([a], [b]) => {
    const ai = LANG_ORDER.indexOf(a), bi = LANG_ORDER.indexOf(b);
    return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
  });

export function effectiveLangs(file: AppFile, codecType: "audio" | "subtitle"): string[] {
  const overrides =
    codecType === "audio"
      ? (encoder.audioOverrides[file.path] ?? {})
      : (encoder.subOverrides[file.path]   ?? {});
  const set = new Set<string>();
  for (const s of file.streams) {
    if (s.codec_type !== codecType) continue;
    set.add(overrides[s.index] || s.language);
  }
  if (codecType === "subtitle" && file.external_subs) {
    for (const ext of file.external_subs) {
      if (ext.language) set.add(ext.language);
    }
  }
  return sortedLangs([...set]);
}

export function undTrackLabel(stream: StreamInfo, allUnd: StreamInfo[]): string {
  if (stream.title) return stream.title;
  const pos = allUnd.findIndex(s => s.index === stream.index) + 1;
  return `Piste ${pos} — ${stream.codec_name.toUpperCase()}`;
}

export function extractSE(path: string): string {
  const filename = path.split(/[\\/]/).pop() ?? path;
  const mStd = filename.match(/S(\d{1,2})E(\d{2,})(?:-E(\d{2,}))?/i);
  if (mStd) {
    const s = mStd[1].padStart(2, "0");
    return mStd[3] ? `S${s}E${mStd[2]}-E${mStd[3]}` : `S${s}E${mStd[2]}`;
  }
  const mDash = filename.match(/[\s-]+(\d{2,3})[\s([]/);
  if (mDash) return `E${mDash[1]}`;
  // "EP1180", "EP 1180", "EP.1180", "EP-1180" — avant E(\d+) qui ne matche
  // pas ce cas (le E n'est pas immédiatement suivi d'un chiffre).
  const mEp = filename.match(/\bEP[\s._-]?(\d{2,4})\b/i);
  if (mEp) return `E${mEp[1].padStart(2, "0")}`;
  const mE = filename.match(/\bE(\d+)\b/i);
  if (mE) return `E${mE[1].padStart(2, "0")}`;
  return "";
}
