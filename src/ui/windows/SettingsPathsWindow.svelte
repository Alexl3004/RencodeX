<!-- SettingsPathsWindow.svelte — Paramètres › Chemins : UNE section, sans coquille de navigation.
     Dossiers de sortie (PathsTab) puis « Si le fichier existe » (OutputExistsGroup), comme dans l'ancienne page. -->
<script lang="ts">
  import { onMount } from "svelte";
  import WindowBody from "./WindowBody.svelte";
  import WindowSearch from "./WindowSearch.svelte";
  import PathsTab from "$components/setting/PathsTab.svelte";
  import OutputExistsGroup from "$components/setting/OutputExistsGroup.svelte";
  import { settingsConfig as cfg } from "$lib/stores/app/settingsConfig.svelte";

  onMount(() => cfg.load());
</script>

<WindowBody>
  {#snippet header()}<WindowSearch windowId="settings-paths" />{/snippet}
  <PathsTab
    presets={cfg.form.output_dir_presets}
    defaultPath={cfg.form.default_output_dir}
    onAdd={cfg.addPreset}
    onRemove={cfg.removePreset}
    onSetDefault={cfg.setDefaultOutputPreset}
  />
  <div class="paths-extra"><OutputExistsGroup /></div>
</WindowBody>

<style>
  .paths-extra { padding: 0 32px 40px; }
</style>
