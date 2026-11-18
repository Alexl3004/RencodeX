<!--
  RenderSummary — bilan du lot en direct, à la place de l'inspecteur pendant la vue Rendu (l'inspecteur reste monté et
  revient dès qu'on rebascule sur la file). Lecture seule : terminés, espace gagné, sortie estimée, échecs.
-->
<script lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { bilan } from "#lib/encoding/renderModel";
  import { formatSize, frNum } from "#lib/utils";

  const files = $derived.by(() => {
    const paths = batchRun.paths;
    return paths ? encoder.files.filter((f) => paths.has(f.path)) : [];
  });
  const b = $derived(bilan(files));
</script>

<aside class="rs" aria-label="Bilan du lot en cours" style:width="{inspector.width}px">
  <header class="rs-head">Bilan du lot</header>
  <dl class="rs-kv">
    <div><dt>Terminés</dt><dd>{b.done} / {b.total}</dd></div>
    <div><dt>Espace gagné</dt>
      <dd class:rs-ok={b.savedMb > 0}>{b.savedPct === null ? "—" : `${formatSize(Math.abs(b.savedMb))} · ${b.savedMb >= 0 ? "−" : "+"}${frNum(Math.abs(b.savedPct), 0)} %`}</dd></div>
    <div title="D'après le taux de compression des fichiers terminés du lot"><dt>Sortie estimée du lot</dt><dd>{b.outputMb === null ? "—" : `≈ ${formatSize(b.outputMb)}`}</dd></div>
    <div><dt>Échecs</dt><dd class:rs-err={b.failed > 0}>{b.failed}</dd></div>
  </dl>
  <p class="rs-note">Le gain et la sortie estimée se précisent à chaque fichier terminé. Rebasculez sur la file pour retrouver l'inspecteur.</p>
</aside>

<style>
  .rs { flex: none; min-height: 0; display: flex; flex-direction: column; background: var(--color-layer-0); border-left: 1px solid var(--color-border); }
  .rs-head { display: flex; align-items: center; min-height: var(--bar-h); padding: 0 var(--sp-5); background: var(--bar-bg); border-bottom: 1px solid var(--color-border); font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .rs-kv { display: flex; flex-direction: column; gap: var(--sp-5); margin: 0; padding: var(--sp-6) var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .rs-kv div { display: flex; flex-direction: column; gap: var(--sp-1); }
  .rs-kv dt { font-size: var(--fs-2xs); color: var(--color-subtext); }
  .rs-kv dd { margin: 0; font-size: var(--fs-md); font-weight: 600; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .rs-ok { color: var(--color-success) !important; }
  .rs-err { color: var(--color-danger) !important; }
  .rs-note { margin: 0; padding: var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
