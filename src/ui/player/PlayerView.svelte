<!--
  PlayerView — lecteur de l'inspecteur agrandi, sur toute la zone centrale (cadre : `SyncShell`, barre posée sur l'image).
  Fichier précédent / suivant de la file ; bouton ou raccourci (F) : plein écran, dont Échap sort d'abord. Réduire (bouton, Échap ou « ← File d'attente ») rend la position et la lecture à la mini.
  `sample` : lecteur de l'essai d'encodage (extrait, choix « Source | Extrait »), ouvert directement depuis l'inspecteur ;
  l'aperçu de l'inspecteur reste en place et garde ses propres choix.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { Film, Maximize, Minimize } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { fullscreen } from "#lib/stores/app/fullscreen.svelte";
  import { mediaPlayer } from "#lib/stores/app/mediaPlayer.svelte";
  import { shortcutLabel } from "#lib/stores/prefs/shortcuts.store.svelte";
  import type { AppFile } from "#lib/stores/types";
  import SyncShell from "#components/sync/SyncShell.svelte";
  import MediaPlayer from "./MediaPlayer.svelte";

  let { file, sample = false, onclose }: {
    file: AppFile;
    /** Lecteur de l'essai d'encodage : ouvert sur l'extrait, sans toucher à l'aperçu de l'inspecteur. */
    sample?: boolean;
    onclose: () => void;
  } = $props();

  let player = $state<ReturnType<typeof MediaPlayer> | null>(null);

  function close() {
    player?.handOff();
    onclose();
  }

  /** Autre fichier : il reprend où il en était, en lecture si celle-ci tournait. */
  function onGoto(path: string) {
    const playing = player?.isPlaying() ?? false;
    player?.handOff();
    mediaPlayer.hand({ path, ms: mediaPlayer.positions.get(path) ?? 0, playing });
  }
  /** Échap : sort d'abord du plein écran. */
  function onBack(): boolean {
    if (!fullscreen.on) return false;
    void fullscreen.set(false);
    return true;
  }

  const expandKey = $derived(shortcutLabel("player-expand"));
  const KEYS = [
    ["Image précédente / suivante", "Maj + ← →"],
    ["Comparer source et sortie", "C"],
    ["Voir l'autre version", "C maintenu"],
  ];

  // « Réduire » depuis le rappel de l'inspecteur.
  const seen = mediaPlayer.reduceRequests;
  $effect(() => { if (mediaPlayer.reduceRequests !== seen) untrack(close); });
</script>

<SyncShell
  title={sample ? "Essai d'encodage" : "Lecteur"}
  {file}
  icon={Film}
  class="player-view"
  onclose={close}
  onback={onBack}
  ongoto={onGoto}
  overlay
  fill={fullscreen.on}
  help={["player-expand", "sub-play-pause", "sub-back-5s", "sub-forward-5s", "sub-volume-up", "sub-volume-down", "sub-mute", "sub-seek-start", "sub-seek-end"]}
>
  {#snippet extraHelp()}
    <ul class="pv-keys">
      {#each KEYS as [label, key] (label)}<li><span>{label}</span><kbd class="kbd">{key}</kbd></li>{/each}
    </ul>
  {/snippet}
  {#snippet actions()}
    <Button variant="ghost" size="sm" class="pv-fs" aria-pressed={fullscreen.on} aria-label={fullscreen.on ? "Quitter le plein écran" : "Plein écran"} title="{fullscreen.on ? 'Quitter le plein écran' : 'Plein écran'}{expandKey ? ` (${expandKey})` : ''}" onclick={() => fullscreen.toggle()}>
      {#if fullscreen.on}<Minimize class="ico" aria-hidden="true" />{:else}<Maximize class="ico" aria-hidden="true" />{/if}
    </Button>
  {/snippet}
  <MediaPlayer bind:this={player} {file} variant="full" essai={sample} onreduce={onclose} onfullscreen={() => fullscreen.toggle()} isFullscreen={fullscreen.on} />
</SyncShell>

<style>
  .pv-keys { list-style: none; margin: 0; padding: 0; }
  .pv-keys li { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); min-height: 26px; border-bottom: 1px solid var(--row-line); font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
