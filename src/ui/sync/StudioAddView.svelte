<!--
  StudioAddView — Studio, onglet Ajouter : la vidéo du fichier à gauche, à droite les pistes audio externes
  (ExternalAudioPanel), puis la recherche OpenSubtitles et « Ajouter un sous-titre… » (fichier local). C'est le panneau de l'onglet Sous-titres de l'inspecteur (SubtitlesTab),
  fixé sur le fichier du Studio : mêmes filtres, même quota, mêmes résultats. « Prévisualiser / Caler » sur un résultat,
  ou un fichier local choisi, ouvre l'aperçu calé (`download`, SubtitleSyncView) dans le même onglet.
  Aucune logique nouvelle : recherche, téléchargement et ajout restent ceux de SubtitlesTab / SubtitleSyncView.
-->
<script lang="ts">
  import type { AppFile } from "#lib/stores/types";
  import SyncShell from "./SyncShell.svelte";
  import MediaPlayer from "#components/player/MediaPlayer.svelte";
  import SubtitlesTab from "#components/inspector/SubtitlesTab.svelte";
  import ExternalAudioPanel from "./ExternalAudioPanel.svelte";

  let { file, onclose }: { file: AppFile; onclose: () => void } = $props();
</script>

<SyncShell
  title="Ajouter"
  {file}
  class="studio-add-view"
  {onclose}
  help={["sub-play-pause", "sub-back-5s", "sub-forward-5s", "sub-volume-up", "sub-volume-down", "sub-mute"]}
>
  <MediaPlayer {file} variant="full" onreduce={onclose} />
  {#snippet side()}
    <div class="add-panel">
      <ExternalAudioPanel {file} editable={file.status === "ready"} />
      <SubtitlesTab {file} />
    </div>
  {/snippet}
</SyncShell>

<style>
  .add-panel { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
</style>
