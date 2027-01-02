// audioEffectModel.ts — Règles audio, types et textes purs : ce que deviennent les pistes des fichiers prêts.

import { lineTitle } from "#lib/inspector/trackLinesModel";
import type { AppFile } from "#lib/stores/types";

export interface EffectTrack {
  lang: string;
  /** « FLAC 2.0 ». */
  from: string;
  /** Titre de la piste s'il dit autre chose que la langue et le format ; "" sinon. */
  title: string;
  srcId: string;
  copy: boolean;
  /** « AAC 192 kb/s » ; "" si la piste est copiée. */
  to: string;
}

export interface EffectFile extends Pick<AppFile, "path" | "filename" | "cleaned"> {
  tracks: EffectTrack[];
  /** Préréglage propre au fichier : ses règles audio passent avant celles de la page. */
  ownPreset: string | null;
  /** Pistes écartées par les langues ou décochées. */
  dropped: number;
}

/** Ce que le titre d'une piste ajoute à sa langue et à son format : « VFF E-AC3 5.1 » → « VFF », « Français 5.1 » → "". */
export function trackNote(title: string, lang: string, langLabel: string): string {
  const note = (t: string) => lineTitle({ title: t, titleEdited: false, lang, langLabel, region: "", isForced: false });
  const version = /\b(VFF|VFQ|VFB|VFI|VF2?|TRUEFRENCH)\b/i.exec(title);
  return version && note(title.replace(version[0], " ")) === "" ? version[0].toUpperCase() : note(title);
}
