// queueViews.svelte.ts — préférence « colonne de vues repliée » (direction Studio, QueueViews.svelte). Persistée localement.
// La colonne se replie aussi d'elle-même sous `QUEUE_VIEWS_MIN_WIDTH` de largeur de fenêtre, sans toucher au choix
// enregistré : il s'applique de nouveau dès que la fenêtre s'élargit.

export const QUEUE_VIEWS_STORAGE_KEY = "rencodex.queueViews.collapsed";
/** En dessous de cette largeur de fenêtre (px), la colonne de vues est repliée d'office ; le rail reste visible. */
export const QUEUE_VIEWS_MIN_WIDTH = 1100;
/** En dessous de celle-ci (px), la colonne ne montre que les affiches. */
export const QUEUE_VIEWS_TEXT_MIN_WIDTH = 1320;

/** Colonne affichée ? Choix de l'utilisateur ET place suffisante. Pur : testable. */
export function queueViewsShown(collapsed: boolean, viewportWidth: number): boolean {
  return !collapsed && viewportWidth >= QUEUE_VIEWS_MIN_WIDTH;
}

class QueueViewsStore {
  collapsed = $state(false);
  /** Largeur de la fenêtre (px), déclarée par la page. */
  viewportWidth = $state(1366);

  /** Colonne affichée (choix de l'utilisateur ET place suffisante). */
  get shown(): boolean {
    return queueViewsShown(this.collapsed, this.viewportWidth);
  }
  /** Assez de place pour afficher la colonne : le bouton de repli n'a de sens qu'à partir de là. */
  get roomy(): boolean {
    return this.viewportWidth >= QUEUE_VIEWS_MIN_WIDTH;
  }

  /** Affiches seules : fenêtre trop étroite pour les titres. */
  get narrow(): boolean {
    return this.viewportWidth < QUEUE_VIEWS_TEXT_MIN_WIDTH;
  }

  constructor() {
    try {
      if (typeof localStorage !== "undefined") this.collapsed = localStorage.getItem(QUEUE_VIEWS_STORAGE_KEY) === "1";
    } catch {
      /* stockage indisponible → dépliée */
    }
  }

  set(value: boolean) {
    this.collapsed = value;
    try {
      localStorage.setItem(QUEUE_VIEWS_STORAGE_KEY, value ? "1" : "0");
    } catch {
      /* quota / indisponible : on garde l'état en mémoire */
    }
  }

  toggle() {
    this.set(!this.collapsed);
  }
}

export const queueViews = new QueueViewsStore();
