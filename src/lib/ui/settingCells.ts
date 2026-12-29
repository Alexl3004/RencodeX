// settingCells.ts — pages à cases (StatStrip) : quelle case contient le réglage cherché (palette, recherche, menus).
// Le texte cherché est l'`anchor` de l'index : le début d'un texte visible dans la case une fois ouverte.

export type AudioCell = "rules" | "effect";
export type DetectionCell = "on" | "key" | "cache" | "history";
export type OpenSubtitlesCell = "on" | "account" | "quota" | "langs";

const pick = <T extends string>(table: readonly (readonly [RegExp, T])[]) => (anchor: string | undefined): T | null =>
  table.find(([re]) => re.test(anchor ?? ""))?.[1] ?? null;

export const audioCell = pick<AudioCell>([[/^format d'origine/i, "rules"], [/^effet/i, "effect"]]);
export const detectionCell = pick<DetectionCell>([
  [/^(reconnaître|utiliser)/i, "on"], [/^clé/i, "key"], [/^recherches/i, "cache"], [/^requêtes/i, "history"],
]);
export const openSubtitlesCell = pick<OpenSubtitlesCell>([
  [/^chercher/i, "on"], [/^clé/i, "account"], [/^quota/i, "quota"], [/^langues/i, "langs"],
]);
