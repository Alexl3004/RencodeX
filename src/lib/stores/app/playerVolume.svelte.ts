// playerVolume.svelte.ts — volume commun à tous les lecteurs (calages, lecteur de l'inspecteur mini et agrandi).
// Mémorisé localement : on retrouve le même niveau d'un lecteur à l'autre et d'une session à l'autre.

export const PLAYER_VOLUME_STORAGE_KEY = "rencodex.playerVolume";

/** Pas du clavier et de la molette (10 %). */
export const VOLUME_STEP = 0.1;

const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1);

class PlayerVolumeStore {
  /** Niveau 0 → 1 (indépendant de la coupure : rétablir le son retrouve ce niveau). */
  volume = $state(1);
  muted = $state(false);

  constructor() {
    try {
      const raw = typeof localStorage !== "undefined" ? localStorage.getItem(PLAYER_VOLUME_STORAGE_KEY) : null;
      if (raw) {
        const v = JSON.parse(raw) as { volume?: number; muted?: boolean };
        this.volume = clamp01(v.volume ?? 1);
        this.muted = v.muted === true;
      }
    } catch {
      /* stockage indisponible ou illisible : plein volume */
    }
  }

  /** Volume réellement appliqué aux éléments média. */
  get effective(): number {
    return this.muted ? 0 : this.volume;
  }

  set(v: number) {
    this.volume = clamp01(Math.round(v * 100) / 100);
    // Monter le curseur rétablit le son ; le descendre à zéro revient à couper.
    this.muted = this.volume === 0;
    this.save();
  }

  step(delta: number) {
    this.set((this.muted ? 0 : this.volume) + delta);
  }

  toggleMute() {
    if (this.muted && this.volume === 0) this.volume = 0.5;
    this.muted = !this.muted;
    this.save();
  }

  private save() {
    try {
      localStorage.setItem(PLAYER_VOLUME_STORAGE_KEY, JSON.stringify({ volume: this.volume, muted: this.muted }));
    } catch {
      /* quota / indisponible : le réglage reste en mémoire */
    }
  }
}

export const playerVolume = new PlayerVolumeStore();
