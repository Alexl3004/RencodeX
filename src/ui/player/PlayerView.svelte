<!--
  PlayerView — lecteur de l'inspecteur agrandi, à la place du calage dans la colonne centrale (même cadre : `SyncShell`,
  sans colonne de travail). Réduire (bouton, Échap ou « ← File d'attente ») rend la position et la lecture à la mini.
-->
<script lang="ts">
  import { untrack } from "svelte";
  import { Film } from "@lucide/svelte";
  import { mediaPlayer } from "#lib/stores/app/mediaPlayer.svelte";
  import type { AppFile } from "#lib/stores/types";
  import SyncShell from "#components/sync/SyncShell.svelte";
  import MediaPlayer from "./MediaPlayer.svelte";

  let { file, onclose }: { file: AppFile; onclose: () => void } = $props();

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
  title="Lecteur"
  {file}
  icon={Film}
  class="player-view"
  onclose={close}
  help={["sub-play-pause", "sub-back-5s", "sub-forward-5s", "sub-volume-up", "sub-volume-down", "sub-mute", "sub-seek-start", "sub-seek-end"]}
>
  <MediaPlayer bind:this={player} {file} variant="full" onreduce={onclose} />
</SyncShell>
