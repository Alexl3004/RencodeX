// presetScope.ts — portée d'un réglage de la fiche d'un préréglage, dite de la même façon dans tous ses onglets.

export const SCOPE_PRESET = "Ce préréglage";
export const SCOPE_ALL = "Tous les préréglages";
/** Réglage facultatif : propre au préréglage s'il est mémorisé avec lui, commun sinon. */
export const scopeOf = (included: boolean): string => (included ? SCOPE_PRESET : SCOPE_ALL);
