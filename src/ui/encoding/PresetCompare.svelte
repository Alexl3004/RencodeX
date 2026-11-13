<!-- PresetCompare.svelte — comparaison côte à côte de deux préréglages d'encodage.
     Les lignes qui diffèrent sont mises en évidence ; on peut masquer les identiques. -->
<script lang="ts">
  import { ArrowLeftRight, X } from "@lucide/svelte";
  import { Button, Select, type SelectOption } from "#components/base";
  import type { EncodePreset } from "#lib/stores/types";
  import { comparePresets } from "#lib/stores/encoding/presetCompare";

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

  // Options d'un côté : « Choisir… » puis les préréglages ; celui déjà pris de l'autre côté est grisé.
  function pickOptions(otherId: string | null): SelectOption<string | null>[] {
    return [{ value: null, label: "Choisir…" }, ...presets.map((p) => ({ value: p.id, label: p.label, disabled: p.id === otherId }))];
  }
</script>

<div class="cmp">
  <div class="cmp-head">
    <h3 class="cmp-title">Comparer deux préréglages</h3>
    <Button variant="ghost" size="sm" aria-label="Fermer la comparaison" title="Fermer" onclick={onClose}>
      <X class="ico" />
    </Button>
  </div>

  <div class="cmp-pick">
    <Select class="min-w-0 flex-1" bind:value={aId} aria-label="Premier préréglage" options={pickOptions(bId)} />
    <Button variant="ghost" size="sm" title="Inverser" aria-label="Inverser A et B"
      disabled={!aId && !bId} onclick={swap}>
      <ArrowLeftRight class="ico" />
    </Button>
    <Select class="min-w-0 flex-1" bind:value={bId} aria-label="Second préréglage" options={pickOptions(aId)} />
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
    margin-top: var(--sp-6);
    padding: var(--sp-5) var(--sp-6);
    background: var(--color-layer-2);
    border: 1px solid var(--color-border);
    border-radius: var(--r-card);
  }
  .cmp-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: var(--sp-4); }
  .cmp-title { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .cmp-pick { display: flex; align-items: center; gap: var(--sp-4); }

  .cmp-bar { display: flex; align-items: center; justify-content: space-between; margin: var(--sp-5) 0 var(--sp-3); }
  .cmp-count { font-size: var(--fs-xs); color: var(--color-subtext); }
  .cmp-check { display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); }

  .cmp-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: var(--fs-xs); }
  .cmp-table th, .cmp-table td {
    padding: var(--sp-4) var(--sp-4); text-align: left; vertical-align: top;
    border-top: 1px solid var(--color-border); overflow-wrap: anywhere;
  }
  .cmp-table thead th { border-top: none; color: var(--color-text); font-weight: 600; }
  .cmp-table tbody th { width: 22%; color: var(--color-subtext); font-weight: 500; }
  .cmp-table td { color: var(--color-subtext); }
  .cmp-diff td { color: var(--color-text); background: var(--color-muted); }
  .cmp-diff th { color: var(--color-text); }

  .cmp-bar { flex-wrap: wrap; gap: var(--sp-3) var(--sp-5); }

  /* ── Étroit : on garde A et B côte à côte, on compacte ─────────────────── */
  @container (max-width: 520px) {
    .cmp { padding: var(--sp-5); }
    .cmp-pick { gap: var(--sp-3); }
    .cmp-table { font-size: var(--fs-xs); }
    .cmp-table th, .cmp-table td { padding: var(--sp-3) var(--sp-2); }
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
      font-size: var(--fs-xs);
      font-weight: 600;
      color: var(--color-subtext);
    }
    .cmp-table tbody td { border-top: none; }
    .cmp-diff th { background: var(--color-muted); }
  }

  .cmp-empty { margin: var(--sp-5) 0 0; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>