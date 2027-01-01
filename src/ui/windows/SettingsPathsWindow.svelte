<!-- SettingsPathsWindow.svelte — Encodage › Sortie : où iront les prochaines vidéos (PathsTab) et que faire si le fichier
     existe déjà (OutputExistsGroup). -->
<script lang="ts">
  import { onMount } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { Folder } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import PathsTab from "#components/setting/PathsTab.svelte";
  import OutputExistsGroup from "#components/setting/OutputExistsGroup.svelte";

  onMount(() => cfg.load());

  const EXISTS: Record<string, string> = { skip: "le fichier est ignoré", number: "la sortie est numérotée", overwrite: "il part à la Corbeille" };

  async function openFolder() {
    try {
      await invoke("reveal_in_explorer", { path: encoder.outputDir });
    } catch (e) {
      encoder.log(`Ouverture du dossier impossible : ${e}`, "error");
    }
  }
</script>

<ServicePage label="Sortie">
  {#snippet header()}
    <ServiceHeader title={encoder.outputDir ? `Vos vidéos iront dans ${encoder.outputDir}` : "Vos vidéos iront dans Téléchargements"}
      detail="Si le fichier existe déjà, {EXISTS[encoder.onOutputExists] ?? encoder.onOutputExists}" color="var(--color-success)">
      {#snippet mark()}<Folder class="ico" />{/snippet}
      {#snippet actions()}<Button variant="secondary" disabled={!encoder.outputDir} onclick={openFolder}>Ouvrir le dossier</Button>{/snippet}
    </ServiceHeader>
  {/snippet}
  <ServiceGrid>
    <PathsTab presets={cfg.form.output_dir_presets} defaultPath={cfg.form.default_output_dir} onRemove={cfg.removePreset} onUse={cfg.useOutputDir} />
    <OutputExistsGroup />
  </ServiceGrid>
</ServicePage>
