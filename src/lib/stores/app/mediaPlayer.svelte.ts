// mediaPlayer.svelte.ts — état partagé du lecteur de l'inspecteur entre sa version mini et sa version agrandie.
//
// Chaque version a son propre moteur (`createVideoStore`) ; ce store ne garde que ce qui doit survivre au passage de
// l'une à l'autre : pistes choisies (par fichier, pour la session), fichier lu (source, sortie ou extrait), et le relais
// (position, lecture en cours) au moment d'agrandir ou de réduire. Aucune règle métier ici.

import type { SubChoice } from "#lib/inspector/playerTracks";

/** Fichier lu : la source, la sortie (fichier terminé) ou l'extrait de l'essai d'encodage. */
export type PlayerSource = "source" | "output" | "sample";

export interface PlayerChoice {
  audio: number;
  sub: SubChoice;
  /** Absent = pas choisi : la sortie dès qu'elle existe, sinon la source. */
  source?: PlayerSource;
}

export interface PlayerHandoff {
  path: string;
  ms: number;
  playing: boolean;
}

/** Clé des choix et du relais du lecteur de l'essai d'encodage : séparée de celle de l'aperçu (chemin source). */
export const essaiPlayerKey = (path: string) => `${path}#essai`;

const DEFAULT_CHOICE: PlayerChoice = { audio: 0, sub: "none" };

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

  /** Dernière position connue de l'aperçu, par fichier (ms) — non réactif : lue à la demande (essai d'encodage,
   *  « Position de l'aperçu »). */
  readonly positions = new Map<string, number>();

  /** Lecteur de l'inspecteur affiché : l'agrandir par lui transmet sa position (raccourci « Agrandir le lecteur »). */
  mini: { path: string; expand: () => void } | null = null;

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
