// cancelCleanup.ts — ce que l'annulation a laissé derrière elle (fichier partiel, dossier de bibliothèque créé pour
// lui), d'après les événements `partial-file-deleted` / `partial-file-delete-failed`. Pur : aucun store.

/** Résultat du nettoyage du fichier annulé pendant son encodage. */
export interface CancelCleanup {
  /** Le fichier partiel a été supprimé. */
  deleted: boolean;
  /** Dossiers vides retirés de la bibliothèque (écriture directe). */
  dirsRemoved: number;
  /** Chemin du fichier partiel. */
  partPath: string;
}

/** Charge utile des deux événements (le garde-fou taille émet aussi `partial-file-deleted`, sans `reason`). */
export interface CleanupEvent {
  path: string;
  name: string;
  reason?: string;
  source?: string | null;
  dirs_removed?: number;
}

/** Nettoyage d'une annulation et fichier source concerné ; `null` pour tout autre événement (garde-fou taille…). */
export function cleanupFromEvent(p: CleanupEvent, deleted: boolean): { source: string; cleanup: CancelCleanup } | null {
  if (p.reason !== "cancel" || !p.source) return null;
  return { source: p.source, cleanup: { deleted, dirsRemoved: Math.max(0, p.dirs_removed ?? 0), partPath: p.path } };
}

/** Texte court de la colonne Destination de la synthèse. */
export function cleanupNote(c: CancelCleanup): string {
  if (!c.deleted) return "Partiel non supprimé";
  if (c.dirsRemoved === 0) return "Partiel supprimé";
  return c.dirsRemoved > 1 ? "Partiel supprimé · dossiers vides retirés" : "Partiel supprimé · dossier vide retiré";
}
