import type { AppFile } from "$lib/stores/types";
import { sortedLangs } from "$lib/stores/naming";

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
