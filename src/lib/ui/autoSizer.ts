// autoSizer.ts — orchestration « mesure → taille → affichage » d'une fenêtre (sans DOM : tout est injecté, donc testable).
//
// Garanties :
//   - ORDRE : `measure()` puis `apply()` puis `reveal()`. La fenêtre n'est révélée qu'une fois à sa taille finale (spec B).
//   - Override mémorisé : il gagne ; ni `refresh` ni un changement de contenu ne le touchent (spec A).
//   - `reset()` supprime l'override puis redonne la main à l'auto-size.
//   - Suivi du contenu : GRANDIT seulement (jamais de rétrécissement pendant que l'utilisateur regarde), figé pendant
//     l'interaction (`freeze`/`thaw`), et peut être arrêté (`stopFollowing`, fenêtres à sous-vues : pas de saut au changement d'onglet).
//     Seuls `force` (changement de viewport) et `reset` peuvent rétrécir.

import { computeAutoSize, resolveSize, type Size, type SizeLimits, type SizeOverrides, type Viewport } from "./windowSizing";

export interface AutoSizerDeps {
  id: string;
  limits: SizeLimits;
  overrides: SizeOverrides;
  viewport: () => Viewport;
  /** Taille naturelle du contenu (chrome compris), mesurée fenêtre non contrainte. `null` si impossible. */
  measure: () => Size | null;
  /** Écrit la taille (et recadre la position). */
  apply: (size: Size) => void;
  /** Rend la fenêtre visible. Appelé UNE fois, après le premier `apply`. */
  reveal: () => void;
  /** Repasse en mode « mesure » (contenu non contraint) avant une nouvelle mesure. Optionnel. */
  beginMeasure?: () => void;
  endMeasure?: () => void;
}

export function createAutoSizer(d: AutoSizerDeps) {
  let revealed = false;
  let frozen = false;
  let pending = false;
  let following = true;
  let current: Size | null = null;

  const target = (): Size => {
    const vp = d.viewport();
    const auto = computeAutoSize(d.measure(), vp, d.limits);
    return resolveSize(auto, d.overrides.get(d.id), vp, d.limits);
  };

  function run(force: boolean): void {
    // Un override est une taille FIXE : rien à mesurer, rien à recalculer, sauf le premier affichage.
    if (d.overrides.has(d.id) && revealed) return;
    d.beginMeasure?.();
    let size: Size;
    try { size = target(); } finally { d.endMeasure?.(); }
    // Grandit seulement : le contenu qui se réduit (ou une vue plus courte) ne fait pas rétrécir la fenêtre.
    if (!force && current) size = { width: Math.max(size.width, current.width), height: Math.max(size.height, current.height) };
    if (!current || size.width !== current.width || size.height !== current.height) { current = size; d.apply(size); }
    if (!revealed) { revealed = true; d.reveal(); }
  }

  return {
    /** Première mesure (avant paint) : mesure → apply → reveal. */
    start: () => run(true),
    /** Contenu modifié : grandit si besoin. `force` (viewport changé) recalcule aussi vers le bas. Sans effet si override. */
    refresh(o: { force?: boolean } = {}): void {
      if (!revealed) return;
      if (!o.force && !following) return;
      if (frozen && !o.force) { pending = true; return; }
      run(!!o.force);
    },
    /** L'utilisateur interagit : plus aucune modification de taille (sauf viewport) tant que `thaw` n'est pas appelé. */
    freeze(): void { frozen = true; },
    thaw(): void { frozen = false; if (pending) { pending = false; this.refresh(); } },
    /** Fin du suivi du contenu (fenêtre à sous-vues, passé le temps de chargement). Le viewport reste suivi. */
    stopFollowing(): void { following = false; pending = false; },
    /** L'utilisateur a fini un redimensionnement manuel : la taille devient l'override. */
    userResized(size: Size): void { d.overrides.set(d.id, size); current = size; },
    /** « Réinitialiser la taille » : supprime l'override, rend la main à l'auto-size. */
    reset(): void { d.overrides.clear(d.id); run(true); },
    get revealed(): boolean { return revealed; },
  };
}
