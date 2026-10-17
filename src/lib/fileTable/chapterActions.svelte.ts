// chapterActions.svelte.ts
// Pont entre les raccourcis clavier (liste de fichiers) et le panneau de pistes d'une ligne : la liste
// déplie la ligne focalisée puis dépose ici une demande ; le panneau de CE fichier la consomme dès qu'il
// est monté (ou aussitôt s'il l'est déjà). Une demande trop ancienne est ignorée, pour qu'un panneau
// qui n'apparaît jamais ne la déclenche pas par surprise plus tard.

export type ChapterAction = "add" | "import" | "export";

export interface ChapterRequest {
  path: string;
  action: ChapterAction;
  at: number;
}

/** Durée de validité d'une demande (ms). */
export const CHAPTER_REQUEST_TTL_MS = 2000;

let pending = $state<ChapterRequest | null>(null);

export const chapterActions = {
  get pending(): ChapterRequest | null {
    return pending;
  },
  request(path: string, action: ChapterAction) {
    pending = { path, action, at: Date.now() };
  },
  clear() {
    pending = null;
  },
};
