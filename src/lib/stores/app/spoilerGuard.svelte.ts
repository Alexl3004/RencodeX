// spoilerGuard.svelte.ts — anti-spoil des aperçus image (vue Rendu pendant l'encodage, mini-lecteur de l'inspecteur).
//   · `blur` : flou fort sur l'image fixe de la source. ACTIVÉ par défaut ; levé dans le lecteur dès que l'utilisateur
//     lance la lecture (choix volontaire).
//   · `renderHidden` : vue Rendu sans image de la source ; l'affiche TMDB la remplace si l'œuvre est détectée, sinon la
//     zone disparaît. (Dans l'inspecteur, masquer l'aperçu passe par `inspectorPreview`.)
// Préférences d'affichage seulement, persistées localement.

export const SPOILER_BLUR_KEY = "rencodex.spoiler.blur";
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
  renderHidden = $state(readFlag(SPOILER_RENDER_HIDDEN_KEY, false));

  toggleBlur() {
    this.blur = !this.blur;
    writeFlag(SPOILER_BLUR_KEY, this.blur);
  }

  toggleRenderHidden() {
    this.renderHidden = !this.renderHidden;
    writeFlag(SPOILER_RENDER_HIDDEN_KEY, this.renderHidden);
  }
}

export const spoilerGuard = new SpoilerGuardStore();
