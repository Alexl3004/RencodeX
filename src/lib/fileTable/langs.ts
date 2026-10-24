import type { AppFile, FileTrackEdits } from "#lib/stores/types";
import { includedIndexes } from "#lib/stores/encoding/trackEdits";
import { sortedLangs } from "#lib/stores/naming";

type Overrides = Record<string, Record<number, string> | undefined>;

/** Langues affichées dans les colonnes Audio / Sous-titres (overrides « und » pris en compte). */
export function effectiveLangs(
  file: AppFile,
  codecType: "audio" | "subtitle",
  audioOverrides: Overrides,
  subOverrides: Overrides,
): string[] {
  const overrides =
    (codecType === "audio" ? audioOverrides[file.path] : subOverrides[file.path]) ?? {};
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

/**
 * Langues réellement présentes dans la sortie, pour griser les autres dans le tableau : une langue
 * est « active » si au moins une de ses pistes est incluse (langue cochée OU case cochée à la
 * main, voir `includedIndexes`). Les sous-titres externes sont toujours inclus.
 *
 * Audio : si aucune piste n'est retenue et que rien n'a été décidé à la main, le backend inclut
 * TOUT l'audio (repli) — toutes les langues sont alors actives.
 */
export function activeLangs(
  file: AppFile,
  codecType: "audio" | "subtitle",
  selected: ReadonlySet<string>,
  langOverrides: Readonly<Record<string, string>> | undefined,
  edits?: FileTrackEdits | null,
): Set<string> {
  const included = includedIndexes(file.streams, codecType, selected, langOverrides, edits);
  const streams = file.streams.filter((s) => s.codec_type === codecType);
  const manual = streams.some((s) => edits?.edits[String(s.index)]?.included !== undefined);
  const all = codecType === "audio" && included.size === 0 && !manual && streams.length > 0;
  const out = new Set<string>();
  for (const s of streams) {
    if (all || included.has(s.index)) out.add(langOverrides?.[s.index] || s.language);
  }
  if (codecType === "subtitle") {
    for (const ext of file.external_subs ?? []) if (ext.language) out.add(ext.language);
  }
  return out;
}
