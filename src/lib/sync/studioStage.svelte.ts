// studioStage.svelte.ts — Studio en un seul écran : UN lecteur et UNE frise partagés par tous les outils
// (Audio, Sous-titres, Chapitres, Couper, Ajouter).
//
// Le cadre (StudioFrame) crée la scène : le store vidéo, la position de lecture, la boucle. L'outil affiché déclare ce
// qu'il montre (`use(() => ({ … }))`) : titre, actions, colonne, réglages du lecteur et des rangées de la frise, piste
// audio voulue. Changer d'outil ne recharge plus la vidéo : seule la déclaration change.
//
// Position : l'outil garde son propre hôte de lecture (`host`, ex. le store de calage des sous-titres) ; la scène lui
// transmet la position et la fonction de saut du lecteur, comme si le lecteur lui appartenait.

import { getContext, onDestroy, setContext, type ComponentProps, type Snippet } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import type StudioPlayer from "#components/sync/StudioPlayer.svelte";
import type { PlayerHost } from "#lib/subtitles/playbackModel";
import { createVideoStore } from "#lib/subtitles/videoStore.svelte";
import type { ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";

/** Réglages du lecteur et de la frise propres à l'outil (le cadre fournit lecteur, chemin, durée, boucle, onde). */
export type StagePlayer = Omit<ComponentProps<typeof StudioPlayer>, "host" | "video" | "path" | "durationMs" | "fps" | "loop" | "wave" | "lanes" | "onlane">;

export interface StageTool {
  /** Titre de la barre de tête hors Studio (aperçu, lecteur) ; dans le Studio, « Studio ». */
  title: string;
  /** Classe posée sur la racine du cadre : l'outil s'en sert pour limiter ses raccourcis et trouver la vidéo. */
  cls: string;
  trackKey?: string | null;
  trackLabel?: string;
  help?: ShortcutId[];
  actions?: Snippet;
  side?: Snippet;
  player?: StagePlayer;
  /** Hôte de lecture de l'outil (position, saut) ; absent = l'outil lit `stage.host`. */
  host?: PlayerHost;
  /** Piste audio à écouter (rang parmi les pistes audio) ; absent = celle en cours. */
  audioRank?: number | null;
  /** Décalage montré sur la forme d'onde (calage audio). */
  waveOffsetMs?: number;
  /** Message à la place de l'outil (piste disparue…) ; le lecteur reste en place. */
  note?: string | null;
}

export function createStage() {
  const video = createVideoStore();
  let current: (() => StageTool) | null = null;
  let version = $state(0);
  let loop = $state<{ startMs: number; endMs: number } | null>(null);
  let time = $state(0);
  let seekFn: ((ms: number) => void) | null = null;
  let toolHost: PlayerHost | null = null;

  const host: PlayerHost = {
    get currentTimeMs() { return time; },
    attachPlayback(onSeek) {
      seekFn = onSeek;
      toolHost?.attachPlayback(onSeek);
    },
    setPlaybackTime(ms) {
      time = ms;
      toolHost?.setPlaybackTime(ms);
    },
  };

  /** Branche l'hôte de l'outil affiché (ou aucun) : il reçoit la position actuelle et la fonction de saut. */
  function bindToolHost(h: PlayerHost | null) {
    if (h === toolHost) return;
    toolHost?.attachPlayback(null);
    toolHost = h;
    if (h) {
      h.attachPlayback(seekFn);
      h.setPlaybackTime(time);
    }
  }

  /**
   * Déclare l'outil affiché (à appeler à l'initialisation du composant outil). Retiré à son démontage.
   * Référence ordinaire + compteur réactif : au changement d'outil, le démontage de l'ancien (qui suit la création du
   * nouveau) doit comparer à la référence réelle, pas à une valeur d'état encore en cours de lot.
   */
  function use(fn: () => StageTool) {
    current = fn;
    version++;
    onDestroy(() => {
      if (current !== fn) return;
      current = null;
      version++;
    });
  }

  return {
    video,
    host,
    get tool() { void version; return current ? current() : null; },
    get loop() { return loop; },
    set loop(v) { loop = v; },
    seek(ms: number) { seekFn?.(ms); },
    use,
    bindToolHost,
  };
}

export type Stage = ReturnType<typeof createStage>;

const KEY = Symbol("studio-stage");
export const provideStage = (s: Stage) => setContext(KEY, s);
/** Scène du Studio (outils rendus dans StudioFrame). */
export function useStage(): Stage {
  const s = getContext<Stage | undefined>(KEY);
  if (!s) throw new Error("Outil du Studio hors de StudioFrame");
  return s;
}

// ── Rangées de la frise ─────────────────────────────────────────────────────────────────────────────────────────

export type LaneId = "audio" | "subtitle" | "chapters" | "cut";

export interface Lane {
  id: LaneId;
  label: string;
  /** Rangée de l'outil affiché (modifiable). */
  active: boolean;
  /** Aucune donnée : texte court à la place (« Aucune piste audio »). */
  empty?: string;
  /** Rangée sans outil possible (pas de piste) : libellé non cliquable. */
  disabled?: boolean;
}

/** Dernières répliques chargées par fichier (sous-titre calé) : la rangée Sous-titres les montre hors de l'outil. */
const lastCues = new SvelteMap<string, { label: string; cues: readonly { startMs: number; endMs: number }[] }>();
export function rememberCues(path: string, label: string, cues: readonly { startMs: number; endMs: number }[]) {
  lastCues.set(path, { label, cues });
}
export function cuesFor(path: string) {
  return lastCues.get(path) ?? null;
}
