// langRuleText.ts — une règle de langue (Nommage › Langues) et des pistes, en mots. Partagé par Langues et Nom de sortie.

import type { LangEntry, LangTagWhen } from "#lib/stores/types";

const LANG_NAMES: Readonly<Record<string, string>> = {
  fre: "français", eng: "anglais", jpn: "japonais", kor: "coréen", chi: "chinois",
  ger: "allemand", spa: "espagnol", ita: "italien", por: "portugais", rus: "russe",
};
const REGION_NAMES: Readonly<Record<string, string>> = { FR: "France", CA: "Canada", BE: "Belgique", CH: "Suisse" };
export const langName = (l: string): string => LANG_NAMES[l] ?? l.toUpperCase();
export const regionName = (r: string): string => REGION_NAMES[r] ?? r;

/** La règle en une phrase lisible : « Audio français · Canada », « Audio japonais · ST contient fre ». */
export function describeRule(w: LangTagWhen): string {
  const parts: string[] = [];
  if (w.audioCount === "many") parts.push("Plusieurs audios");
  else if (w.audioCount === "one") parts.push("Un seul audio");
  if (w.audioLang) parts.push(`Audio ${langName(w.audioLang)}`);
  if (w.audioRegion) parts.push(w.audioLang ? regionName(w.audioRegion) : `Région ${regionName(w.audioRegion)}`);
  if (w.subsInclude?.length) parts.push(`ST contient ${w.subsInclude.join(", ")}`);
  if (w.subsCount === "none") parts.push("sans ST");
  else if (w.subsCount === "one") parts.push("un ST");
  else if (w.subsCount === "many") parts.push("plusieurs ST");
  return parts.length ? parts.join(" · ") : "Toujours";
}

/** Langues d'un jeu de pistes : « FRE · CA, ENG » ; « Aucun » s'il est vide. */
export const langList = (items: readonly LangEntry[]): string =>
  items.map((e) => e.lang.toUpperCase() + (e.region ? ` · ${e.region}` : "")).join(", ") || "Aucun";
