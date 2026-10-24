// focusPolicy.ts — règle pure : peut-on déplacer le focus clavier sans arracher une saisie en cours ?
// Utilisée après un scroll automatique (clic « Modifier », navigation depuis la recherche).

/** Sous-ensemble de HTMLElement lu ici : permet de tester sans DOM. */
export interface FocusLike {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
}

const TEXT_INPUT_TYPES = new Set(["", "text", "search", "email", "url", "tel", "password", "number"]);

/** L'élément reçoit du texte tapé (champ, zone de texte, liste déroulante, contenu éditable). */
export function isTextEditing(el: FocusLike | null | undefined): boolean {
  if (!el) return false;
  const tag = (el.tagName ?? "").toLowerCase();
  if (tag === "textarea" || tag === "select") return true;
  if (tag === "input") return TEXT_INPUT_TYPES.has((el.type ?? "text").toLowerCase());
  return el.isContentEditable === true;
}

/**
 * `true` si `target` peut prendre le focus : rien n'a le focus, il est déjà sur `target`, ou il est
 * sur un élément non textuel (bouton, lien…). `false` si l'utilisateur tape ailleurs.
 */
export function canTakeFocus(
  active: FocusLike | null | undefined,
  target: FocusLike | null | undefined,
): boolean {
  if (!target) return false;
  if (!active || active === target) return true;
  return !isTextEditing(active);
}
