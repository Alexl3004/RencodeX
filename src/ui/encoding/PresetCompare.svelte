<!-- PresetCompare.svelte — comparaison côte à côte de deux préréglages d'encodage.
     Les lignes qui diffèrent sont mises en évidence ; on peut masquer les identiques. -->
<script lang="ts">
  import { ArrowLeftRight, X } from "@lucide/svelte";
  import { Button } from "$components/base";
  import type { EncodePreset } from "$lib/stores/types";
  import { comparePresets } from "$lib/stores/encoding/presetCompare";

  let {
    presets,
    aId = $bindable(null),
    bId = $bindable(null),
    onClose,
  }: {
    presets: EncodePreset[];
    aId?:    string | null;
    bId?:    string | null;
    onClose: () => void;
  } = $props();

  let onlyDiff = $state(false);

  const a = $derived(presets.find((p) => p.id === aId) ?? null);
  const b = $derived(presets.find((p) => p.id === bId) ?? null);
  const rows = $derived(a && b ? comparePresets(a, b) : []);
  const diffCount = $derived(rows.filter((r) => r.diff).length);
  const shown = $derived(onlyDiff ? rows.filter((r) => r.diff) : rows);

  function swap() { [aId, bId] = [bId, aId]; }
</script>

<div class="cmp">
  <div class="cmp-head">
    <h3 class="cmp-title">Comparer deux préréglages</h3>
    <Button variant="ghost" size="sm" aria-label="Fermer la comparaison" title="Fermer" onclick={onClose}>
      <X size={14} />
    </Button>
  </div>

  <div class="cmp-pick">
    <select class="ctl-input cmp-select" bind:value={aId} aria-label="Premier préréglage">
      <option value={null}>Choisir…</option>
      {#each presets as p (p.id)}<option value={p.id} disabled={p.id === bId}>{p.label}</option>{/each}
    </select>
    <Button variant="ghost" size="sm" title="Inverser" aria-label="Inverser A et B"
      disabled={!aId && !bId} onclick={swap}>
      <ArrowLeftRight size={13} />
    </Button>
    <select class="ctl-input cmp-select" bind:value={bId} aria-label="Second préréglage">
      <option value={null}>Choisir…</option>
      {#each presets as p (p.id)}<option value={p.id} disabled={p.id === aId}>{p.label}</option>{/each}
    </select>
  </div>

  {#if a && b}
    <div class="cmp-bar">
      <span class="cmp-count">
        {diffCount === 0 ? "Aucune différence" : `${diffCount} différence${diffCount > 1 ? "s" : ""}`}
      </span>
      <label class="cmp-check">
        <input type="checkbox" bind:checked={onlyDiff} /> Différences uniquement
      </label>
    </div>

    <table class="cmp-table">
      <thead>
        <tr><th></th><th>{a.label}</th><th>{b.label}</th></tr>
      </thead>
      <tbody>
        {#each shown as r (r.id)}
          <tr class:cmp-diff={r.diff}>
            <th scope="row">{r.label}</th>
            <td>{r.a}</td>
            <td>{r.b}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  {:else}
    <p class="cmp-empty">Choisissez deux préréglages (ou utilisez « Comparer » sur leurs cartes).</p>
  {/if}
</div>

<style>
  .cmp {
    container-type: inline-size;
    box-sizing: border-box;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    margin-top: 16px;
    padding: 14px 16px;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--r-card);
  }
  .cmp-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; }
  .cmp-title { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .cmp-pick { display: flex; align-items: center; gap: 8px; }
  .cmp-select { flex: 1 1 0; min-width: 0; cursor: pointer; color-scheme: dark; text-overflow: ellipsis; }
  .cmp-select option:disabled { color: var(--color-subtext2); }

  .cmp-bar { display: flex; align-items: center; justify-content: space-between; margin: 12px 0 6px; }
  .cmp-count { font-size: var(--fs-xs); color: var(--color-subtext); }
  .cmp-check { display: inline-flex; align-items: center; gap: 6px; font-size: var(--fs-xs); color: var(--color-subtext); cursor: pointer; }

  .cmp-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: var(--fs-xs); }
  .cmp-table th, .cmp-table td {
    padding: 7px 8px; text-align: left; vertical-align: top;
    border-top: 1px solid var(--color-border); overflow-wrap: anywhere;
  }
  .cmp-table thead th { border-top: none; color: var(--color-text); font-weight: 600; }
  .cmp-table tbody th { width: 22%; color: var(--color-subtext); font-weight: 500; }
  .cmp-table td { color: var(--color-subtext); }
  .cmp-diff td { color: var(--color-text); background: var(--color-muted); }
  .cmp-diff th { color: var(--color-text); }

  .cmp-bar { flex-wrap: wrap; gap: 6px 12px; }

  /* ── Étroit : on garde A et B côte à côte, on compacte ─────────────────── */
  @container (max-width: 520px) {
    .cmp { padding: 12px; }
    .cmp-pick { gap: 6px; }
    .cmp-table { font-size: var(--fs-xs); }
    .cmp-table th, .cmp-table td { padding: 6px 5px; }
    .cmp-table tbody th { width: 24%; }
  }

  /* Très étroit : le libellé passe au-dessus, A et B restent côte à côte. */
  @container (max-width: 360px) {
    .cmp-table, .cmp-table tbody { display: block; }
    .cmp-table thead { display: block; }
    .cmp-table thead tr, .cmp-table tbody tr {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    }
    .cmp-table thead th:first-child { display: none; }
    .cmp-table tbody th {
      grid-column: 1 / -1;
      width: auto;
      padding-bottom: 0;
      border-top: 1px solid var(--color-border);
      font-size: var(--fs-2xs);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .cmp-table tbody td { border-top: none; }
    .cmp-diff th { background: var(--color-muted); }
  }

  .cmp-empty { margin: 12px 0 0; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>