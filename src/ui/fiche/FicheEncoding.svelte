<!-- FicheEncoding — onglet Encodage de la fiche détaillée : les paramètres à gauche ; à droite l'essai (fichier prêt), puis la commande FFmpeg, qui prend la hauteur restante. -->
<script lang="ts">
  import CommandeTab from "#components/inspector/CommandeTab.svelte";
  import ConfigurationTab from "#components/inspector/ConfigurationTab.svelte";
  import SampleTest from "#components/inspector/SampleTest.svelte";
  import type { AppFile } from "#lib/stores/types";
  import PagedBox from "./PagedBox.svelte";

  let { file }: { file: AppFile } = $props();
</script>

<div class="fe">
  <div class="fe-side"><PagedBox label="paramètres"><ConfigurationTab /></PagedBox></div>
  <div class="fe-side">
    {#if file.status === "ready"}
      <section class="fe-try"><header class="chead"><h3>Essai d'encodage</h3></header><SampleTest {file} /></section>
    {/if}
    <header class="chead"><h3>Commande FFmpeg</h3></header>
    <CommandeTab />
  </div>
</div>

<style>
  .fe { flex: 1 1 0; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
  .fe-side { min-width: 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; container: inspector / inline-size; }
  .fe-side + .fe-side { border-left: 1px solid var(--color-border); }
  .fe-side > * { flex-shrink: 0; }
  .fe-try { border-bottom: 1px solid var(--color-border); }
  .chead h3 { margin: 0; font: inherit; }
</style>
