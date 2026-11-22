<!--
  PlayerView — lecteur de l'inspecteur agrandi, à la place du calage dans la colonne centrale (même cadre : `SyncShell`,
  sans colonne de travail). Réduire (bouton, Échap ou « ← File d'attente ») rend la position et la lecture à la mini.
  `sample` : lecteur de l'essai d'encodage (extrait, choix « Source | Extrait »), ouvert directement depuis l'inspecteur ;
  l'aperçu de l'inspecteur reste en place et garde ses propres choix.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { Film } from "@lucide/svelte";
  import { mediaPlayer } from "#lib/stores/app/mediaPlayer.svelte";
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
  help={["sub-play-pause", "sub-back-5s", "sub-forward-5s", "sub-volume-up", "sub-volume-down", "sub-mute", "sub-seek-start", "sub-seek-end"]}
>
  <MediaPlayer bind:this={player} {file} variant="full" essai={sample} onreduce={onclose} />
</SyncShell>
