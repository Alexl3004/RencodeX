// settingCells.ts — pages à cases (StatStrip) ou à onglets : quelle case, quel onglet contient le réglage cherché (palette, recherche, menus).
// Le texte cherché est l'`anchor` de l'index : le début d'un texte visible dans la case une fois ouverte.

import type { LibraryTabId, NotificationsPageId } from "./windowTabs";

export type AudioCell = "rules" | "effect";

const pick = <T extends string>(table: readonly (readonly [RegExp, T])[]) => (anchor: string | undefined): T | null =>
  table.find(([re]) => re.test(anchor ?? ""))?.[1] ?? null;

export const audioCell = pick<AudioCell>([[/^format d'origine/i, "rules"], [/^effet/i, "effect"]]);

export const libraryTab = pick<LibraryTabId>([
  [/^(rangement automatique|racine commune)/i, "overview"],
  [/^créer un type/i, "types"],
  [/^(si la saison|si le fichier|source du titre|valider les|réutiliser un|trier seulement)/i, "cases"],
]);

export const notificationsPage = pick<NotificationsPageId>([
  [/^(messages? |position)/i, "app"],
  [/^(à la fin d'un lot|pour chaque fichier|alerter pour|quand alerter|seuil de|dans le tableau)/i, "windows"],
]);
