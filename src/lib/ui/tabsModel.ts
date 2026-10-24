// tabsModel.ts — logique pure de base/Tabs : identifiants ARIA et navigation clavier.
// Séparée du composant pour être testée sans DOM.

export interface TabLike {
  id: string;
  disabled?: boolean;
}

/** Identifiant DOM d'un onglet (cible de `aria-labelledby` côté panneau). */
export const tabDomId = (prefix: string, id: string): string => `${prefix}-tab-${id}`;

/** Identifiant DOM du panneau associé (valeur de `aria-controls` côté onglet). */
export const panelDomId = (prefix: string, id: string): string => `${prefix}-panel-${id}`;

/** Touches gérées par la liste d'onglets (orientation horizontale). */
export const TAB_NAV_KEYS = ["ArrowLeft", "ArrowRight", "Home", "End"] as const;
export type TabNavKey = (typeof TAB_NAV_KEYS)[number];

export const isTabNavKey = (k: string): k is TabNavKey => (TAB_NAV_KEYS as readonly string[]).includes(k);

/**
 * Onglet à activer pour `key`, en sautant les onglets désactivés.
 *  - ← / → : précédent / suivant, avec retour à l'autre extrémité (modèle WAI-ARIA) ;
 *  - Home / End : premier / dernier onglet actif.
 * `null` si rien à faire (aucun onglet activable, ou touche non gérée).
 */
export function nextEnabledTab(tabs: readonly TabLike[], currentId: string, key: string): string | null {
  if (!isTabNavKey(key)) return null;
  const enabled = tabs.filter((t) => !t.disabled);
  if (enabled.length === 0) return null;
  if (key === "Home") return enabled[0].id;
  if (key === "End") return enabled[enabled.length - 1].id;

  const step = key === "ArrowRight" ? 1 : -1;
  const n = tabs.length;
  const from = tabs.findIndex((t) => t.id === currentId);
  // Point de départ inconnu : on part du bord, dans le sens de la flèche.
  let i = from >= 0 ? from : step === 1 ? -1 : 0;
  for (let k = 0; k < n; k++) {
    i = (i + step + n) % n;
    if (!tabs[i].disabled) return tabs[i].id;
  }
  return null;
}

/**
 * Onglet qui porte `tabindex="0"` (les autres : -1). L'onglet actif s'il est activable, sinon le
 * premier activable (pour qu'un tablist dont l'actif est désactivé reste atteignable), sinon null.
 */
export function tabStopId(tabs: readonly TabLike[], activeId: string): string | null {
  const active = tabs.find((t) => t.id === activeId);
  if (active && !active.disabled) return active.id;
  return tabs.find((t) => !t.disabled)?.id ?? null;
}

/**
 * Onglets internes des fenêtres d'outils (base/TabView) : TOUS les panneaux restent montés, les inactifs sont
 * `hidden`. Conséquence voulue : l'état local (saisies, règles dépliées) survit au changement d'onglet, et la
 * recherche / la palette retrouvent une ligne même dans un onglet inactif.
 * Pour révéler une ligne située dans un panneau caché, `searchHighlight.revealElement` envoie cet événement au
 * panneau ; TabView active alors son onglet (de façon synchrone) avant le défilement.
 */
export const REVEAL_TAB_EVENT = "rx-reveal-tab";

/** Onglet réellement affiché : `active` s'il existe, sinon le premier (valeur inconnue, liste modifiée). */
export function resolveActiveTab(tabs: readonly { id: string }[], active: string | undefined): string {
  return tabs.find((t) => t.id === active)?.id ?? tabs[0]?.id ?? "";
}
