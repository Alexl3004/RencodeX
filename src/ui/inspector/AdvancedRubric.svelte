<!-- AdvancedRubric — contenu d'une rubrique d'« Avancé » (voir #lib/inspector/advancedRubrics), dans l'inspecteur comme dans la fiche détaillée. -->
<script lang="ts">
  import type { RubricId } from "#lib/inspector/advancedRubrics";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import ChapitreTab from "./ChapitreTab.svelte";
  import CommandeTab from "./CommandeTab.svelte";
  import ConfigurationTab from "./ConfigurationTab.svelte";
  import InfosTab from "./InfosTab.svelte";
  import SampleTest from "./SampleTest.svelte";

  let { id }: { id: RubricId } = $props();
  const file = $derived(inspector.targets.length === 1 ? (encoder.files.find((f) => f.path === inspector.targets[0]) ?? null) : null);
</script>

{#if id === "reglages"}<ConfigurationTab />
{:else if id === "essai"}{#if file}<SampleTest {file} />{/if}
{:else if id === "chapitres"}<ChapitreTab />
{:else if id === "source"}<InfosTab />
{:else}<CommandeTab />{/if}
