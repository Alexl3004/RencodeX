// inspectorPanel.svelte.ts — préférence « inspecteur replié » (bouton de son en-tête, bouton de la barre de la file,
// raccourci « toggle-inspector »). Même principe que la colonne de vues (queueViews) : choix persisté localement, et
// repli d'office sous `INSPECTOR_MIN_WIDTH` de largeur de fenêtre sans toucher au choix enregistré.
// Inspecteur replié : la file prend toute la largeur (l'aperçu rapide d'un fichier s'ouvre au double-clic, QuickLook).
// État d'affichage seul : l'inspecteur reste monté (onglet, défilement et brouillons conservés).

export const INSPECTOR_PANEL_STORAGE_KEY = "rencodex.inspector.collapsed";
/** En dessous de cette largeur de fenêtre (px), l'inspecteur est replié d'office : la file (rail, liste) n'aurait plus la place à côté de ses 420 px minimum. */
export const INSPECTOR_MIN_WIDTH = 960;

/** Inspecteur affiché ? Choix de l'utilisateur ET place suffisante. Pur : testable. */
export function inspectorPanelShown(collapsed: boolean, viewportWidth: number): boolean {
  return !collapsed && viewportWidth >= INSPECTOR_MIN_WIDTH;
}

class InspectorPanelStore {
  collapsed = $state(false);
  /** Écrans du lot (revue, lot en cours, synthèse) : onglet du panneau de droite, celui de l'écran ou l'inspecteur. Non enregistré. */
  lotTab = $state<"lot" | "file">("lot");
  /** Largeur de la fenêtre (px), déclarée par la page. */
  viewportWidth = $state(1366);

  /** Inspecteur affiché (choix de l'utilisateur ET place suffisante). */
  get shown(): boolean {
    return inspectorPanelShown(this.collapsed, this.viewportWidth);
  }
  /** Assez de place pour l'afficher : le bouton de réouverture n'a de sens qu'à partir de là. */
  get roomy(): boolean {
    return this.viewportWidth >= INSPECTOR_MIN_WIDTH;
  }

  constructor() {
    try {
      if (typeof localStorage !== "undefined") this.collapsed = localStorage.getItem(INSPECTOR_PANEL_STORAGE_KEY) === "1";
    } catch {
      /* stockage indisponible → affiché */
    }
  }

  set(value: boolean) {
    this.collapsed = value;
    try {
      localStorage.setItem(INSPECTOR_PANEL_STORAGE_KEY, value ? "1" : "0");
    } catch {
      /* quota / indisponible : on garde l'état en mémoire */
    }
  }

  /**
   * Une demande explicite d'onglet ou de fichier (lien « Infos », rapport de vérification, raccourci d'onglet…) rouvre
   * l'inspecteur replié par l'utilisateur : sinon elle n'aurait aucun effet visible. Fenêtre trop étroite : rien.
   */
  reveal() {
    this.lotTab = "file";
    if (this.collapsed && this.roomy) this.set(false);
  }

  toggle() {
    this.set(!this.collapsed);
  }
}

export const inspectorPanel = new InspectorPanelStore();
