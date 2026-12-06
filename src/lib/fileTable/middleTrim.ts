// middleTrim.ts — nom de fichier coupé au milieu dans les cartes de la grille (affichage seul).
// Les fichiers d'une même série ne diffèrent que par la fin du nom (« … S01E03 VOSTFR … ») : une coupe classique à droite
// les rend tous identiques. On découpe le nom en tête (titre, tronquée en premier) et queue (à partir de l'épisode,
// sinon les derniers caractères avant l'extension), que la carte affiche côte à côte.

const TAIL_FALLBACK = 14;

// Numéro d'épisode écrit autrement que la valeur détectée (« S01E01 » détecté, « EP01 » dans le nom) :
// S01E01, S01.E01, 1x03, EP01, Ep 01, E01, « - 01 » (numérotation absolue), éventuellement suivi de v2.
// Bornes : pas collé à une lettre ou un chiffre, pour ne pas prendre « H265 » ou « 10bit ».
const EPISODE_FORMS = /(?<![A-Za-z0-9])(?:S\d{1,3}[ ._-]?E\d{1,4}|\d{1,2}x\d{2,3}|EP?[ ._-]?\d{1,4}(?:v\d)?)(?![A-Za-z0-9])|(?<= - )\d{1,4}(?:v\d)?(?![A-Za-z0-9])/i;

/**
 * Position du numéro d'épisode dans `name` (-1 si introuvable). La valeur détectée (`episode`) est cherchée telle quelle
 * d'abord (la plus fiable), puis les écritures courantes.
 */
export function episodeIndex(name: string, episode?: string | null): number {
  const ep = episode?.trim();
  if (ep) {
    const i = name.toLowerCase().lastIndexOf(ep.toLowerCase());
    if (i >= 0) return i;
  }
  if (!ep) return -1; // pas d'épisode détecté (film) : ne rien deviner
  return name.search(EPISODE_FORMS);
}

/**
 * File groupée par œuvre (le titre est dans l'en-tête du bloc) : le nom part de l'épisode, seule la tête est tronquée
 * (à droite) et l'extension reste visible. Sans épisode repérable avant la fin du titre, coupe au milieu classique.
 */
export function splitFromEpisode(name: string, episode?: string | null): { head: string; tail: string } {
  const i = episodeIndex(name, episode);
  if (i <= 0) return splitMiddle(name, episode);
  const rest = name.slice(i);
  const dot = rest.lastIndexOf(".");
  return dot > 0 ? { head: rest.slice(0, dot), tail: rest.slice(dot) } : { head: rest, tail: "" };
}

export function splitMiddle(name: string, episode?: string | null): { head: string; tail: string } {
  const i = episodeIndex(name, episode);
  if (i > 0) return { head: name.slice(0, i), tail: name.slice(i) };
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? dot : name.length;
  if (stem <= TAIL_FALLBACK * 2) return { head: name, tail: "" };
  const cut = stem - TAIL_FALLBACK;
  return { head: name.slice(0, cut), tail: name.slice(cut) };
}
