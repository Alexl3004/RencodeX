// Action sur la SOURCE après vérification OK (helpers purs, sans store ni Tauri).
// Miroir de `services::source_action` côté Rust : mêmes valeurs, mêmes défauts
// (action « keep », dossier « _originals »).
import type { SourceAction, SourceActionResult } from "../types";
import { SOURCE_ACTIONS } from "../types";

/** Défaut = comportement historique : la source n'est pas touchée. */
export const DEFAULT_SOURCE_ACTION: SourceAction = "keep";

/** Dossier de déplacement par défaut. Relatif : créé à côté de la source. */
export const DEFAULT_SOURCE_MOVE_DIR = "_originals";

export function isSourceAction(v: unknown): v is SourceAction {
  return typeof v === "string" && (SOURCE_ACTIONS as readonly string[]).includes(v);
}

/** Valeur lue d'une config (absente / inconnue → « keep »). */
export function sanitizeSourceAction(v: unknown): SourceAction {
  return isSourceAction(v) ? v : DEFAULT_SOURCE_ACTION;
}

/**
 * Dossier lu d'une config : absent / pas une chaîne → défaut. Une chaîne vide est CONSERVÉE
 * (l'utilisateur l'a vidée ; Rust retombe alors sur `_originals`). Pas de `trim()` ici : ce
 * réglage est mis à jour à chaque frappe, et rogner les espaces en cours de saisie les avalerait.
 */
export function sanitizeSourceMoveDir(v: unknown): string {
  return typeof v === "string" ? v : DEFAULT_SOURCE_MOVE_DIR;
}

export interface SourceActionOption {
  id: SourceAction;
  label: string;
  desc: string;
}

export const SOURCE_ACTION_OPTIONS: readonly SourceActionOption[] = [
  { id: "keep",  label: "Conserver",  desc: "La source n'est pas touchée (comportement actuel)." },
  { id: "move",  label: "Déplacer",   desc: "Une fois la vérification OK, la source est déplacée vers le dossier ci-dessous." },
  { id: "trash", label: "Corbeille",  desc: "Une fois la vérification OK, la source est mise à la corbeille Windows." },
];

/**
 * L'action peut-elle réellement s'exécuter ? Elle exige la vérification : sans elle, rien ne
 * prouve que la sortie est bonne, donc la source n'est jamais touchée.
 */
export function isSourceActionEffective(verifyEnabled: boolean, action: SourceAction): boolean {
  return verifyEnabled && action !== "keep";
}

export interface SourceActionFeedback {
  /** Niveau du journal ; le toast utilise le même (success / warn). */
  level: "success" | "warn";
  /** Ligne de journal, avec pictogramme. */
  log: string;
  /** Texte du toast (sans pictogramme). */
  toast: string;
}

/**
 * Retour utilisateur en fin de fichier : journal + toast.
 * Fait (déplacée / corbeille) → succès ; non faite ou impossible → avertissement, parce que
 * l'utilisateur s'attendait à ce que la source parte et qu'elle est toujours là.
 */
export function sourceActionFeedback(r: SourceActionResult): SourceActionFeedback {
  const done = r.outcome === "moved" || r.outcome === "trashed";
  const icon = r.outcome === "moved" ? "📁" : r.outcome === "trashed" ? "🗑" : "⚠";
  return { level: done ? "success" : "warn", log: `${icon} ${r.message}`, toast: r.message };
}
