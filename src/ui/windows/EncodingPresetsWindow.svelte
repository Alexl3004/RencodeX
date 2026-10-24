<!-- EncodingPresetsWindow.svelte — Encodage › Liste des presets : la liste (« Modifications ») et la « Comparaison », rien d'autre.
  « Créer » et « Modifier » ouvrent la fenêtre de l'éditeur (EncodingPresetEditorWindow) ; l'attribution automatique a la sienne. -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import { SettingPage } from "#components/base";
  import PresetsList from "#components/encoding/PresetsList.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { openPresetEditor } from "#lib/stores/app/presetsCreate";
  import { requestEditPreset, requestNewPreset } from "#lib/stores/app/presetsEditor.svelte";
  import type { EncodePreset } from "#lib/stores/types";

  const create = () => void openPresetEditor(windows, requestNewPreset);
  const edit = (p: EncodePreset) => void openPresetEditor(windows, () => requestEditPreset(p.id));
</script>

<WindowBody dense>
  <SettingPage title="Liste des presets" description="Vos réglages d'encodage prêts à l'emploi : choisissez-en un, ou comparez-en deux.">
    <PresetsList onedit={edit} oncreate={create} />
  </SettingPage>
</WindowBody>
