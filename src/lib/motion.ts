// motion.ts — lecture des réglages d'animation côté JS (défilement, surlignage).
// Les réglages sont posés sur <html> par appearance.svelte.ts (attributs data-*) :
// ce module n'importe donc aucun store et reste utilisable partout (y compris en test).

/** `smooth` si le défilement animé est actif (Paramètres › Apparence › Animations), `auto` sinon. */
export function scrollBehavior(): ScrollBehavior {
  if (typeof document === "undefined") return "auto";
  return document.documentElement.getAttribute("data-smooth-scroll") === "off" ? "auto" : "smooth";
}

/** Style du surlignage de recherche : `none` = ne rien surligner. */
export function hitStyle(): "none" | "fade" | "flash" | "solid" {
  if (typeof document === "undefined") return "fade";
  const v = document.documentElement.getAttribute("data-m-hit");
  return v === "none" || v === "flash" || v === "solid" ? v : "fade";
}

/** Durée du surlignage de recherche, en millisecondes (1800 par défaut). */
export function hitDurationMs(): number {
  if (typeof document === "undefined") return 1800;
  const n = Number(document.documentElement.getAttribute("data-hit-ms"));
  return Number.isFinite(n) && n > 0 ? n : 1800;
}

/**
 * Durée d'une transition JS (Svelte `slide`, `fade`…) après réglages : 0 si le niveau est « Aucun »
 * ou si Windows coupe les animations (sauf « Toujours animer »), sinon `base` × vitesse globale.
 * Lue sur <html> comme le reste de ce module : aucune dépendance aux stores.
 */
export function motionMs(base: number): number {
  if (typeof document === "undefined") return base;
  const root = document.documentElement;
  if (root.getAttribute("data-motion") === "none") return 0;
  const osReduced =
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches &&
    root.getAttribute("data-motion-os") !== "always";
  if (osReduced) return 0;
  const n = Number.parseFloat(getComputedStyle(root).getPropertyValue("--motion-scale"));
  return Math.round(base * (Number.isFinite(n) ? n : 1));
}

/** `true` si le niveau « Réduit » est actif (pas de déplacement : fondus seulement). */
export function motionReduced(): boolean {
  return typeof document !== "undefined" && document.documentElement.getAttribute("data-motion") === "reduced";
}

// Dernière saisie de l'utilisateur : clavier ou pointeur. Sert aux animations de navigation (pages de SpaceView) :
// un changement de page déclenché au clavier (Ctrl+2, Tab + Entrée…) reste instantané, seul le clic anime.
let lastInputKeyboard = false;
if (typeof window !== "undefined") {
  window.addEventListener("keydown", () => { lastInputKeyboard = true; }, { capture: true, passive: true });
  window.addEventListener("pointerdown", () => { lastInputKeyboard = false; }, { capture: true, passive: true });
}

/** `true` si la dernière saisie venait du clavier (aucune saisie encore : `false`). */
export function lastInputWasKeyboard(): boolean {
  return lastInputKeyboard;
}
