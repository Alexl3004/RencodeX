// motion.ts — lecture des réglages d'animation côté JS (défilement, surlignage).
// Les réglages sont posés sur <html> par appearance.svelte.ts (attributs data-*) :
// ce module n'importe donc aucun store et reste utilisable partout (y compris en test).

/** `smooth` si le défilement animé est actif (Paramètres › Animations), `auto` sinon. */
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
