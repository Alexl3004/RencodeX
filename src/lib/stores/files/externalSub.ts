// Aide à l'import d'un sous-titre externe (.srt / .ass) : devine la langue depuis le nom du
// fichier, propose un titre, convertit le décalage saisi et fabrique un aperçu du texte pour
// que l'utilisateur puisse vérifier lui-même la langue. Fonctions pures, testables sans Tauri.

import { LANG_NAMES } from "../naming";

/** Décalage maximal accepté (±10 min). */
export const EXT_OFFSET_MAX_MS = 600_000;

/** Secondes saisies → millisecondes entières, bornées. Valeur non finie → 0. */
export function secondsToOffsetMs(secs: number): number {
  if (!Number.isFinite(secs)) return 0;
  return Math.max(-EXT_OFFSET_MAX_MS, Math.min(EXT_OFFSET_MAX_MS, Math.round(secs * 1000))) || 0;
}

// Mot du nom de fichier → code de langue ISO-639-2 de l'app (voir LANG_NAMES).
const LANG_TOKENS: Record<string, string> = {
  fre: "fre", fra: "fre", fr: "fre", french: "fre", francais: "fre", français: "fre",
  vf: "fre", vff: "fre", vfq: "fre", vostfr: "fre",
  eng: "eng", en: "eng", english: "eng",
  jpn: "jpn", jap: "jpn", ja: "jpn", jp: "jpn", japanese: "jpn",
  ger: "ger", deu: "ger", de: "ger", german: "ger", deutsch: "ger",
  spa: "spa", es: "spa", spanish: "spa", espanol: "spa", español: "spa",
  kor: "kor", ko: "kor", korean: "kor",
  ita: "ita", it: "ita", italian: "ita", italiano: "ita",
  por: "por", pt: "por", portuguese: "por",
  rus: "rus", ru: "rus", russian: "rus",
  chi: "chi", zho: "chi", zh: "chi", chs: "chi", cht: "chi", chinese: "chi",
};

const FLAG_FORCED = new Set(["forced", "forcé", "forces"]);
const FLAG_SDH = new Set(["sdh", "cc", "hi"]);

export interface SubFileGuess {
  /** Code de langue deviné, ou null si rien de fiable n'a été trouvé. */
  lang: string | null;
  forced: boolean;
  sdh: boolean;
}

/**
 * Devine langue / « forcé » / SDH depuis le nom (`Film.fr.forced.srt`, `Film.English.srt`…).
 * Les codes à 2 lettres (« en », « it », « de »…) se confondent avec des mots des titres : ils ne
 * comptent que s'ils sont le dernier mot du nom (hors drapeaux) et pas le premier. Les codes
 * plus longs sont cherchés depuis la fin. Ce n'est qu'une suggestion : l'utilisateur confirme.
 */
export function guessSubFile(path: string): SubFileGuess {
  const name = path.split(/[\\/]/).pop() ?? path;
  const stem = name.replace(/\.[^.]+$/, "");
  const tokens = stem.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

  let end = tokens.length;
  let forced = false;
  let sdh = false;
  while (end > 0 && (FLAG_FORCED.has(tokens[end - 1]) || FLAG_SDH.has(tokens[end - 1]))) {
    if (FLAG_FORCED.has(tokens[end - 1])) forced = true;
    else sdh = true;
    end--;
  }

  let lang: string | null = null;
  for (let i = tokens.length - 1; i >= 0; i--) {
    const code = LANG_TOKENS[tokens[i]];
    if (!code || !(code in LANG_NAMES)) continue;
    if (tokens[i].length <= 2 && !(i === end - 1 && i >= 1)) continue;
    lang = code;
    break;
  }
  return { lang, forced, sdh };
}

/** Titre proposé : « Français », « Anglais (forcé) », « Français (SDH) »… */
export function defaultSubTitle(lang: string, flags: { forced?: boolean; sdh?: boolean } = {}): string {
  const base = LANG_NAMES[lang] ?? lang.toUpperCase();
  const extra = [flags.forced ? "forcé" : "", flags.sdh ? "SDH" : ""].filter(Boolean);
  return extra.length ? `${base} (${extra.join(", ")})` : base;
}

/** UTF-8 si valide, sinon Windows-1252 (cas fréquent des vieux .srt). */
export function decodeSubtitleBytes(bytes: Uint8Array): { text: string; utf8: boolean } {
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), utf8: true };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(bytes), utf8: false };
  }
}

/** Premières répliques du fichier, sans index, minutage ni balises — pour reconnaître la langue. */
export function previewSubtitleText(text: string, codec: "subrip" | "ass", maxLines = 6): string[] {
  const clean = (s: string) =>
    s.replace(/\{[^}]*\}/g, "").replace(/<[^>]+>/g, "").replace(/\\[Nn]/g, " ").replace(/\s+/g, " ").trim();
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const out: string[] = [];

  if (codec === "ass") {
    for (const l of lines) {
      if (!l.startsWith("Dialogue:")) continue;
      // Dialogue: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
      const t = clean(l.slice("Dialogue:".length).split(",").slice(9).join(","));
      if (t) out.push(t);
      if (out.length >= maxLines) break;
    }
    return out;
  }

  for (const raw of lines) {
    const l = raw.trim();
    if (!l || /^\d+$/.test(l) || l.includes("-->")) continue;
    const t = clean(l);
    if (t) out.push(t);
    if (out.length >= maxLines) break;
  }
  return out;
}
