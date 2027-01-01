<!-- ExampleFilePicker.svelte — fichier de la file pris en exemple (ALE-172), identique dans toutes les pages qui en montrent un :
     précédent, liste, suivant. Le choix est commun à ces pages ; il ne change ni les réglages ni la file. -->
<script lang="ts">
  import { ChevronLeft, ChevronRight } from "@lucide/svelte";
  import { Button, Select } from "#components/base";
  import { exampleFile } from "#lib/exampleFile.svelte";

  const files = $derived(exampleFile.files);
</script>

{#if exampleFile.file}
  <div class="exf" role="group" aria-label="Fichier pris en exemple">
    <span class="exf-label">Exemple{files.length > 1 ? ` ${exampleFile.index + 1} sur ${files.length}` : ""}</span>
    <Button variant="ghost" size="sm" aria-label="Fichier précédent" title="Fichier précédent" disabled={exampleFile.index <= 0} onclick={() => exampleFile.step(-1)}><ChevronLeft class="ico" /></Button>
    <Select size="sm" class="exf-select" aria-label="Fichier pris en exemple" value={exampleFile.file.path} onchange={(p) => exampleFile.choose(p)}
      options={files.map((f) => ({ value: f.path, label: f.filename }))} />
    <Button variant="ghost" size="sm" aria-label="Fichier suivant" title="Fichier suivant" disabled={exampleFile.index >= files.length - 1} onclick={() => exampleFile.step(1)}><ChevronRight class="ico" /></Button>
  </div>
{/if}

<style>
  .exf { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .exf-label { flex: none; margin-right: var(--sp-2); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .exf :global(.exf-select) { width: calc(var(--ctl-h-lg) * 8); min-width: 0; }
</style>
