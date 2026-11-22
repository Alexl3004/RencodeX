// middleTrim.ts — nom de fichier coupé au milieu dans les cartes de la grille (affichage seul).
// Les fichiers d'une même série ne diffèrent que par la fin du nom (« … S01E03 VOSTFR … ») : une coupe classique à droite
// les rend tous identiques. On découpe le nom en tête (titre, tronquée en premier) et queue (à partir de l'épisode,
// sinon les derniers caractères avant l'extension), que la carte affiche côte à côte.

const TAIL_FALLBACK = 14;

/**
 * File groupée par œuvre (le titre est dans l'en-tête du bloc) : le nom part de l'épisode, seule la tête est tronquée
 * (à droite) et l'extension reste visible. Sans épisode repérable avant la fin du titre, coupe au milieu classique.
 */
export function splitFromEpisode(name: string, episode?: string | null): { head: string; tail: string } {
  const ep = episode?.trim();
  const i = ep ? name.toLowerCase().lastIndexOf(ep.toLowerCase()) : -1;
  if (i <= 0) return splitMiddle(name, episode);
  const rest = name.slice(i);
  const dot = rest.lastIndexOf(".");
  return dot > 0 ? { head: rest.slice(0, dot), tail: rest.slice(dot) } : { head: rest, tail: "" };
}

export function splitMiddle(name: string, episode?: string | null): { head: string; tail: string } {
  const ep = episode?.trim();
  if (ep) {
    const i = name.toLowerCase().lastIndexOf(ep.toLowerCase());
    if (i > 0) return { head: name.slice(0, i), tail: name.slice(i) };
  }
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? dot : name.length;
  if (stem <= TAIL_FALLBACK * 2) return { head: name, tail: "" };
  const cut = stem - TAIL_FALLBACK;
  return { head: name.slice(0, cut), tail: name.slice(cut) };
}
