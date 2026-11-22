<!--
  InspectorPlayer — place du lecteur dans la fiche de l'inspecteur (fichier unique analysé).
    · Lecteur mini (`MediaPlayer`), recréé à chaque fichier : changer de fichier arrête la lecture.
    · Lecteur agrandi ouvert sur ce fichier : un simple rappel « Lecture dans la vue agrandie » et Réduire (un seul
      moteur vidéo à la fois).
-->
<script lang="ts">
  import { Minimize2 } from "@lucide/svelte";
  import { Button } from "#components/base";
  import type { AppFile } from "#lib/stores/types";
  import { canPlay } from "#lib/inspector/playerTracks";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { mediaPlayer } from "#lib/stores/app/mediaPlayer.svelte";
  import MediaPlayer from "./MediaPlayer.svelte";

  let { file }: { file: AppFile } = $props();

  // Le lecteur de l'essai d'encodage (`sample`) est un lecteur à part : l'aperçu reste affiché.
  const expanded = $derived(syncView.current?.kind === "player" && !syncView.current.sample && syncView.current.path === file.path);

  const expand = () => syncView.open({ kind: "player", path: file.path });
  // Réduire depuis ici : la vue agrandie se ferme elle-même, après avoir rendu la position (`PlayerView`).
  const reduce = () => mediaPlayer.requestReduce();
</script>

{#if canPlay(file)}
  {#if expanded}
    <div class="ip-away">
      <span class="ip-away-text">Lecture dans la vue agrandie</span>
      <Button size="sm" variant="ghost" onclick={reduce}><Minimize2 class="ico" aria-hidden="true" /><span>Réduire</span></Button>
    </div>
  {:else}
    {#key file.path}<MediaPlayer {file} variant="mini" onexpand={expand} />{/key}
  {/if}
{/if}

<style>
  .ip-away {
    flex: none; display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4);
    padding: var(--sp-3) var(--sp-5); border-bottom: 1px solid var(--color-border);
  }
  .ip-away-text { font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
