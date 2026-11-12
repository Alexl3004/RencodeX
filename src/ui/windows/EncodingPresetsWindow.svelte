<!-- EncodingPresetsWindow.svelte — Préréglages › Liste des presets (direction Studio) : bibliothèque à gauche, fiche du
  preset à droite, comparaison intégrée (PresetsLibrary). Pleine hauteur : chaque volet défile seul.
  « Créer » et « Modifier » ouvrent la section de l'éditeur (EncodingPresetEditorWindow). -->
<script lang="ts">
  import PresetsLibrary from "#components/encoding/PresetsLibrary.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { openPresetEditor } from "#lib/stores/app/presetsCreate";
  import { requestEditPreset, requestNewPreset } from "#lib/stores/app/presetsEditor.svelte";
  import type { EncodePreset } from "#lib/stores/types";

  const create = () => void openPresetEditor(windows, requestNewPreset);
  const edit = (p: EncodePreset) => void openPresetEditor(windows, () => requestEditPreset(p.id));
</script>

<div class="presets-window">
  <PresetsLibrary onedit={edit} oncreate={create} />
</div>

<style>
  .presets-window { flex: 1 1 0; min-height: 0; display: flex; }
</style>
