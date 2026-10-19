// Réordonnancement des lignes par glisser-déposer (pointer events).
//
// ⚠️ Pointer events et NON drag&drop HTML5 : dans une webview Tauri,
// "dragDropEnabled" intercepte le drag natif pour le dépôt de fichiers OS, ce qui
// empêche le drag&drop DOM classique. Le dépôt de fichiers reste géré par
// fileDrop.ts (listener Tauri unique) — ce module n'y touche pas.
//
// Le drag ne démarre qu'après DRAG_THRESHOLD px de déplacement bouton enfoncé, pour
// éviter tout déplacement accidentel (clic, double-clic de renommage, sélection).

export const DRAG_THRESHOLD = 6;

export interface RowDragOptions {
  /** true = ne pas armer (ex. renommage inline en cours). */
  isBlocked: () => boolean;
  /** Appelé au relâchement sur une autre ligne. */
  onDrop: (fromPath: string, toPath: string) => void;
  /** Sélecteur des éléments déposables (défaut : les lignes de fichiers). */
  itemSelector?: string;
  /** Clé `dataset` portant l'identifiant de l'élément (défaut : `filePath`). */
  itemKey?: string;
}

export class RowDragController {
  draggedPath = $state<string | null>(null);
  dragOverPath = $state<string | null>(null);
  active = $state(false);

  #pendingPath: string | null = null;
  #startX = 0;
  #startY = 0;
  // Après un vrai drag, le navigateur émet un « click » au relâchement : on l'ignore.
  #suppressNextClick = false;
  #opts: RowDragOptions;

  constructor(opts: RowDragOptions) {
    this.#opts = opts;
  }

  /** À appeler depuis onpointerdown d'une ligne déplaçable. */
  arm = (e: PointerEvent, path: string) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    // Ne pas armer depuis un contrôle interactif ni pendant un renommage.
    if (t.closest("button, input, textarea, a, select")) return;
    if (this.#opts.isBlocked()) return;
    this.#pendingPath = path;
    this.#startX = e.clientX;
    this.#startY = e.clientY;
    window.addEventListener("pointermove", this.#onMove);
    window.addEventListener("pointerup", this.#end);
    window.addEventListener("pointercancel", this.#end);
  };

  /** true si le click courant est le « click » fantôme émis au relâchement d'un drag. */
  consumeSuppressedClick(): boolean {
    return this.#suppressNextClick;
  }

  dispose() {
    this.#detach();
    document.body.classList.remove("row-dragging");
  }

  #onMove = (e: PointerEvent) => {
    // Bouton relâché hors de la fenêtre (pointerup perdu) : on termine proprement au lieu de rester « collé ».
    if (e.buttons === 0) { this.#end(); return; }
    if (!this.active) {
      if (!this.#pendingPath) return;
      if (Math.hypot(e.clientX - this.#startX, e.clientY - this.#startY) < DRAG_THRESHOLD) return;
      // Seuil franchi → le drag démarre vraiment.
      this.draggedPath = this.#pendingPath;
      this.dragOverPath = this.#pendingPath;
      this.active = true;
      document.body.classList.add("row-dragging");
      window.getSelection()?.removeAllRanges();
    }
    e.preventDefault();
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    const row = el?.closest<HTMLElement>(this.#opts.itemSelector ?? "tr[data-file-path]");
    const path = row?.dataset[this.#opts.itemKey ?? "filePath"];
    if (path && path !== this.dragOverPath) this.dragOverPath = path;
  };

  #end = () => {
    this.#detach();
    if (this.active) {
      this.#suppressNextClick = true;
      setTimeout(() => (this.#suppressNextClick = false), 0);
      if (this.draggedPath && this.dragOverPath && this.draggedPath !== this.dragOverPath) {
        this.#opts.onDrop(this.draggedPath, this.dragOverPath);
      }
    }
    this.#pendingPath = null;
    this.draggedPath = null;
    this.dragOverPath = null;
    this.active = false;
    document.body.classList.remove("row-dragging");
  };

  #detach() {
    window.removeEventListener("pointermove", this.#onMove);
    window.removeEventListener("pointerup", this.#end);
    window.removeEventListener("pointercancel", this.#end);
  }
}
