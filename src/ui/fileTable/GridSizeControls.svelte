<!-- GridSizeControls.svelte — réglages de la grille de la file : éléments par ligne (taille fixe, auto ou nombre) et taille des
     éléments (curseur, en %). Partagé par le menu « Disposition de la grille » de la file et par Paramètres › Apparence.
     `part` choisit le contrôle affiché (chaque appelant le pose dans sa propre ligne, avec son propre libellé). -->
<script lang="ts">
  import { Select } from "#components/base";
  import {
    queueLayout, GRID_COLS_MIN, GRID_COLS_MAX, GRID_SCALE_MIN, GRID_SCALE_MAX, GRID_SCALE_STEP,
  } from "#lib/stores/app/queueLayout.svelte";

  let { part, size = "sm" }: { part: "cols" | "scale"; size?: "sm" | "md" } = $props();

  const AUTO = -1;
  const COLS_OPTIONS = [
    { value: 0, label: "Taille fixe" },
    { value: AUTO, label: "Auto (remplir)" },
    ...Array.from({ length: GRID_COLS_MAX - GRID_COLS_MIN + 1 }, (_, i) => {
      const n = GRID_COLS_MIN + i;
      return { value: n, label: `${n} par ligne` };
    }),
  ];
</script>

{#if part === "cols"}
  <Select {size} class="gsc-select" options={COLS_OPTIONS} value={queueLayout.gridCols === 0 && queueLayout.gridFit === "auto" ? AUTO : queueLayout.gridCols}
    onchange={(v: number) => (v > 0 ? queueLayout.setGridCols(v) : queueLayout.setGridFit(v === AUTO ? "auto" : "fixed"))} aria-label="Éléments par ligne" />
{:else}
  <div class="gsc-slider">
    <input
      type="range"
      min={GRID_SCALE_MIN}
      max={GRID_SCALE_MAX}
      step={GRID_SCALE_STEP}
      value={queueLayout.gridScale}
      oninput={(e: Event) => queueLayout.setGridScale(Number((e.currentTarget as HTMLInputElement).value))}
      aria-label="Taille des éléments"
      aria-valuetext="{queueLayout.gridScale} %"
    />
    <span class="gsc-val">{queueLayout.gridScale} %</span>
  </div>
{/if}

<style>
  :global(.gsc-select) { width: calc(var(--ctl-h-lg) * 4); }
  .gsc-slider { display: flex; align-items: center; gap: var(--sp-4); width: calc(var(--ctl-h-lg) * 6); max-width: 100%; }
  .gsc-slider input[type="range"] { flex: 1 1 0; min-width: 0; accent-color: var(--color-accent-fill); }
  .gsc-val { flex: none; min-width: 5ch; text-align: right; font-size: var(--fs-xs); color: var(--color-text); font-variant-numeric: tabular-nums; }
</style>
