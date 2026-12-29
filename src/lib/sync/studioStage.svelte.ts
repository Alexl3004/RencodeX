// studioStage.svelte.ts — Studio sur UN SEUL écran : un lecteur, une frise, une liste, et tous les outils actifs EN MÊME
// TEMPS (calage audio, calage du sous-titre, chapitres, coupes).
//
// Le cadre (StudioFrame) crée la scène : store vidéo, position de lecture, boucle, sélection, historique. Chaque outil
// monté se déclare (`register(() => ({ id, … }))`) : sa contribution à la frise et à la liste, le réglage de l'élément
// choisi (`edit`), ses outils plus rares (`tune` : « Caler », « Régler »), son décalage, ses touches, son état
// « modifié » et comment l'appliquer ou l'abandonner. Le cadre réunit le tout :
//  · rangées et liste : chaque élément modifiable directement (pas d'outil à choisir) ;
//  · une seule zone de réglage : l'élément choisi, ou l'outil ouvert depuis la frise (`panel`) ;
//  · un seul Annuler / Rétablir (`history`), un seul « Appliquer » pour toutes les modifications.
//
// Position : `host` est celle du lecteur. Un outil qui tient sa propre position (le store de calage des sous-titres)
// déclare son hôte : la scène lui transmet la position et la fonction de saut.

import { getContext, onDestroy, setContext, type ComponentProps, type Snippet } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import type StudioPlayer from "#components/sync/StudioPlayer.svelte";
import type { PlayerHost } from "#lib/subtitles/playbackModel";
import type { SubtitleCue } from "#lib/subtitles/subtitleModel";
import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
import { createVideoStore } from "#lib/subtitles/videoStore.svelte";
import { createHistory } from "./studioHistory.svelte";

/** Réglages du lecteur et de la frise apportés par un outil (le cadre fournit le reste). */
export type StagePlayer = Partial<Omit<ComponentProps<typeof StudioPlayer>,
  "host" | "video" | "path" | "durationMs" | "fps" | "loop" | "wave" | "lanes" | "heads" | "commands" | "side" | "addTrack">>;

export type ToolId = "audio" | "subtitle" | "chapters" | "cut";

/** Commande toujours visible sous la vidéo (« Réplique », « Chapitre », « Début coupe », « Fin coupe »). */
export interface QuickAction {
  label: string;
  title: string;
  /** Touche active quel que soit l'élément choisi. */
  key: string;
  /** `shift` : avec Maj (chapitre à nommer tout de suite). */
  run: (shift: boolean) => void;
  disabled?: boolean;
  /** En attente de sa suite (début de coupe posé). */
  active?: boolean;
}

export interface ToolDecl {
  id: ToolId;
  /** Nom dans les messages (« Sous-titres », « Chapitres »…). */
  label: string;
  /** Zone de réglage : l'élément choisi ; absent quand rien n'est choisi. */
  edit?: Snippet;
  /** Zone de réglage : outils de la piste entière. */
  tune?: Snippet;
  /** Rangée de la frise, à gauche : nombre d'éléments, option (Chapitres, Coupes). */
  head?: Snippet;
  /** Décalage de la piste, réglé à gauche de la frise. */
  delay?: { ms: number; set: (ms: number) => void; disabled?: boolean };
  /** Sous-titre texte prêt : ses répliques dans la liste, ses outils au-dessus. */
  sync?: SyncStore | null;
  /** Répliques en cours de lecture (les dernières connues restent affichées). */
  loading?: boolean;
  /** Rang de l'élément choisi (réplique, chapitre, passage). */
  selected?: number | null;
  /** Choisir un élément ; `go` : y aller aussi. */
  pick?: (index: number, go: boolean) => void;
  /** Abandonne un geste commencé (début de coupe posé) ; `true` s'il y en avait un. */
  escape?: () => boolean;
  player?: StagePlayer;
  host?: PlayerHost;
  /** Message affiché au-dessus de la liste (piste disparue, sous-titre image…) ; le reste du Studio marche. */
  note?: string | null;
  waveOffsetMs?: number;
  quick?: QuickAction[];
  /** Touches de l'outil, toujours actives ; `itemKeys` : seulement quand un de ses éléments est choisi. */
  keys?: Record<string, () => void>;
  itemKeys?: Record<string, () => void>;
  /** Coupes : retire un passage de la vidéo (« Retirer » un chapitre). */
  removeRange?: (startMs: number, endMs: number) => void;
  /** Modifications en attente : « Appliquer » les écrit (`apply`, `false` = refusé), « Annuler » les abandonne. */
  dirty?: boolean;
  apply?: () => boolean | Promise<boolean>;
  discard?: () => void;
  /** « Appliquer » demande d'abord ces précisions (nouveau fichier de sous-titre à enregistrer). */
  form?: { title: string; action: string; blocked?: string | null; body: Snippet };
  /** Enregistrer sans ajouter au fichier (Ctrl+S). */
  save?: () => void;
}

