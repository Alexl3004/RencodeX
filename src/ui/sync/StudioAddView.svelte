<!--
  StudioAddView — Studio, outil Ajouter (bouton « Ajouter » de la colonne) : le lecteur du Studio à gauche, à droite les pistes audio externes
  (ExternalAudioPanel), puis la recherche OpenSubtitles et « Ajouter un sous-titre… » (fichier local). C'est le panneau de l'onglet Sous-titres de l'inspecteur (SubtitlesTab),
  fixé sur le fichier du Studio : mêmes filtres, même quota, mêmes résultats. « Prévisualiser / Caler » sur un résultat,
  ou un fichier local choisi, ouvre l'aperçu calé (`download`, SubtitleSyncView) dans le même onglet.
  Aucune logique nouvelle : recherche, téléchargement et ajout restent ceux de SubtitleFinderModal / SubtitleSyncView.
-->
<script lang="ts">
  import type { AppFile } from "#lib/stores/types";
  import SubtitlesTab from "#components/inspector/SubtitlesTab.svelte";
  import ExternalAudioPanel from "./ExternalAudioPanel.svelte";
  import { useStage } from "#lib/sync/studioStage.svelte";

  let { file }: { file: AppFile; onclose: () => void } = $props();

  // Lecteur et frise : ceux du Studio (StudioFrame), rangées enregistrées en lecture.
  const stage = useStage();
  stage.register(() => ({ id: "add", label: "Ajouter des pistes", side }));
</script>

{#snippet side()}
  <div class="add-panel">
    <ExternalAudioPanel {file} editable={file.status === "ready"} />
    <SubtitlesTab {file} />
  </div>
{/snippet}
<style>
  .add-panel { flex: 1 1 auto; min-height: 0; overflow-y: auto; }
</style>
