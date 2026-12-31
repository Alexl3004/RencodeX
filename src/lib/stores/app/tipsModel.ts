// tipsModel.ts — logique pure des conseils : un seul par écran, la première fois qu'il s'ouvre (testable, sans DOM ni Svelte).
//
// Ils prennent la suite de la visite guidée (`tourModel.ts`) pour les écrans qui n'existent pas encore au premier lancement :
// la fiche d'une vidéo, la revue, le lot en cours, le lot terminé. Réservés aux nouveaux utilisateurs et à qui relance la visite.

export const TIP_IDS = ["file", "review", "run", "end"] as const;
export type TipId = (typeof TIP_IDS)[number];

/** Ce qui occupe la zone centrale ; « other » : page d'outil, Studio, fiche détaillée. */
export type TipView = "queue" | "review" | "run" | "end" | "other";

export interface TipContext {
  view: TipView;
  /** Fichiers prêts dans la file. */
  ready: number;
  /** Inspecteur affiché. */
  inspector: boolean;
  encoding: boolean;
  /** Lot terminé PENDANT cette session, entièrement réussi ; `null` sinon. */
  finished: { files: number; originals: "kept" | "moved" | "trashed" } | null;
}

export interface Tip {
  title: string;
  text: string;
  /** Propose « Ouvrir le dossier » : la synthèse, qui a ce bouton, n'est pas affichée. */
  openFolder?: boolean;
}

/** Conseil à montrer maintenant, s'il n'a pas déjà été vu. */
export function pickTip(c: TipContext, seen: readonly TipId[]): TipId | null {
  const id: TipId | null =
    c.view === "review" ? "review"
    : c.encoding && (c.view === "run" || c.view === "queue") ? "run"
    : c.finished && (c.view === "end" || c.view === "queue") ? "end"
    : c.view === "queue" && c.ready > 0 && c.inspector ? "file"
    : null;
  return id && !seen.includes(id) ? id : null;
}

export function tipFor(id: TipId, c: TipContext): Tip {
  if (id === "file") {
    return {
      title: "Chaque vidéo a sa fiche",
      text: "À droite : ce que vous allez obtenir, et de quoi changer la qualité, les pistes ou le nom. Un clic droit sur la vidéo ouvre le reste, dont le Studio.",
    };
  }
  if (id === "review") {
    return { title: "Rien n'est encore lancé", text: "Décochez ce que vous ne voulez pas traiter. L'encodage commence quand vous cliquez sur «\u00a0Lancer l'encodage\u00a0», en bas." };
  }
  if (id === "run") {
    return {
      title: "Vous pouvez continuer à travailler",
      text: "L'encodage avance en arrière-plan. «\u00a0Pause\u00a0» et «\u00a0Annuler\u00a0» restent en bas ; les vidéos déjà terminées sont conservées si vous annulez.",
    };
  }
  const many = (c.finished?.files ?? 0) > 1;
  const folder = c.view === "end";
  const check = {
    kept: `Regardez${many ? "-en une" : "-la"} avant de supprimer un original.`,
    moved: many ? "Les originaux ont été déplacés, comme prévu par vos réglages." : "L'original a été déplacé, comme prévu par vos réglages.",
    trashed: many ? "Les originaux sont dans la Corbeille : regardez une vidéo avant de la vider." : "L'original est dans la Corbeille : regardez la vidéo avant de la vider.",
  }[c.finished?.originals ?? "kept"];
  return {
    title: many ? "Vos vidéos sont prêtes" : "Votre vidéo est prête",
    text: `${folder ? `«\u00a0Ouvrir le dossier\u00a0», en haut, ${many ? "les" : "la"} affiche. ` : ""}${check} Vous retrouverez ce bilan dans Statistiques.`,
    openFolder: !folder,
  };
}

/** État enregistré : illisible ou absent = conseils éteints (utilisateur d'avant leur ajout). */
export function parseTips(raw: string | null): { on: boolean; seen: TipId[] } {
  try {
    const v = JSON.parse(raw ?? "null") as { on?: unknown; seen?: unknown } | null;
    const seen = Array.isArray(v?.seen) ? v.seen : [];
    return { on: v?.on === true, seen: TIP_IDS.filter((id) => seen.includes(id)) };
  } catch {
    return { on: false, seen: [] };
  }
}
