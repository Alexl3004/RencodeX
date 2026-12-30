// ─────────────────────────────────────────────────────────────────────────────
// tourModel.ts — logique pure de la visite guidée (testable, sans DOM ni Svelte).
//
// Quatre étapes, le chemin d'une première vidéo : ajouter, régler, lancer, puis tout le reste en une bulle. Elles dépendent
// de l'état de l'app au démarrage (file vide ou non, revue activée, sort des originaux) : la visite ne doit rien annoncer
// que les réglages contredisent. Les éléments visés portent un attribut `data-tour="…"` (existence vérifiée par le test).
// Les écrans qui viennent plus tard (revue, lot en cours, fin) sont présentés sur place : voir `tipsModel.ts`.
// ─────────────────────────────────────────────────────────────────────────────

import type { SourceAction } from "../types";

export interface TourContext {
  /** Nombre de fichiers dans la file. */
  files: number;
  /** Inspecteur affiché (ni replié, ni masqué par une fenêtre étroite). */
  inspector: boolean;
  encoding: boolean;
  /** Revue avant encodage activée. */
  recap: boolean;
  /** Ce qui arrive VRAIMENT aux originaux (« keep » si la vérification est désactivée). */
  source: SourceAction;
}

export type TourStepId = "add" | "settings" | "launch" | "rest";

export interface TourStepDef {
  id: TourStepId;
  /** Valeurs de `data-tour`, par préférence : le premier élément visible est mis en avant. Aucun : bulle centrée. */
  targets: readonly string[];
  /** Côtés à essayer d'abord pour poser la bulle. */
  prefer: readonly Side[];
  title: string;
  text: string;
  /** Liste « nom : à quoi ça sert », sous le texte. */
  places?: readonly (readonly [name: string, use: string])[];
}

const PLACES = [
  ["Encodage", "qualité, son, sous-titres, dossiers"],
  ["Nommage", "le nom des vidéos terminées"],
  ["Sorties", "le calendrier des films et séries à venir"],
  ["Statistiques", "l'espace gagné et l'historique"],
  ["Activité", "ce que fait l'app, et les erreurs"],
  ["Aide", "dont cette visite, à revoir quand vous voulez"],
  ["Paramètres", "apparence, FFmpeg, services"],
] as const;

const ORIGINALS: Record<SourceAction, string> = {
  keep: "Vos originaux sont conservés, sauf si vous choisissez le contraire.",
  move: "D'après vos réglages, chaque original est déplacé une fois sa nouvelle vidéo vérifiée.",
  trash: "D'après vos réglages, chaque original va à la Corbeille une fois sa nouvelle vidéo vérifiée.",
};

function addStep({ files, source }: TourContext): TourStepDef {
  return files === 0
    ? { id: "add", targets: ["drop"], prefer: ["right", "bottom"], title: "Ajoutez vos vidéos", text: `Déposez ici des fichiers ou un dossier entier. ${ORIGINALS[source]}` }
    : { id: "add", targets: ["menu-file"], prefer: ["bottom"], title: "Ajoutez d'autres vidéos", text: `Passez par ce menu, ou déposez des fichiers et des dossiers n'importe où dans la liste. ${ORIGINALS[source]}` };
}

function settingsStep({ files, inspector }: TourContext): TourStepDef {
  if (files === 0) {
    return {
      id: "settings", targets: ["next-files"], prefer: ["right", "top"], title: "Vos réglages sont prêts",
      text: "Voici la qualité et le dossier de vos prochaines vidéos. «\u00a0Modifier\u00a0» les change pour toutes celles que vous ajouterez.",
    };
  }
  return {
    id: "settings", targets: inspector ? ["inspector"] : ["queue"], prefer: ["left"], title: "Vos réglages, vidéo par vidéo",
    text: inspector
      ? "La fiche dit ce que vous allez obtenir. Changez ici la qualité, les pistes ou le nom de la vidéo sélectionnée."
      : "Double-cliquez sur une vidéo pour voir ce que vous allez obtenir. Un clic droit permet de changer ses réglages.",
  };
}

