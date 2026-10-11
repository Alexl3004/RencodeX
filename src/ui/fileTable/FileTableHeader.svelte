<script lang="ts">
  import { Columns3, Check } from "@lucide/svelte";
  import { OPT_COLS, type OptCol } from "$lib/fileTable/columns";
  import type { SortKey, SortDir } from "$lib/fileTable/sortFilter";

  type Props = {
    sortKey: SortKey | null;
    sortDir: SortDir;
    ontoggleSort: (key: SortKey) => void;
    hiddenCols: OptCol[];
    ontogglecol: (key: OptCol) => void;
    /** Largeur de la colonne « Fichier de sortie » en % (redimensionnable). */
    colNameWidth: number;
    /** Conteneur du tableau, utilisé pour convertir les pixels en %. */
    containerEl: HTMLElement | null;
  };
  let {
    sortKey, sortDir, ontoggleSort, hiddenCols, ontogglecol,
    colNameWidth = $bindable(), containerEl,
  }: Props = $props();

  let showSize  = $derived(!hiddenCols.includes("size"));
  let showAudio = $derived(!hiddenCols.includes("audio"));
  let showSubs  = $derived(!hiddenCols.includes("subs"));
  let showTime  = $derived(!hiddenCols.includes("time"));
  let showPreset = $derived(!hiddenCols.includes("preset"));

  let colMenuOpen = $state(false);

  function startResize(e: MouseEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = colNameWidth;
    const onMove = (ev: MouseEvent) => {
      const tableW = containerEl?.offsetWidth ?? 800;
      const delta = ((ev.clientX - startX) / tableW) * 100;
      colNameWidth = Math.max(20, Math.min(70, startW + delta));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }
</script>

<svelte:window
  onclickcapture={(e) => { if (colMenuOpen && !(e.target as HTMLElement).closest?.(".col-menu-wrap")) colMenuOpen = false; }}
  onkeydown={(e) => { if (e.key === "Escape" && colMenuOpen) colMenuOpen = false; }}
/>

{#snippet sortIcon(key: SortKey)}
  <span class="sort-icon" class:sort-active={sortKey === key} aria-hidden="true">
    {#if sortKey === key}{sortDir === "asc" ? "↑" : "↓"}{:else}↕{/if}
  </span>
{/snippet}

<thead class="sticky top-0 z-10" style="background: var(--color-surface);">
  <tr>
    <th class="text-left th-resizable">
      <button class="th-sort-btn" onclick={() => ontoggleSort("name")} aria-label="Trier par nom">
        Fichier de sortie
        {@render sortIcon("name")}
      </button>
      <!-- Poignée de redimensionnement (souris uniquement) -->
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div
        class="col-resize-handle"
        role="separator"
        aria-label="Redimensionner la colonne"
        onmousedown={startResize}
      ></div>
    </th>
    {#if showSize}
      <th class="text-right">
        <button class="th-sort-btn th-sort-right" onclick={() => ontoggleSort("size")} aria-label="Trier par taille">
          Taille
          {@render sortIcon("size")}
        </button>
      </th>
    {/if}
    {#if showAudio}<th class="text-center">Audio</th>{/if}
    {#if showSubs}<th class="text-center">Sous-titres</th>{/if}
    {#if showTime}
      <th class="text-right">
        <button class="th-sort-btn th-sort-right" onclick={() => ontoggleSort("duration")} aria-label="Trier par durée">
          Durée
          {@render sortIcon("duration")}
        </button>
      </th>
    {/if}
    {#if showPreset}
      <th class="text-center">
        <button class="th-sort-btn th-sort-center" onclick={() => ontoggleSort("preset")} aria-label="Trier par préréglage">
          Préréglage
          {@render sortIcon("preset")}
        </button>
      </th>
    {/if}
    <th class="text-center th-last">
      <button class="th-sort-btn th-sort-center" onclick={() => ontoggleSort("status")} aria-label="Trier par statut">
        Statut
        {@render sortIcon("status")}
      </button>
      <div class="col-menu-wrap">
        <button
          type="button"
          class="col-menu-btn"
          aria-label="Choisir les colonnes"
          aria-haspopup="true"
          aria-expanded={colMenuOpen}
          title="Colonnes"
          onclick={(e) => { e.stopPropagation(); colMenuOpen = !colMenuOpen; }}
        ><Columns3 class="w-3 h-3" aria-hidden="true" /></button>
        {#if colMenuOpen}
          <div class="col-menu" role="menu">
            {#each OPT_COLS as c}
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={!hiddenCols.includes(c.key)}
                class="col-menu-item"
                onclick={(e) => { e.stopPropagation(); ontogglecol(c.key); }}
              >
                <span class="col-menu-check">{#if !hiddenCols.includes(c.key)}<Check class="w-3 h-3" aria-hidden="true" />{/if}</span>
                {c.label}
              </button>
            {/each}
          </div>
        {/if}
      </div>
    </th>
  </tr>
</thead>

<style>
  /* ── Colonne redimensionnable ── */
  .th-resizable {
    position: relative;
  }
  .col-resize-handle {
    position: absolute;
    right: 0;
    top: 0;
    bottom: 0;
    width: 6px;
    cursor: col-resize;
    background: transparent;
    transition: background calc(0.1s * var(--motion-scale, 1));
    z-index: 1;
  }
  .col-resize-handle:hover,
  .col-resize-handle:active {
    background: var(--color-accent);
    opacity: 0.5;
  }

  /* ── En-têtes triables ── */
  .th-sort-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    background: transparent;
    border: none;
    cursor: pointer;
    font-family: var(--font-mono), monospace;
    font-size: inherit;
    font-weight: inherit;
    color: var(--color-subtext);
    padding: 0;
    white-space: nowrap;
    transition: color calc(0.1s * var(--motion-scale, 1));
  }
  .th-sort-btn:hover {
    color: var(--color-text);
  }
  .th-sort-right {
    margin-left: auto;
  }
  .th-sort-center {
    margin: 0 auto;
  }
  .sort-icon {
    font-size: var(--fs-2xs);
    opacity: 0.45;
    line-height: 1;
  }
  thead th {
    padding: 5px 8px;
    font-size: var(--fs-xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    box-shadow: inset 0 -1px 0 var(--color-border);
  }
  .th-sort-btn .sort-icon { opacity: 0; transition: opacity calc(0.1s * var(--motion-scale, 1)); }
  .th-sort-btn:hover .sort-icon { opacity: 0.5; }
  .th-sort-btn .sort-icon.sort-active { opacity: 0.9; color: var(--color-accent); }

  /* ── Menu des colonnes ── */
  .th-last { position: relative; }
  .col-menu-wrap { position: absolute; right: 4px; top: 50%; transform: translateY(-50%); }
  .col-menu-btn {
    display: inline-flex; align-items: center; justify-content: center;
    padding: 3px; border: none; border-radius: var(--radius-xs, 4px);
    background: transparent; color: var(--color-subtext2); cursor: pointer;
  }
  .col-menu-btn:hover, .col-menu-btn[aria-expanded="true"] { background: var(--color-border); color: var(--color-text); }
  .col-menu {
    position: absolute; right: 0; top: calc(100% + 4px); z-index: 40;
    min-width: 140px; padding: 4px;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25);
    text-transform: none; letter-spacing: 0;
  }
  .col-menu-item {
    display: flex; align-items: center; gap: 6px; width: 100%;
    padding: 4px 6px; border: none; border-radius: 4px;
    background: transparent; color: var(--color-text);
    font-size: var(--fs-xs); text-align: left; cursor: pointer;
  }
  .col-menu-item:hover { background: var(--color-border); }
  .col-menu-check { display: inline-flex; width: 12px; color: var(--color-accent); }
</style>