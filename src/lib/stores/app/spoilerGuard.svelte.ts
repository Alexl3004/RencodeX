// spoilerGuard.svelte.ts — anti-spoil des aperçus image (vue Rendu pendant l'encodage, mini-lecteur de l'inspecteur).
//   · `blur` : flou fort sur l'image fixe de la source dans la file (vignettes grille / liste), l'aperçu rapide et le
//     mini-lecteur de l'inspecteur. ACTIVÉ par défaut ; levé dans le lecteur dès que l'utilisateur lance la lecture.
//   · `renderBlur` : même flou, pour l'aperçu de la vue « Lot en cours » seulement. Réglage à part : flouter pendant
//     l'encodage ne doit pas flouter la file, et inversement. Sans choix enregistré, il reprend `blur` (comportement
//     d'avant la séparation, où un seul réglage valait pour les deux).
//   · `renderHidden` : vue Rendu sans image de la source ; l'affiche TMDB la remplace si l'œuvre est détectée, sinon la
//     zone disparaît. (Dans l'inspecteur, masquer l'aperçu passe par `inspectorPreview`.)
// Préférences d'affichage seulement, persistées localement.

export const SPOILER_BLUR_KEY = "rencodex.spoiler.blur";
export const SPOILER_RENDER_BLUR_KEY = "rencodex.spoiler.renderBlur";
export const SPOILER_RENDER_HIDDEN_KEY = "rencodex.spoiler.renderHidden";

function readFlag(key: string, fallback: boolean): boolean {
  try {
    if (typeof localStorage === "undefined") return fallback;
    const v = localStorage.getItem(key);
    return v === null ? fallback : v === "1";
  } catch {
    return fallback; // stockage indisponible
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, value ? "1" : "0");
  } catch {
    /* quota / indisponible : le choix reste en mémoire */
  }
}

class SpoilerGuardStore {
  blur = $state(readFlag(SPOILER_BLUR_KEY, true));
  renderBlur = $state(readFlag(SPOILER_RENDER_BLUR_KEY, readFlag(SPOILER_BLUR_KEY, true)));
  renderHidden = $state(readFlag(SPOILER_RENDER_HIDDEN_KEY, false));

  /** Flou de la file et du lot en cours, d'un coup (assistant : inutile pour ses propres vidéos). */
  setAll(on: boolean) {
    if (this.blur !== on) this.toggleBlur();
    if (this.renderBlur !== on) this.toggleRenderBlur();
  }

  toggleBlur() {
    this.blur = !this.blur;
    writeFlag(SPOILER_BLUR_KEY, this.blur);
  }

  toggleRenderBlur() {
    this.renderBlur = !this.renderBlur;
    writeFlag(SPOILER_RENDER_BLUR_KEY, this.renderBlur);
  }

  toggleRenderHidden() {
    this.renderHidden = !this.renderHidden;
    writeFlag(SPOILER_RENDER_HIDDEN_KEY, this.renderHidden);
  }
}

export const spoilerGuard = new SpoilerGuardStore();
