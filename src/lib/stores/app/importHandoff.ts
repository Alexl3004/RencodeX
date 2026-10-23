// importHandoff.ts — relais « Restaurer » : la fenêtre Sauvegardes dépose le JSON d'une sauvegarde, la fenêtre Transfert
// (onglet Importer) le reprend à son montage pour afficher l'aperçu d'import habituel. Logique pure, une seule valeur en attente.

let pending: string | null = null;

/** Dépose le JSON à importer (écrase une valeur déjà en attente). */
export function setImportHandoff(json: string): void {
  pending = json;
}

/** Reprend le JSON en attente et le vide (`null` s'il n'y en a pas) : une restauration ne s'applique qu'une fois. */
export function takeImportHandoff(): string | null {
  const v = pending;
  pending = null;
  return v;
}