/** Zone de réglage : élément choisi d'un outil, ou outils de sa piste (`tune`). */
export interface StagePanel { tool: ToolId; tune: boolean }

export function createStage() {
  const video = createVideoStore();
  const history = createHistory();
  // Références ordinaires + compteur réactif : au démontage d'un outil, comparer à la référence réelle (une valeur
  // d'état peut être encore en cours de lot quand le nouvel outil est déjà créé).
  const decls = new Map<ToolId, () => ToolDecl>();
  let version = $state(0);
  let panel = $state.raw<StagePanel | null>(null);
  let loop = $state<{ startMs: number; endMs: number } | null>(null);
  /** Piste audio écoutée (rang parmi les pistes audio) : celle que le calage audio règle, celle du sous-titre. */
  let listenRank = $state(0);
  let time = $state(0);
  let seekFn: ((ms: number) => void) | null = null;
  const hosts = new Set<PlayerHost>();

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

  /**
   * Un élément de `id` vient d'être choisi : la zone de réglage passe à lui. Une réplique choisie pendant un calage le
   * laisse ouvert (elle sert à caler), sauf `force` (réplique créée, donc à écrire).
   */
  function select(id: ToolId, force = false) {
    if (!force && id === "subtitle" && panel?.tune && (panel.tool === "subtitle" || panel.tool === "audio")) return;
    if (panel?.tool !== id || panel.tune) panel = { tool: id, tune: false };
  }
  /** « Caler » / « Régler » : ouvre les outils de la piste, ou les referme. */
  function tune(id: ToolId, open = !(panel?.tool === id && panel.tune)) {
    panel = open ? { tool: id, tune: true } : null;
  }

  return {
    video,
    host,
    history,
    tool,
    select,
    tune,
    register,
    syncHosts,
    get tools(): ToolDecl[] { void version; return [...decls.values()].map((fn) => fn()); },
    get panel() { return panel; },
    close() { panel = null; },
    get listenRank() { return listenRank; },
    set listenRank(v: number) { listenRank = v; },
    get loop() { return loop; },
    set loop(v) { loop = v; },
    seek(ms: number) { seekFn?.(ms); },
    /** Élément vidéo du Studio (lecture d'un passage). */
    get el() { return document.querySelector<HTMLVideoElement>(".studio-frame video"); },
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
  /** Rangée dont les outils sont ouverts (repère visuel). */
  active: boolean;
  /** Aucune donnée : texte court à la place (« Aucune piste audio »). */
  empty?: string;
}

/** Dernières répliques chargées par fichier : la liste et la frise les montrent pendant que la piste se relit. */
const lastCues = new SvelteMap<string, readonly SubtitleCue[]>();
export const rememberCues = (path: string, cues: readonly SubtitleCue[]) => void lastCues.set(path, cues);
export const cuesFor = (path: string) => lastCues.get(path) ?? null;
