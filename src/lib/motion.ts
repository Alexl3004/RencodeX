// motion.ts — animations de toute l'application.
// Windows « Effets d'animation » désactivé → WebView2 expose prefers-reduced-motion: reduce.
// Par défaut on le respecte (Paramètres › Animations › « Suivre Windows ») ; « Toujours animer »
// ignore ce réglage. Côté CSS, la classe `motion-always` sur <html> (posée par le store
// d'apparence) neutralise les règles prefers-reduced-motion (voir app.css). Ce module couvre
// ce que le CSS ne peut pas : transitions Svelte, défilement programmatique, animations JS.

/** true si les animations doivent être coupées (Windows les coupe ET l'utilisateur suit Windows). */
export function reducedMotion(): boolean {
  if (typeof matchMedia === "undefined") return false;
  // Classe posée par le store d'apparence (réglage « Toujours animer »).
  if (document.documentElement.classList.contains("motion-always")) return false;
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Comportement de défilement : « smooth » seulement si les animations sont actives. */
export function scrollBehavior(): ScrollBehavior {
  return reducedMotion() ? "auto" : "smooth";
}
