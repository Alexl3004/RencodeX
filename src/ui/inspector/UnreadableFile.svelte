<!--
  UnreadableFile — fichier que l'app n'a pas pu lire à l'ajout : la cause en clair, quoi faire, et les deux seules
  actions utiles (relire, retirer de la file). Le message brut de ffprobe reste accessible, replié.
  `pane` (inspecteur) : aligné à gauche sous la tête, qui porte déjà le nom et « Fichier illisible » ; sinon centré
  (fiche détaillée). Même texte partout.
-->
<script lang="ts">
  import { CircleX, RotateCcw } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import DetailsFold from "./DetailsFold.svelte";
  import { explainAnalysisError } from "#lib/stores/encoding/analysisError";
  import type { AppFile } from "#lib/stores/types";

  let { file, pane = false }: { file: AppFile; pane?: boolean } = $props();

  const problem = $derived(explainAnalysisError(file.analysis_error, file.path));
</script>

{#if pane}
<div class="ufp">
  <div class="ufp-b" role="status">
    <p class="ufp-t">{problem.message}</p>
    <p class="ufp-d">{problem.hint}</p>
    <div class="ufp-a">
      <Button variant="primary" onclick={() => void encoder.retryAnalysis([file.path])}>Réessayer l'analyse</Button>
      <Button variant="ghost" title="Le fichier reste sur votre disque" onclick={() => encoder.removeFile(file.path)}>Retirer de la file</Button>
    </div>
  </div>
  {#if problem.raw}
    <DetailsFold title="Détail" aside="Message technique"><pre class="mono-block ufp-raw">{problem.raw}</pre></DetailsFold>
  {/if}
</div>
{:else}
<div class="uf" role="status">
  <CircleX class="uf-i" aria-hidden="true" />
  <p class="uf-t">Fichier illisible</p>
  <p class="uf-d">{problem.message} {problem.hint}</p>
  <div class="uf-a">
    <Button size="md" onclick={() => void encoder.retryAnalysis([file.path])}><RotateCcw class="ico" aria-hidden="true" /> Réessayer l'analyse</Button>
    <Button size="md" variant="ghost" title="Le fichier reste sur votre disque" onclick={() => encoder.removeFile(file.path)}>Retirer de la file</Button>
  </div>
  {#if problem.raw}
    <details class="uf-raw">
      <summary>Détail technique</summary>
      <pre class="mono-block">{problem.raw}</pre>
    </details>
  {/if}
</div>
{/if}

<style>
  .ufp-b { padding: var(--sp-6); border-bottom: 1px solid var(--color-border); }
  .ufp-t { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .ufp-d { margin: var(--sp-2) 0 0; font-size: var(--fs-sm); line-height: 1.5; color: var(--color-subtext); }
  .ufp-a { display: flex; flex-wrap: wrap; gap: var(--sp-3); margin-top: var(--sp-6); }
  .ufp-raw { margin: 0 var(--sp-6) var(--sp-4); white-space: pre-wrap; word-break: break-word; user-select: text; }
  .uf { flex: 1 1 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sp-3); padding: var(--sp-7); text-align: center; }
  .uf :global(.uf-i) { width: 24px; height: 24px; color: var(--color-danger); }
  .uf-t { margin: var(--sp-3) 0 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .uf-d { margin: 0 0 var(--sp-4); max-width: 22rem; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .uf-a { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--sp-3); }
  .uf-raw { width: 100%; max-width: 28rem; margin-top: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .uf-raw pre { margin: var(--sp-3) 0 0; text-align: left; white-space: pre-wrap; word-break: break-word; user-select: text; }
</style>
