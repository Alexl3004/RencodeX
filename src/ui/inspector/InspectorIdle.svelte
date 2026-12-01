<!--
  InspectorIdle — inspecteur sans cible. Filet de sécurité seulement : file vide, l'inspecteur est masqué (réglages dans
  l'état vide de la liste) ; file pleine, FileTable focalise toujours un fichier. Un titre, une phrase, puis les réglages
  des prochains fichiers (NextFilesSettings). Lecture seule.
  Pas de `role="status"` : une région live relirait toutes les lignes à chaque mise à jour d'un réglage.
-->
<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import NextFilesSettings from "./NextFilesSettings.svelte";

  const hint = $derived(
    encoder.files.length === 0
      ? "Ces réglages s'appliqueront aux fichiers ajoutés."
      : "Sélectionnez un fichier pour voir ses pistes, son nom de sortie et ses réglages.",
  );
</script>

<div class="idle">
  <p class="idle-title">Aucun fichier sélectionné</p>
  <p class="idle-hint">{hint}</p>
  <div class="idle-rows"><NextFilesSettings /></div>
</div>

<style>
  .idle { display: flex; flex-direction: column; padding: var(--sp-5) var(--sp-5); }
  .idle-title { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .idle-hint { margin: 2px 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .idle-rows { margin-top: var(--sp-6); }
</style>
