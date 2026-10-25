// ─────────────────────────────────────────────────────────────────────────────
// radioMenuModel.ts — radios exclusifs d'un sous-menu de la barre (Statistiques › Période / Codec, Affichage ›
// Thème / Densité, Notifications › Alerte dans le tableau). Logique pure, testable : le menu fournit les options
// et la valeur courante, et reçoit les lignes avec leur coche.
// ─────────────────────────────────────────────────────────────────────────────

export interface RadioChoice<T extends string = string> {
  id: T;
  label: string;
}

export interface RadioRow<T extends string = string> extends RadioChoice<T> {
  /** Radio coché : exactement un si `current` fait partie des options, aucun sinon. */
  checked: boolean;
}

export function buildRadios<T extends string>(options: readonly RadioChoice<T>[], current: T): RadioRow<T>[] {
  return options.map((o) => ({ id: o.id, label: o.label, checked: o.id === current }));
}

/** Valeur courante affichée à droite de l'entrée parente : libellé de l'option cochée, `undefined` sinon. */
export function radioValue<T extends string>(options: readonly RadioChoice<T>[], current: T): string | undefined {
  return options.find((o) => o.id === current)?.label;
}