function launchStep({ files, encoding, recap }: TourContext): TourStepDef {
  const base = { id: "launch", targets: ["encode", "run"], prefer: ["top", "right"] } as const;
  if (encoding) {
    return { ...base, title: "Un encodage est en cours", text: "«\u00a0Pause\u00a0» et «\u00a0Annuler\u00a0» sont ici. Si vous annulez, les vidéos déjà terminées sont conservées." };
  }
  const when = files === 0 ? "Ce bouton s'active dès qu'une vidéo est prête." : "Ce bouton traite les vidéos prêtes.";
  return recap
    ? { ...base, title: "Lancez sans crainte", text: `${when} Il ouvre d'abord une revue : rien ne démarre avant votre accord.` }
    : { ...base, title: "Lancez", text: `${when} L'encodage démarre aussitôt, car vous avez désactivé la revue. «\u00a0Pause\u00a0» et «\u00a0Annuler\u00a0» apparaissent alors ici.` };
}

/** Les quatre étapes, écrites pour l'état de l'app. */
export function tourSteps(ctx: TourContext): readonly TourStepDef[] {
  return [
    addStep(ctx),
    settingsStep(ctx),
    launchStep(ctx),
    { id: "rest", targets: ["rail"], prefer: ["right"], title: "Et quand vous en aurez besoin", text: "", places: PLACES },
  ];
}

export function tourSelector(target: string): string {
  return `[data-tour="${target}"]`;
}

// ─── Placement de la bulle ───────────────────────────────────────────────────

export interface Rect { top: number; left: number; width: number; height: number }
export interface Size { w: number; h: number }
export type Side = "top" | "bottom" | "left" | "right";

export interface Placement {
  top: number;
  left: number;
  /** Côté de l'élément visé où se trouve la bulle. */
  side: Side;
}

const ORDER: readonly Side[] = ["bottom", "top", "right", "left"];

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), Math.max(min, max));
}

/**
 * Choisit le côté où la bulle tient en entier : d'abord ceux de `prefer`, puis dessous, dessus, droite, gauche ; sinon le
 * côté le plus spacieux. La bulle est ensuite recadrée dans la fenêtre.
 */
export function computePlacement(
  target: Rect,
  bubble: Size,
  viewport: Size,
  prefer: readonly Side[] = [],
  gap = 14,
  margin = 12,
): Placement {
  const space: Record<Side, number> = {
    bottom: viewport.h - (target.top + target.height) - gap - margin,
    top:    target.top - gap - margin,
    right:  viewport.w - (target.left + target.width) - gap - margin,
    left:   target.left - gap - margin,
  };
  const need = (s: Side) => (s === "top" || s === "bottom" ? bubble.h : bubble.w);

  const side: Side = [...prefer, ...ORDER].find((s) => space[s] >= need(s))
    ?? ORDER.reduce((best, s) => (space[s] - need(s) > space[best] - need(best) ? s : best), "bottom" as Side);

  const cx = target.left + target.width / 2;
  const cy = target.top + target.height / 2;
  let top: number;
  let left: number;

  if (side === "bottom" || side === "top") {
    left = cx - bubble.w / 2;
    top = side === "bottom" ? target.top + target.height + gap : target.top - gap - bubble.h;
  } else {
    top = cy - bubble.h / 2;
    left = side === "right" ? target.left + target.width + gap : target.left - gap - bubble.w;
  }

  left = clamp(left, margin, viewport.w - bubble.w - margin);
  top = clamp(top, margin, viewport.h - bubble.h - margin);

  return { top, left, side };
}

/** Bulle au milieu de la fenêtre : aucun élément à désigner. */
export function centered(bubble: Size, viewport: Size): { top: number; left: number } {
  return { top: Math.max(0, (viewport.h - bubble.h) / 2), left: Math.max(0, (viewport.w - bubble.w) / 2) };
}

/** Rectangle de mise en évidence : l'élément visé agrandi de `pad` px, sans que son contour sorte de la fenêtre. */
export function spotlightRect(target: Rect, viewport: Size, pad = 4, edge = 2): Rect {
  const left = Math.max(edge, target.left - pad);
  const top = Math.max(edge, target.top - pad);
  return {
    top,
    left,
    width: Math.min(viewport.w - edge, target.left + target.width + pad) - left,
    height: Math.min(viewport.h - edge, target.top + target.height + pad) - top,
  };
}
