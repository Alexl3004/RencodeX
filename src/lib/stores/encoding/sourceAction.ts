// Action sur la SOURCE après vérification OK (helpers purs, sans store ni Tauri).
// Miroir de `services::source_action` côté Rust : mêmes valeurs, mêmes défauts
// (action « keep », dossier « _originals »).
import type { FileResult, SourceAction, SourceActionOutcome, SourceActionResult } from "../types";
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
  { id: "keep",  label: "Conserver",  desc: "L'original n'est pas touché." },
  { id: "move",  label: "Déplacer",   desc: "Déplacé dans le dossier ci-dessous une fois la vérification réussie." },
  { id: "trash", label: "Corbeille",  desc: "Mis à la corbeille de Windows une fois la vérification réussie." },
];

/**
 * L'action peut-elle réellement s'exécuter ? Elle exige la vérification : sans elle, rien ne
 * prouve que la sortie est bonne, donc la source n'est jamais touchée.
 */
export function isSourceActionEffective(verifyEnabled: boolean, action: SourceAction): boolean {
  return verifyEnabled && action !== "keep";
}

export interface SourceActionFeedback {
  /** Niveau de la ligne de journal. */
  level: "success" | "warn";
  /** Ligne de journal, avec pictogramme. */
  log: string;
}

/**
 * Retour utilisateur en fin de fichier : une ligne de journal.
 * Fait (déplacée / corbeille) → succès ; non faite ou impossible → avertissement, parce que
 * l'utilisateur s'attendait à ce que la source parte et qu'elle est toujours là.
 */
export function sourceActionFeedback(r: SourceActionResult): SourceActionFeedback {
  const done = r.outcome === "moved" || r.outcome === "trashed";
  const icon = r.outcome === "moved" ? "📁 " : r.outcome === "trashed" ? "🗑 " : ""; // avertissement : le niveau a déjà son symbole
  return { level: done ? "success" : "warn", log: `${icon}${r.message}` };
}

/**
 * Où sont les fichiers d'origine d'un lot arrêté, d'après ce qui a RÉELLEMENT été fait : une source n'est déplacée ou
 * jetée qu'après la réussite de son encodage, les autres n'ont jamais été touchées.
 */
export function originalsNote(results: readonly (Pick<FileResult, "source_action"> | null | undefined)[]): string {
  const count = (o: SourceActionOutcome) => results.filter((r) => r?.source_action?.outcome === o).length;
  const moved = count("moved"), trashed = count("trashed");
  if (moved + trashed === 0) return "Vos fichiers d'origine sont intacts, à leur place.";
  const parts = [
    moved > 0 ? `${moved} ${moved > 1 ? "ont été déplacés" : "a été déplacé"}` : "",
    trashed > 0 ? `${trashed} ${trashed > 1 ? "sont" : "est"} dans la corbeille` : "",
  ].filter(Boolean);
  return `Fichiers d'origine déjà encodés : ${parts.join(", ")}, comme demandé. Les autres sont intacts, à leur place.`;
}

// ─── Action APRÈS COUP, depuis le rapport de vérification ─────────────────────

/** Actions proposables après coup (« keep » n'a rien à faire une fois l'encodage fini). */
export type LaterSourceAction = Exclude<SourceAction, "keep">;

/** La source est déjà partie (déplacée / corbeille) : plus rien à proposer. */
export function isSourceGone(r: Pick<FileResult, "source_action"> | null | undefined): boolean {
  const o = r?.source_action?.outcome;
  return o === "moved" || o === "trashed";
}

/**
 * Le rapport propose-t-il de déplacer / mettre à la corbeille la source ?
 * Même règle de sûreté que pendant l'encodage : uniquement si le rapport est OK, la sortie
 * connue, et la source pas déjà partie. Le backend la revérifie (`services::source_action::plan`).
 */
export function canApplySourceLater(r: FileResult | null | undefined): boolean {
  return !!r && r.status === "ok" && r.verify?.status === "ok" && !!r.path && !isSourceGone(r);
}

/**
 * Originaux du lot qu'on peut mettre à la corbeille : fichiers réussis, original encore en place. Vérification faite : elle doit
 * être bonne. Pas faite : le backend contrôle la sortie juste avant (durée), donc pas pour une vidéo dont on a coupé des passages.
 */
export function trashableOriginals<F extends { status: string; result?: FileResult | null; cuts?: readonly unknown[] }>(files: readonly F[], batch: ReadonlySet<string>): F[] {
  return files.filter((f) => f.status === "done" && !!f.result?.output_path && batch.has(f.result.path)
    && (canApplySourceLater(f.result) || (f.result.status === "ok" && !f.result.verify && !f.cuts?.length && !isSourceGone(f.result))));
}

/** Pourquoi les boutons sont indisponibles (infobulle) ; `null` = disponibles ou sans objet. */
export function sourceLaterBlockedReason(r: FileResult | null | undefined): string | null {
  if (!r || isSourceGone(r)) return null;
  if (r.verify?.status !== "ok") {
    return "Disponible quand tout est conforme : le fichier d'origine n'est jamais touché si un contrôle a échoué.";
  }
  return null;
}

/** Libellé du dossier de destination affiché sur le bouton « Déplacer » (vide → `_originals`). */
export function moveDirLabel(configured: string): string {
  const raw = configured.trim().replace(/^"+|"+$/g, "").trim();
  return raw === "" ? DEFAULT_SOURCE_MOVE_DIR : raw;
}

/** Texte de confirmation (une action sur un fichier se défait mal : on demande avant). */
export function laterConfirmText(action: LaterSourceAction, configuredDir: string): string {
  return action === "trash"
    ? "Mettre le fichier d'origine à la corbeille ? S'il est trop gros pour elle, il reste à sa place."
    : `Déplacer le fichier d'origine vers « ${moveDirLabel(configuredDir)} » ?`;
}
