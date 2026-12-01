// displayOrder.svelte.ts — ordre AFFICHÉ de la file (filtre, tri, groupement appliqués), publié par la liste.
//
// État d'affichage uniquement : le Studio s'en sert pour « Fichier précédent / suivant » (#lib/sync/seriesNav).
// La liste reste montée pendant le Studio (masquée), l'ordre reste donc à jour.

class DisplayOrderStore {
  paths = $state<readonly string[]>([]);
}

export const displayOrder = new DisplayOrderStore();
