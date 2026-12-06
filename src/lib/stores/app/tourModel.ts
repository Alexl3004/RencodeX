// ─────────────────────────────────────────────────────────────────────────────
// tourModel.ts — logique pure de la visite guidée (testable, sans DOM ni Svelte).
//
// La visite pointe des éléments de l'Accueil, du rail et de la barre de menus réduite via des attributs `data-tour="…"`.
// Ce module décrit les étapes et calcule où poser la bulle d'explication par rapport à
// l'élément visé, sans jamais sortir de la fenêtre.
// ─────────────────────────────────────────────────────────────────────────────

export const TOUR_DONE_KEY = "rencodeX:tourDone";

export interface TourStepDef {
  id: string;
  /** Valeur de l'attribut `data-tour` de l'élément à mettre en avant. */
  target: string;
  title: string;
  text: string;
}

export const TOUR_STEPS: readonly TourStepDef[] = [
  {
    id: "add-files",
    target: "menu-file",
    title: "Ajoutez vos vidéos",
    text: "Fichier › Ajouter des fichiers ou Ajouter un dossier. Vous pouvez aussi glisser-déposer des fichiers, ou un dossier entier, directement dans la fenêtre.",
  },
  {
    id: "output-dir",
    target: "menu-encoding",
    title: "Réglages rapides d'encodage",
    text: "Ce menu change en un clic le préréglage actif, l'attribution automatique et le dossier où les vidéos terminées sont enregistrées.",
  },
  {
    id: "encode",
    target: "encode",
    title: "Lancez le traitement",
    text: "Ce bouton se débloque dès qu'un fichier est prêt. Une fois lancé, vous pouvez mettre en pause ou annuler à tout moment.",
  },
  {
    id: "studio",
    target: "queue",
    title: "Studio : retouchez sur l'image",
    text: "Clic droit sur un fichier › Ouvrir le Studio : calez l'audio et les sous-titres, éditez les chapitres, coupez des passages ou ajoutez des pistes, en regardant la vidéo.",
  },
  {
    id: "menu-encoding",
    target: "rail-presets",
    title: "Encodage : tous les réglages d'un lot",
    text: "Préréglages (vidéo, son, sous-titres, langues conservées), attribution automatique, règles audio, sortie, rangement, vérification et déroulement du lot : tout ce qui règle un encodage est ici.",
  },
  {
    id: "menu-renaming",
    target: "rail-naming",
    title: "Nommage : des fichiers bien rangés",
    text: "Définissez comment les fichiers terminés sont nommés (modèle, étiquettes de langue, groupe) et vérifiez le résultat dans l'aperçu avant de lancer.",
  },
  {
    id: "menu-stats",
    target: "rail-stats",
    title: "Statistiques : le bilan",
    text: "Retrouvez l'historique de vos traitements, l'espace gagné et le détail par fichier, sur 7 jours, 30 jours ou depuis le début.",
  },
  {
    id: "logs",
    target: "rail-logs",
    title: "Logs : si quelque chose coince",
    text: "Le journal détaille ce qui se passe en coulisses. Un badge rouge apparaît ici quand une erreur ou un avertissement mérite votre attention.",
  },
  {
    id: "menu-settings",
    target: "rail-settings",
    title: "Retrouvez tous les réglages",
    text: "Apparence, notifications, FFmpeg, Discord… tout se règle ici. Le menu Paramètres, en haut, garde les réglages rapides à portée de clic.",
  },
  {
    id: "menu-help",
    target: "rail-help",
    title: "Aide et visite guidée",
    text: "« À propos », le journal des modifications, et la possibilité de relancer cette visite quand vous voulez.",
  },
] as const;

export const TOUR_STEP_COUNT = TOUR_STEPS.length;

export function clampTourIndex(i: number): number {
  if (!Number.isFinite(i)) return 0;
  return Math.min(TOUR_STEP_COUNT - 1, Math.max(0, Math.trunc(i)));
}

export function tourSelector(step: TourStepDef): string {
  return `[data-tour="${step.target}"]`;
}

// ─── Placement de la bulle ───────────────────────────────────────────────────

export interface Rect { top: number; left: number; width: number; height: number }
export interface Size { w: number; h: number }
export type Side = "top" | "bottom" | "left" | "right";

export interface Placement {
  top: number;
  left: number;
  /** Côté de l'élément visé où se trouve la bulle (la flèche est sur le bord opposé). */
  side: Side;
  /** Position de la flèche le long du bord de la bulle, en px depuis son coin haut/gauche. */
  arrow: number;
}

const ORDER: readonly Side[] = ["bottom", "top", "right", "left"];

function clamp(v: number, min: number, max: number): number {
  return Math.min(Math.max(v, min), Math.max(min, max));
}

/**
 * Choisit le côté (dessous, dessus, droite, gauche) où la bulle tient en entier, dans cet ordre
 * de préférence ; sinon le côté le plus spacieux. La bulle est ensuite recadrée dans la fenêtre.
 */
export function computePlacement(
  target: Rect,
  bubble: Size,
  viewport: Size,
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

  let side: Side = ORDER.find((s) => space[s] >= need(s))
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

  const arrow = side === "bottom" || side === "top"
    ? clamp(cx - left, 16, bubble.w - 16)
    : clamp(cy - top, 16, bubble.h - 16);

  return { top, left, side, arrow };
}

/** Rectangle de mise en évidence : l'élément visé agrandi de `pad` px de chaque côté. */
export function spotlightRect(target: Rect, pad = 6): Rect {
  return {
    top: target.top - pad,
    left: target.left - pad,
    width: target.width + pad * 2,
    height: target.height + pad * 2,
  };
}
