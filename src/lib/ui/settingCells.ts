// settingCells.ts — pages à cases (StatStrip) ou à onglets : quelle case, quel onglet contient le réglage cherché (palette, recherche, menus).
// Le texte cherché est l'`anchor` de l'index : le début d'un texte visible dans la case une fois ouverte.

import type { AppearanceTabId, LibraryTabId, NotificationsPageId, VerifyTabId } from "./windowTabs";

const pick = <T extends string>(table: readonly (readonly [RegExp, T])[]) => (anchor: string | undefined): T | null =>
  table.find(([re]) => re.test(anchor ?? ""))?.[1] ?? null;

/** Vérification : le tableau des critères a son onglet, tout le reste est dans « Contrôles ». */
export const verifyTab = pick<VerifyTabId>([[/^si le critère/i, "criteria"], [/./, "checks"]]);

export const appearanceTab = pick<AppearanceTabId>([
  [/^(mode$|thèmes|nouveau thème|fond$|couleur)/i, "theme"],
  [/^(taille|densité|lignes de la|éléments par|arrondi|police|page calendrier)/i, "size"],
  [/^(contenu de la file|colonnes|infos |miniature|lignes alternées|progression|image$|badges|espacement)/i, "queue"],
  [/^(l'apparence|toute l'application|une ou plusieurs)/i, "reset"],
]);
/** Onglet File d'attente : la disposition (liste ou grille) qui porte le réglage. */
export const queueView = pick<"list" | "grid">([
  [/^(infos sous|image$|badges|espacement)/i, "grid"],
  [/^(colonnes|infos de|miniature|lignes alternées|progression)/i, "list"],
]);

export const libraryTab = pick<LibraryTabId>([
  [/^(rangement automatique|racine commune)/i, "overview"],
  [/^créer un type/i, "types"],
  [/^(si la saison|si le fichier|source du titre|valider les|réutiliser un|trier seulement)/i, "cases"],
]);

export const notificationsPage = pick<NotificationsPageId>([
  [/^(messages? |position)/i, "app"],
  [/^(à la fin d'un lot|pour chaque fichier|alerter pour|quand alerter|seuil de|dans le tableau)/i, "windows"],
]);
