// nativeGuard.ts — neutralise les comportements « navigateur » de WebView2 pour que
// l'app se comporte comme une application Windows normale : pas de rechargement (F5,
// Ctrl+R), d'impression (Ctrl+P, Ctrl+Maj+P), d'enregistrement de page (Ctrl+S), de
// code source (Ctrl+U), de navigation arrière/avant (Alt+←/→, boutons latéraux de la
// souris), de zoom natif (Ctrl+molette, Ctrl+ +/-/0), etc.
// La logique de décision est pure (testable sans DOM) ; `installNativeGuard` branche
// les écouteurs. Actif uniquement dans l'app compilée : `tauri dev` garde F5 / F12.

/** Sous-ensemble de KeyboardEvent utilisé par la décision. */
export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/** Ctrl + lettre : fonctions de navigateur sans équivalent utile dans l'app. */
const CTRL_LETTERS = new Set(["r", "p", "s", "u", "g", "j", "n", "t", "w", "h", "d", "e", "k", "o", "l", "f", "b"]);
/** Ctrl+Maj + lettre / touche (Maj+Z, Maj+V, Maj+flèches… restent libres : édition de texte). */
const CTRL_SHIFT_KEYS = new Set(["i", "c", "j", "p", "r", "s", "n", "t", "o", "b", "w"]);
/** Touches de fonction du navigateur (F2 reste à l'app : renommer). */
const FN_KEYS = new Set(["f3", "f5", "f6", "f7", "f11", "f12"]);
/** Zoom natif (l'app a son propre réglage de zoom dans Apparence). */
const ZOOM_KEYS = new Set(["+", "=", "-", "_", "0"]);

/**
 * Vrai si cette frappe déclencherait une fonction native du navigateur à bloquer.
 * `allowDevtools` : laisse passer F12 (console) — utilisé en `tauri dev`.
 */
export function isNativeShortcut(e: KeyLike, allowDevtools = false): boolean {
  const key = e.key.toLowerCase();
  const ctrl = e.ctrlKey || e.metaKey;

  if (allowDevtools && key === "f12" && !ctrl && !e.altKey && !e.shiftKey) return false;
  if (FN_KEYS.has(key)) return true;
  // Navigation historique : Alt+←, Alt+→, Alt+Début
  if (e.altKey && !ctrl && (key === "arrowleft" || key === "arrowright" || key === "home")) return true;
  if (!ctrl || e.altKey) return false;

  if (ZOOM_KEYS.has(key)) return true;
  if (e.shiftKey) return CTRL_SHIFT_KEYS.has(key);
  return CTRL_LETTERS.has(key);
}

/** Cible modifiable : le menu natif y est remplacé par Couper / Copier / Coller. */
export function isEditableTarget(el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement | HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) {
    return ["text", "search", "url", "tel", "email", "password", "number", ""].includes(el.type);
  }
  return false;
}

/** Installe les blocages (dev et build). Retourne la fonction de retrait. */
export function installNativeGuard(): () => void {
  const dev = !!import.meta.env.DEV;

  const onKeydown = (e: KeyboardEvent) => {
    if (isNativeShortcut(e, dev)) e.preventDefault(); // pas de stopPropagation : les raccourcis de l'app continuent de fonctionner
  };
  // Ctrl + molette = zoom natif.
  const onWheel = (e: WheelEvent) => { if (e.ctrlKey) e.preventDefault(); };
  // Boutons latéraux de la souris = précédent / suivant.
  const onMouse = (e: MouseEvent) => { if (e.button === 3 || e.button === 4) e.preventDefault(); };
  // Un fichier lâché hors zone de dépôt ferait naviguer la fenêtre vers ce fichier.
  const onDrop = (e: DragEvent) => { e.preventDefault(); };

  window.addEventListener("keydown", onKeydown);
  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("mouseup", onMouse);
  window.addEventListener("auxclick", onMouse);
  window.addEventListener("drop", onDrop);
  return () => {
    window.removeEventListener("keydown", onKeydown);
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("mouseup", onMouse);
    window.removeEventListener("auxclick", onMouse);
    window.removeEventListener("drop", onDrop);
  };
}
