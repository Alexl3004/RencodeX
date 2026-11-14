<!-- SettingsPathsWindow.svelte — Fichier › Dossiers et chemins : UNE section, sans coquille de navigation.
     Deux colonnes : dossiers de sortie (PathsTab) et « Si le fichier existe » (OutputExistsGroup). -->
<script lang="ts">
  import { onMount } from "svelte";
  import WindowBody from "./WindowBody.svelte";
  import { SettingColumn, SettingPage } from "#components/base";
  import PathsTab from "#components/setting/PathsTab.svelte";
  import OutputExistsGroup from "#components/setting/OutputExistsGroup.svelte";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";

  onMount(() => cfg.load());
</script>

<!-- Page en colonnes : dossiers de sortie à gauche, « Si la sortie existe déjà » à droite. -->
<WindowBody fit>
  <SettingPage title="Dossiers et chemins" fit cols={2}>
    <SettingColumn>
      <PathsTab
        presets={cfg.form.output_dir_presets}
        defaultPath={cfg.form.default_output_dir}
        onAdd={cfg.addPreset}
        onRemove={cfg.removePreset}
        onSetDefault={cfg.setDefaultOutputPreset}
      />
    </SettingColumn>
    <SettingColumn><OutputExistsGroup /></SettingColumn>
  </SettingPage>
</WindowBody>
