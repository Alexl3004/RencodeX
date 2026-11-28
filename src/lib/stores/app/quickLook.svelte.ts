// quickLook.svelte.ts — aperçu rapide d'un fichier de la file (QuickLook.svelte) : ouvert ou non, et sur quel fichier.
// Ouvert par un double-clic sur une ligne ou une vignette (FileTable) ou par le menu clic droit ; il suit ensuite le
// fichier focalisé (flèches, clic) tant qu'il est ouvert. État d'affichage seul : rien n'est enregistré.

class QuickLookState {
  /** Fichier affiché (chemin source) ; `null` = aperçu fermé. */
  path = $state<string | null>(null);

  get open(): boolean { return this.path !== null; }

  show(path: string) { this.path = path; }
  close() { this.path = null; }
}

export const quickLook = new QuickLookState();
