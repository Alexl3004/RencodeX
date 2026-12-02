// studioStage.svelte.ts — Studio sans onglets : UN lecteur, UNE frise, et tous les outils actifs EN MÊME TEMPS
// (calage audio, calage du sous-titre, chapitres, coupes, ajout).
//
// Le cadre (StudioFrame) crée la scène : store vidéo, position de lecture, boucle, sélection. Chaque outil monté se
// déclare (`register(() => ({ id, … }))`) : sa contribution aux rangées de la frise, sa colonne, sa barre de commandes,
// son état « modifié » et comment l'appliquer ou l'abandonner. Le cadre réunit le tout :
//  · rangées : chacune modifiable directement (pas d'outil à choisir) ;
//  · colonne de droite : celle de l'élément sélectionné (`focus`), sinon le résumé du fichier ;
//  · un seul « Annuler » et un seul « Appliquer » pour toutes les modifications.
//
// Position : chaque outil garde son hôte de lecture (`host`, ex. le store de calage des sous-titres) ; la scène leur
// transmet à tous la position et la fonction de saut du lecteur.

import { getContext, onDestroy, setContext, type ComponentProps, type Snippet } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import type StudioPlayer from "#components/sync/StudioPlayer.svelte";
import type { PlayerHost } from "#lib/subtitles/playbackModel";
import { createVideoStore } from "#lib/subtitles/videoStore.svelte";
import type { ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";

/** Réglages du lecteur et de la frise apportés par un outil (le cadre fournit lecteur, chemin, durée, boucle, onde). */
export type StagePlayer = Omit<ComponentProps<typeof StudioPlayer>, "host" | "video" | "path" | "durationMs" | "fps" | "loop" | "wave" | "lanes" | "onlane">;

export type ToolId = "audio" | "subtitle" | "chapters" | "cut" | "add";

/** Commande rapide toujours visible sous la vidéo (« Nouveau chapitre », « Début de coupe »…). */
export interface QuickAction {
  label: string;
  title?: string;
  /** Touche active quel que soit l'élément sélectionné (« i », « o »), si l'outil qui a la main ne s'en sert pas. */
  key?: string;
  run: () => void;
  disabled?: boolean;
}

export interface ToolDecl {
  id: ToolId;
  /** Nom du panneau (« Sous-titres », « Chapitres »…). */
  label: string;
  /** Colonne de droite quand cet outil a la main. */
  side?: Snippet;
  /** Barre sous la vidéo quand cet outil a la main. */
  controls?: Snippet;
  /** Actions propres à l'outil, dans la barre de tête (ex. « À la série… », « Créer un sous-titre externe »). */
  extra?: Snippet;
  player?: StagePlayer;
  host?: PlayerHost;
  help?: ShortcutId[];
  /** Message (piste disparue…) ; le reste du Studio continue de marcher. */
  note?: string | null;
  waveOffsetMs?: number;
  quick?: QuickAction[];
  /** Modifications en attente que « Appliquer » écrit (`apply`) ou qu'« Annuler » abandonne (`discard`). */
  dirty?: boolean;
  apply?: () => void;
  discard?: () => void;
}

/** Ordre de priorité : qui a la main (clavier, barre) quand rien n'est sélectionné. */
const PRIMARY: readonly ToolId[] = ["subtitle", "audio", "cut", "chapters"];

export function createStage() {
  const video = createVideoStore();
  // Références ordinaires + compteur réactif : au démontage d'un outil, comparer à la référence réelle (une valeur
  // d'état peut être encore en cours de lot quand le nouvel outil est déjà créé).
  const decls = new Map<ToolId, () => ToolDecl>();
  let version = $state(0);
  let focus = $state<ToolId | null>(null);
  let loop = $state<{ startMs: number; endMs: number } | null>(null);
  /** Piste audio écoutée (rang parmi les pistes audio) : celle que le calage audio règle, celle du sous-titre. */
  let listenRank = $state(0);
  let time = $state(0);
  let seekFn: ((ms: number) => void) | null = null;
  const hosts = new Set<PlayerHost>();
  /** « Appliquer » du cadre (toutes les modifications) : Ctrl+Entrée dans un outil l'appelle. */
  let applyAllFn: () => void = () => {};

  const host: PlayerHost = {
    get currentTimeMs() { return time; },
    attachPlayback(onSeek) {
      seekFn = onSeek;
      for (const h of hosts) h.attachPlayback(onSeek);
    },
    setPlaybackTime(ms) {
      time = ms;
      for (const h of hosts) h.setPlaybackTime(ms);
    },
  };

  /** Branche les hôtes des outils montés : chacun reçoit la position et la fonction de saut. */
  function syncHosts(list: readonly PlayerHost[]) {
    for (const h of [...hosts]) {
      if (list.includes(h)) continue;
      h.attachPlayback(null);
      hosts.delete(h);
    }
    for (const h of list) {
      if (hosts.has(h)) continue;
      hosts.add(h);
      h.attachPlayback(seekFn);
      h.setPlaybackTime(time);
    }
  }

  /** Déclare un outil (à appeler à l'initialisation de son composant). Retiré à son démontage. */
  function register(fn: () => ToolDecl) {
    const id = fn().id;
    decls.set(id, fn);
    version++;
    onDestroy(() => {
      if (decls.get(id) !== fn) return;
      decls.delete(id);
      version++;
    });
  }

  function tool(id: ToolId): ToolDecl | null {
    void version;
    const fn = decls.get(id);
    return fn ? fn() : null;
  }

  /** Outil qui a la main : celui de la sélection, sinon le premier présent par priorité. */
  function lead(): ToolId | null {
    void version;
    if (focus && decls.has(focus)) return focus;
    return PRIMARY.find((id) => decls.has(id)) ?? null;
  }

  /** Un outil peut-il traiter cette touche ? Celui qui a la main : toutes ; les autres : leurs touches rapides. */
  function ownsKey(id: ToolId, key: string): boolean {
    const l = lead();
    if (l === id) return true;
    const k = key.toLowerCase();
    if (l && tool(l)?.quick?.some((q) => q.key === k)) return false;
    return !!tool(id)?.quick?.some((q) => q.key === k);
  }

  return {
    video,
    host,
    tool,
    lead,
    ownsKey,
    register,
    syncHosts,
    get tools(): ToolDecl[] { void version; return [...decls.values()].map((fn) => fn()); },
    get focus() { return focus; },
    set focus(v: ToolId | null) { focus = v; },
    get listenRank() { return listenRank; },
    set listenRank(v: number) { listenRank = v; },
    get loop() { return loop; },
    set loop(v) { loop = v; },
    seek(ms: number) { seekFn?.(ms); },
    applyAll() { applyAllFn(); },
    setApplyAll(fn: () => void) { applyAllFn = fn; },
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
  /** Rangée de l'élément sélectionné (repère visuel). */
  active: boolean;
  /** Aucune donnée : texte court à la place (« Aucune piste audio »). */
  empty?: string;
  disabled?: boolean;
}

/** Dernières répliques chargées par fichier (sous-titre calé) : la rangée Sous-titres les montre sans attendre. */
const lastCues = new SvelteMap<string, { label: string; cues: readonly { startMs: number; endMs: number }[] }>();
export function rememberCues(path: string, label: string, cues: readonly { startMs: number; endMs: number }[]) {
  lastCues.set(path, { label, cues });
}
export function cuesFor(path: string) {
  return lastCues.get(path) ?? null;
}
