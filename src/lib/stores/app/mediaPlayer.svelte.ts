// mediaPlayer.svelte.ts — état partagé du lecteur de l'inspecteur entre sa version mini et sa version agrandie.
//
// Chaque version a son propre moteur (`createVideoStore`) ; ce store ne garde que ce qui doit survivre au passage de
// l'une à l'autre : pistes choisies (par fichier, pour la session), fichier lu (source ou sortie), et le relais
// (position, lecture en cours) au moment d'agrandir ou de réduire. Aucune règle métier ici.

import type { SubChoice } from "#lib/inspector/playerTracks";

export type PlayerSource = "source" | "output";

export interface PlayerChoice {
  audio: number;
  sub: SubChoice;
  source: PlayerSource;
}

export interface PlayerHandoff {
  path: string;
  ms: number;
  playing: boolean;
}

const DEFAULT_CHOICE: PlayerChoice = { audio: 0, sub: "none", source: "source" };

class MediaPlayerStore {
  /** Choix par fichier (chemin source) : la mini et l'agrandie lisent et écrivent les mêmes. */
  choices = $state<Record<string, PlayerChoice>>({});
  /** Relais posé par la version qui se retire, repris (une fois) par celle qui s'affiche. */
  handoff = $state.raw<PlayerHandoff | null>(null);

  choiceFor(path: string): PlayerChoice {
    return this.choices[path] ?? DEFAULT_CHOICE;
  }

  setChoice(path: string, patch: Partial<PlayerChoice>) {
    this.choices[path] = { ...this.choiceFor(path), ...patch };
  }

  /** Demande de réduction venue d'ailleurs que la vue agrandie (rappel dans l'inspecteur) : la vue l'écoute. */
  reduceRequests = $state(0);

  requestReduce() {
    this.reduceRequests++;
  }

  hand(h: PlayerHandoff) {
    this.handoff = h;
  }

  /** Reprend le relais s'il concerne ce fichier (et l'efface). */
  take(path: string): PlayerHandoff | null {
    const h = this.handoff;
    if (!h || h.path !== path) return null;
    this.handoff = null;
    return h;
  }
}

export const mediaPlayer = new MediaPlayerStore();
