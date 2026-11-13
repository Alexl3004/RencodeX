// ─────────────────────────────────────────────────────────────────────────────
// presetWizardModel.ts — assistant de CRÉATION d'un préréglage (Encodage › Préréglages › Nouveau).
// Pur (aucune dépendance Svelte / Tauri) : la confirmation d'abandon est injectée, donc testable seule.
//
// 6 étapes, une par groupe de l'éditeur (la structure des groupes ne change pas) :
//   Nom et icône · Mode vidéo · Audio · Qualité vidéo · AQ et Multipass · Avancé.
//
// Règles :
//   - « Suivant » valide l'étape courante (pas de bouton « Valider ») : grisé si elle est invalide (seul le nom l'est) ;
//   - « Précédent » est possible à tout moment, grisé en étape 1 ;
//   - une étape est « visitée » dès qu'on y arrive ; la barre de progression ne permet de revenir QUE sur une étape visitée ;
//   - « Créer le préréglage » exige que les 6 étapes aient été visitées ET que le nom soit valide ;
//   - fermer la fenêtre abandonne la création : confirmation « Abandonner la création ? » dès qu'il y a quelque chose à perdre.
// La modification d'un préréglage existant n'utilise PAS l'assistant (éditeur classique).
// ─────────────────────────────────────────────────────────────────────────────

export interface WizardStep {
  readonly id: string;
  /** Libellé court de la barre de progression. */
  readonly label: string;
  /** Titre complet de l'étape. */
  readonly title: string;
}

export const WIZARD_STEPS = [
  { id: "identity", label: "Nom", title: "Nom et icône" },
  { id: "video", label: "Mode vidéo", title: "Mode vidéo" },
  { id: "audio", label: "Audio", title: "Audio" },
  { id: "quality", label: "Qualité", title: "Qualité vidéo" },
  { id: "aqmulti", label: "AQ · Multipass", title: "AQ et Multipass" },
  { id: "advanced", label: "Avancé", title: "Options avancées" },
] as const satisfies readonly WizardStep[];

export const WIZARD_LAST = WIZARD_STEPS.length - 1;

export interface WizardState {
  /** Index de l'étape affichée (0-based). */
  readonly step: number;
  /** `visited[i]` : l'étape i a été atteinte au moins une fois. */
  readonly visited: readonly boolean[];
}

/** Ce que l'assistant lit des champs du formulaire (le reste vit dans `encoder`). */
export interface WizardContext {
  readonly name: string;
  /** Un autre préréglage porte déjà ce nom. */
  readonly nameTaken: boolean;
  /** Icône choisie (`null` = aucune) — sert seulement à savoir s'il y a quelque chose à perdre. */
  readonly icon?: string | null;
}

export function initialWizard(): WizardState {
  return { step: 0, visited: WIZARD_STEPS.map((_, i) => i === 0) };
}

/** Une étape est « valide » quand on peut la quitter vers l'avant. Seule la 1re (nom) a une condition. */
export function stepValid(index: number, ctx: WizardContext): boolean {
  if (index === 0) return ctx.name.trim().length > 0 && !ctx.nameTaken;
  return true;
}

export const canGoPrev = (s: WizardState): boolean => s.step > 0;

export const canGoNext = (s: WizardState, ctx: WizardContext): boolean =>
  s.step < WIZARD_LAST && stepValid(s.step, ctx);

export const isLastStep = (s: WizardState): boolean => s.step === WIZARD_LAST;

/** « Suivant » : valide l'étape courante, marque la suivante comme visitée. Refusé → état inchangé (même objet). */
export function goNext(s: WizardState, ctx: WizardContext): WizardState {
  if (!canGoNext(s, ctx)) return s;
  return visit(s, s.step + 1);
}

/** « Précédent » : toujours permis sauf en étape 1. */
export function goPrev(s: WizardState): WizardState {
  return canGoPrev(s) ? { ...s, step: s.step - 1 } : s;
}

/** Barre de progression : uniquement vers une étape déjà visitée (jamais pour « sauter » une étape). */
export function goTo(s: WizardState, index: number): WizardState {
  if (!Number.isInteger(index) || index < 0 || index > WIZARD_LAST || !s.visited[index] || index === s.step) return s;
  return { ...s, step: index };
}

function visit(s: WizardState, index: number): WizardState {
  return { step: index, visited: s.visited.map((v, i) => v || i === index) };
}

/**
 * Écran unique création / modification : ouvrir une section de l'éditeur marque comme vues les étapes qu'elle couvre
 * (navigation libre, sans « sauter » une étape requise : « Créer » attend toujours que toutes aient été vues).
 * Indices hors bornes ignorés ; rien de nouveau → même objet.
 */
export function visitSteps(s: WizardState, indices: readonly number[]): WizardState {
  const valid = indices.filter((i) => Number.isInteger(i) && i >= 0 && i <= WIZARD_LAST);
  if (valid.every((i) => s.visited[i])) return s;
  return { ...s, visited: s.visited.map((v, i) => v || valid.includes(i)) };
}

/** Étapes jamais atteintes. */
export const unvisitedSteps = (s: WizardState): number[] =>
  WIZARD_STEPS.flatMap((_, i) => (s.visited[i] ? [] : [i]));

/** « Créer le préréglage » : toutes les étapes visitées + nom valide. */
export function canCreate(s: WizardState, ctx: WizardContext): boolean {
  return unvisitedSteps(s).length === 0 && stepValid(0, ctx);
}

/** Pourquoi « Créer » est grisé (infobulle) ; `null` si possible. */
export function createBlockedReason(s: WizardState, ctx: WizardContext): string | null {
  const missing = unvisitedSteps(s);
  if (missing.length > 0) {
    return `Étape${missing.length > 1 ? "s" : ""} à visiter : ${missing.map((i) => WIZARD_STEPS[i].label).join(", ")}.`;
  }
  if (!stepValid(0, ctx)) return ctx.nameTaken ? "Un préréglage porte déjà ce nom." : "Donnez un nom au préréglage.";
  return null;
}

/** Y a-t-il quelque chose à perdre ? Un assistant tout juste ouvert se ferme sans question. */
export function needsAbandonConfirm(s: WizardState, ctx: WizardContext): boolean {
  return s.step > 0 || s.visited.some((v, i) => i > 0 && v) || ctx.name.trim().length > 0 || !!ctx.icon;
}

/**
 * Garde d'abandon. `true` = on peut quitter (assistant inactif, rien à perdre, ou `confirm()` a répondu oui).
 * `confirm` n'est appelée que si nécessaire.
 */
export async function canAbandon(
  active: boolean,
  s: WizardState,
  ctx: WizardContext,
  confirm: () => Promise<boolean>,
): Promise<boolean> {
  if (!active || !needsAbandonConfirm(s, ctx)) return true;
  return confirm();
}
