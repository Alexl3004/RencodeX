// sessionHistory.ts
// Historique court Annuler / Rétablir (Ctrl+Z / Ctrl+Maj+Z). Pur : aucune dépendance Svelte / Tauri.
//
// Principe : avant chaque modification annulable, on empile un INSTANTANÉ de l'état d'avant
// (`push`). Annuler (`undo`) rend le dernier instantané et empile l'état courant côté « refaire » ;
// Rétablir (`redo`) fait l'inverse. Toute nouvelle modification vide la pile « refaire ».
// Chaque entrée porte le libellé de l'action qu'elle défait (« Suppression de 3 fichiers »…).

export interface HistoryEntry<S> {
  id: number;
  label: string;
  state: S;
  /** Rappelé après restauration par « Annuler » (ex. remettre le dossier de sortie). */
  onUndo?: () => void;
}

/** Nombre d'entrées conservées (les plus anciennes sont oubliées). */
export const MAX_HISTORY = 30;

export class History<S> {
  #past: HistoryEntry<S>[] = [];
  #future: HistoryEntry<S>[] = [];
  #nextId = 1;

  constructor(readonly max: number = MAX_HISTORY) {}

  get canUndo(): boolean { return this.#past.length > 0; }
  get canRedo(): boolean { return this.#future.length > 0; }
  get undoLabel(): string | null { return this.#past.at(-1)?.label ?? null; }
  get redoLabel(): string | null { return this.#future.at(-1)?.label ?? null; }
  get undoId(): number | null { return this.#past.at(-1)?.id ?? null; }
  get size(): number { return this.#past.length; }

  /** Empile l'état d'AVANT une modification ; retourne l'id de l'entrée. Vide « refaire ». */
  push(label: string, state: S, onUndo?: () => void): number {
    const id = this.#nextId++;
    this.#past.push({ id, label, state, onUndo });
    if (this.#past.length > this.max) this.#past.shift();
    this.#future = [];
    return id;
  }

  /** Dernière entrée à défaire, ou null. `current` = état actuel (devient « refaire »). */
  undo(current: S): HistoryEntry<S> | null {
    const e = this.#past.pop();
    if (!e) return null;
    this.#future.push({ id: e.id, label: e.label, state: current });
    return e;
  }

  /** Dernière entrée à refaire, ou null. `current` = état actuel (redevient « annuler »). */
  redo(current: S): HistoryEntry<S> | null {
    const e = this.#future.pop();
    if (!e) return null;
    this.#past.push({ id: e.id, label: e.label, state: current });
    return e;
  }

  clear(): void {
    this.#past = [];
    this.#future = [];
  }
}

/** Libellé « 1 fichier » / « 3 fichiers » pour les entrées d'historique. */
export function filesLabel(n: number): string {
  return `${n} fichier${n > 1 ? "s" : ""}`;
}

/**
 * L'historique ne se enregistre / ne s'applique que sur une liste « posée » : pas pendant une
 * analyse, une file d'attente ou un encodage (restaurer ferait revenir des statuts en arrière).
 */
export function isHistoryIdle(statuses: readonly string[]): boolean {
  return !statuses.some((s) => s === "pending" || s === "analysing" || s === "queued" || s === "encoding");
}
