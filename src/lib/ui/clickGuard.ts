// clickGuard.ts — un bouton qui en remplace un autre au même endroit ne doit pas recevoir la fin d'un double-clic :
// « Pause » apparaît sous le pointeur quelques millisecondes après un clic sur « Lancer ».

/** Délai de double-clic par défaut de Windows (500 ms), avec un peu de marge. */
export const DOUBLE_CLICK_MS = 600;

/** Le clic arrive-t-il trop tôt après l'apparition du bouton pour le viser ? */
export function isStrayClick(shownAt: number, now: number): boolean {
  return now - shownAt < DOUBLE_CLICK_MS;
}
