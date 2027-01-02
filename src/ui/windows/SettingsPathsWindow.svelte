<!-- SettingsPathsWindow.svelte — Encodage › Sortie : le trajet du fichier pris en exemple (dossier d'encodage, rangement, original),
     le dossier des prochaines vidéos (PathsTab) et que faire si le fichier existe déjà (OutputExistsGroup). -->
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
  import ServicePanel from "#components/setting/service/ServicePanel.svelte";
  import ServiceSteps from "#components/setting/service/ServiceSteps.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { exampleFile } from "#lib/exampleFile.svelte";
  import { useExampleDestination } from "#lib/encoding/encodingExample.svelte";
  import { effectiveOutputDir } from "#lib/stores/files/outputDir";
  import { isSourceActionEffective, moveDirLabel } from "#lib/stores/encoding/sourceAction";
  import PathsTab from "#components/setting/PathsTab.svelte";
  import OutputExistsGroup from "#components/setting/OutputExistsGroup.svelte";

  onMount(() => cfg.load());

  const dest = useExampleDestination();
  const sorts = $derived(encoder.librarySort.enabled);
  const dir = $derived(encoder.outputDir || "Téléchargements");
  const sorted = $derived.by(() => {
    if (!exampleFile.file) return sorts ? "Le dossier de son type" : "Reste à sa place";
    const p = dest.current;
    if (!p) return "…";
    return p.status === "ok" ? (p.dir ?? p.path ?? "") : p.status === "kept" ? `Reste à sa place : ${p.reason ?? "réglage incomplet"}` : "Reste à sa place";
  });
  const original = $derived(
    !isSourceActionEffective(encoder.verifyEnabled, encoder.sourceAction) ? "Conservé à sa place"
    : encoder.sourceAction === "trash" ? "Mis à la Corbeille si la vérification réussit" : `Déplacé dans « ${moveDirLabel(encoder.sourceMoveDir)} » si la vérification réussit`,
  );

  async function openFolder() {
    try {
      await invoke("reveal_in_explorer", { path: encoder.outputDir });
    } catch (e) {
      encoder.log(`Ouverture du dossier impossible : ${e}`, "error");
    }
  }
</script>

<ServicePage label="Sortie" example>
  {#snippet header()}
    <ServiceHeader title={sorts ? "Encodées, puis rangées dans votre bibliothèque" : `Vos vidéos iront dans ${dir}`}
      detail={sorts ? `D'abord dans ${dir}, puis déplacées par le Rangement` : "Le Rangement est coupé : elles y restent"} color="var(--color-success)">
      {#snippet mark()}<Folder class="ico" />{/snippet}
      {#snippet actions()}<Button variant="secondary" disabled={!encoder.outputDir} onclick={openFolder}>Ouvrir le dossier</Button>{/snippet}
    </ServiceHeader>
  {/snippet}
  <ServiceGrid cols="stack">
    <ServicePanel title={exampleFile.file ? "Le trajet du fichier choisi" : "Le trajet d'un fichier"}>
      <ServiceSteps label="Le trajet du fichier" steps={[
        { label: "1. Encodé dans", value: exampleFile.file ? effectiveOutputDir(exampleFile.file, dir) : dir, note: exampleFile.file?.output_dir ? "Choisi pour ce fichier" : "Choisi ci-dessous" },
        { label: "2. Rangé dans", value: sorted, action: { label: "Ouvrir Rangement", run: () => void windows.open({ id: "settings-library" }) } },
        { label: "3. Fichier d'origine", value: original, action: { label: "Ouvrir Vérification", run: () => void windows.open({ id: "encoding-verify" }) } },
      ]} />
    </ServicePanel>
    <ServiceGrid>
      <PathsTab presets={cfg.form.output_dir_presets} defaultPath={cfg.form.default_output_dir} onRemove={cfg.removePreset} onUse={cfg.useOutputDir} />
      <OutputExistsGroup />
    </ServiceGrid>
  </ServiceGrid>
</ServicePage>
