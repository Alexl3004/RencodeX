<!--
  PresetRecap — onglet « Récap » de la fiche d'un préréglage : tout le préréglage en deux colonnes (`recapColumns`). Avec `compareId`
  (bouton « Comparer… » de la fiche), tableau à deux préréglages : les lignes qui diffèrent sont teintées, les autres disent « identique ».
  Lecture seule.
-->
<script lang="ts">
  import { ArrowLeftRight } from "@lucide/svelte";
  import { Button, Select } from "#components/base";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import type { EncodePreset } from "#lib/stores/types";
  import { comparePresets, recapColumns } from "#lib/stores/encoding/presetCompare";
  import { encoder } from "#lib/stores/encoder.svelte";
  import PresetCols from "./PresetCols.svelte";

  let { preset, presets, compareId = $bindable(null), onswap }: {
    /** Preset affiché (enregistré, ou brouillon en cours d'édition). */
    preset: EncodePreset;
    /** Presets proposés pour la comparaison. */
    presets: EncodePreset[];
    /** Préréglage comparé ; `null` = récap seul. */
    compareId?: string | null;
    /** Inverser : affiche le préréglage comparé (absent en édition). */
    onswap?: (id: string) => void;
  } = $props();

  const columns = $derived(recapColumns(preset, encoder.containerDefault));
  const other = $derived(compareId && compareId !== preset.id ? (presets.find((p) => p.id === compareId) ?? null) : null);
  const rows = $derived(other ? comparePresets(preset, other, encoder.containerDefault) : []);
  const diffs = $derived(rows.filter((r) => r.diff).length);
  function swap() {
    if (!other || !onswap) return;
    const back = preset.id;
    onswap(other.id);
    compareId = back;
  }
</script>

{#if other}
  <div class="rc-top">
    <span class="rc-label">Comparer avec</span>
    <Select class="w-48" aria-label="Comparer avec un autre préréglage" value={other.id} onchange={(v) => (compareId = v)}
      options={presets.filter((p) => p.id !== preset.id).map((p) => ({ value: p.id, label: p.label }))} />
    {#if onswap}<Button variant="ghost" aria-label="Inverser les deux préréglages" title="Inverser" onclick={swap}><ArrowLeftRight class="ico" /></Button>{/if}
    <span class="rc-label" role="status">{diffs === 0 ? "Aucune différence" : `${diffs} différence${diffs > 1 ? "s" : ""}`}</span>
    <Button variant="ghost" class="rc-close" onclick={() => (compareId = null)}>Fermer la comparaison</Button>
  </div>
  <div class="cm" role="table" aria-label="Comparaison de {preset.label} et {other.label}">
    <div class="cm-row cm-head" role="row">
      <span role="columnheader">Réglage</span><span role="columnheader">{preset.label}</span><span role="columnheader">{other.label}</span>
    </div>
    {#each rows as r (r.id)}
      <div class="cm-row" class:cm-row--diff={r.diff} role="row">
        <span role="cell" class="cm-k">{r.label}</span><span role="cell">{r.a}</span><span role="cell" class:cm-same={!r.diff}>{r.diff ? r.b : "identique"}</span>
      </div>
    {/each}
  </div>
{:else}
  {#snippet col(i: number)}{#each columns[i].rows as r (r.label)}<ServiceRow label={r.label}><b class="rc-v" title={r.value}>{r.value}</b></ServiceRow>{/each}{/snippet}
  <PresetCols leftTitle={columns[0].title} rightTitle={columns[1].title}>
    {#snippet left()}{@render col(0)}{/snippet}
    {#snippet right()}{@render col(1)}{/snippet}
  </PresetCols>
{/if}

<style>
  .rc-v { max-width: 60%; font-weight: 600; text-align: right; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
  .rc-top { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3) var(--sp-4); padding: var(--sp-5) 0; }
  .rc-top :global(.btn.rc-close) { margin-left: auto; }
  .rc-label { font-size: var(--fs-xs); color: var(--color-subtext); }
  .cm { flex: 1 0 auto; display: flex; flex-direction: column; min-width: 0; }
  .cm-row {
    flex: 1 0 auto; display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr) minmax(0, 3fr); gap: var(--sp-5); align-items: center;
    min-height: var(--ctl-h-md); max-height: calc(var(--ctl-h-lg) * 2); padding: 0 var(--sp-4); border-top: 1px solid var(--color-border);
    font-size: var(--fs-sm); overflow-wrap: anywhere; font-variant-numeric: tabular-nums; color: var(--color-text);
  }
  .cm-head { flex: none; border-top: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .cm-k { color: var(--color-subtext); }
  .cm-row--diff { background: var(--row-selected); font-weight: 600; }
  .cm-row--diff .cm-k { font-weight: 400; }
  .cm-same { color: var(--color-subtext2); }
</style>
