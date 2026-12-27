<!--
  InspectorPlayer — place du lecteur dans la fiche de l'inspecteur (fichier unique analysé).
    · `caption` (tête de l'inspecteur) : titre posé sur l'image, bord à bord ; voir MediaPlayer.
    · Lecteur mini (`MediaPlayer`), recréé à chaque fichier : changer de fichier arrête la lecture.
    · Lecteur agrandi ouvert sur ce fichier : un simple rappel « Lecture dans la vue agrandie » et Réduire (un seul
      moteur vidéo à la fois).
-->
<script lang="ts" module>
  import { syncView } from "#lib/stores/app/syncView.svelte";
  /** Lecteur agrandi ouvert sur ce fichier. Le lecteur de l'essai d'encodage (`sample`) est à part : l'aperçu reste affiché. */
  export const playsElsewhere = (path: string): boolean =>
    syncView.current?.kind === "player" && !syncView.current.sample && syncView.current.path === path;
</script>

<script lang="ts">
  import type { Snippet } from "svelte";
  import { Minimize2 } from "@lucide/svelte";
  import { Button } from "#components/base";
  import type { AppFile } from "#lib/stores/types";
  import { canPlay } from "#lib/inspector/playerTracks";
  import { mediaPlayer } from "#lib/stores/app/mediaPlayer.svelte";
  import MediaPlayer from "./MediaPlayer.svelte";

  let { file, caption }: { file: AppFile; caption?: Snippet } = $props();

  const expanded = $derived(playsElsewhere(file.path));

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
    {#key file.path}<MediaPlayer {file} variant="mini" onexpand={expand} {caption} />{/key}
  {/if}
{/if}

<style>
  .ip-away {
    flex: none; display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4);
    padding: var(--sp-3) var(--sp-5); border-bottom: 1px solid var(--color-border);
  }
  .ip-away-text { font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
