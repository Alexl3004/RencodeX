// rowFlash.svelte.ts — lignes de la file à mettre en évidence juste après une action de l'utilisateur sur plusieurs
// fichiers (préréglage, type, « Rendre aux règles »…). État d'interface seulement : aucune donnée de fichier n'est
// lue ni modifiée ici. Les lignes et tuiles posent `.anim-row-hit` tant que leur chemin est marqué (app.css).
// Style et durée : Paramètres › Apparence › Animations › Surlignage (`hit`, `hitMs`) ; « Aucun » ou animations
// coupées → rien n'est marqué.
import { appearance } from "#lib/stores/appearance/appearance.svelte";

class RowFlashStore {
  paths = $state<ReadonlySet<string>>(new Set());
  #timer: ReturnType<typeof setTimeout> | undefined;
  #frame = 0;

  /** Met en évidence `paths` (remplace un marquage en cours ; un second appel sur les mêmes lignes relance l'effet). */
  mark(paths: readonly string[]) {
    if (paths.length === 0) return;
    const m = appearance.resolvedMotion;
    if (m.hit === "none" || m.scale === 0) return;
    clearTimeout(this.#timer);
    cancelAnimationFrame(this.#frame);
    // Vider puis remarquer à l'image suivante : la classe est retirée puis reposée, l'animation repart de zéro.
    this.paths = new Set();
    this.#frame = requestAnimationFrame(() => {
      this.paths = new Set(paths);
      this.#timer = setTimeout(() => (this.paths = new Set()), m.hitMs + 100);
    });
  }

  /** Ligne à faire défiler en vue (FileTable la lit puis la vide). */
  revealPath = $state<string | null>(null);

  /** Montre des fichiers de la file : le premier devient visible, tous sont mis en évidence. */
  reveal(paths: readonly string[]) {
    this.revealPath = paths[0] ?? null;
    this.mark(paths);
  }

  has(path: string): boolean {
    return this.paths.has(path);
  }
}

export const rowFlash = new RowFlashStore();
