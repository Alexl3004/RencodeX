// settingCells.ts — pages à cases (StatStrip) ou à onglets : quelle case, quel onglet contient le réglage cherché (palette, recherche, menus).
// Le texte cherché est l'`anchor` de l'index : le début d'un texte visible dans la case une fois ouverte.

import type { AppearanceTabId, BackupsTabId, ExclusionsTabId, LangTagsTabId, LibraryTabId, NotificationsTabId, TemplateTabId, VerifyTabId } from "./windowTabs";

const pick = <T extends string>(table: readonly (readonly [RegExp, T])[]) => (anchor: string | undefined): T | null =>
  table.find(([re]) => re.test(anchor ?? ""))?.[1] ?? null;

/** Vérification : le tableau des critères a son onglet, tout le reste est dans « Contrôles ». */
export const verifyTab = pick<VerifyTabId>([[/^si le critère/i, "criteria"], [/./, "checks"]]);

/** Nom de sortie : le tableau des écritures porte tout ce qui n'est ni le choix du modèle ni son texte. */
export const templateTab = pick<TemplateTabId>([
  [/^(le nom$|deviendra|bloc «|entre les blocs)/i, "model"], [/^modèle en texte/i, "text"], [/./, "formats"],
]);
export const exclusionsTab = pick<ExclusionsTabId>([[/^tags/i, "tags"], [/^plateformes/i, "providers"], [/source/i, "sources"], [/./, "groups"]]);
export const langTagsTab = pick<LangTagsTabId>([[/^alias/i, "aliases"], [/./, "rules"]]);

export const appearanceTab = pick<AppearanceTabId>([
  [/^(mode$|thèmes|nouveau thème|fond$|couleur)/i, "theme"],
  [/^(taille d(u texte|e l'interface)|densité|arrondi|police|page calendrier)/i, "size"],
  [/^(vue réglée|lignes de la|éléments par|taille des éléments|colonnes|infos |miniature|lignes alternées|progression|image$|badges|espacement)/i, "queue"],
]);
/** Onglet File d'attente : la disposition (liste ou grille) qui porte le réglage. */
export const queueView = pick<"list" | "grid">([
  [/^(éléments par|taille des éléments|infos sous|image$|badges|espacement)/i, "grid"],
  [/^(lignes de la|colonnes|infos de|miniature|lignes alternées|progression)/i, "list"],
]);

export const libraryTab = pick<LibraryTabId>([
  [/^(racine commune|types de contenu|créer un type)/i, "types"],
  [/^(si la saison|si le fichier|nom du dossier|valider les|réutiliser un|seulement si)/i, "cases"],
]);

export const notificationsPage = pick<NotificationsTabId>([
  [/^(messages? |position)/i, "app"],
  [/^(à la fin d'un lot|pour chaque fichier|clic droit)/i, "windows"],
  [/^(alerter pour|quand alerter|seuil de|dans le tableau)/i, "codec"],
]);

export const backupsTab = pick<BackupsTabId>([
  [/^(emporter|reprendre)/i, "transfer"],
  [/^(ce qui reviendra|interface$|l'apparence|toute l'application)/i, "reset"],
  [/^(sauvegarde|fréquence)/i, "backups"],
]);
