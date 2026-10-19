<script lang="ts">
  import { Columns3, Check, ArrowUp, ArrowDown, ChevronsUpDown, RotateCcw } from "@lucide/svelte";
  import { OPT_COLS, type OptCol } from "$lib/fileTable/columns";
  import type { SortKey, SortDir } from "$lib/fileTable/sortFilter";
  import { resizeColumn, type ColKey, type ColWidths } from "$lib/fileTable/columnWidths";

  type Props = {
    sortKey: SortKey | null;
    sortDir: SortDir;
    ontoggleSort: (key: SortKey) => void;
    /** Colonnes masquées (choix de l'utilisateur + masquage automatique). */
    hiddenCols: OptCol[];
    /** Colonnes masquées d'office car sans information en plus (ex. préréglage identique partout). */
    autoHidden?: OptCol[];
    ontogglecol: (key: OptCol) => void;
    /** Largeurs mémorisées des colonnes, en % (chaque poignée déplace la frontière avec la colonne suivante). */
    colWidths: ColWidths;
    /** Colonnes actuellement affichées, dans l'ordre. */
    visible: readonly ColKey[];
    /** Remet tri, largeurs, colonnes et filtres par défaut. */
    onreset: () => void;
    /** Faux quand l'affichage est déjà celui d'usine (le bouton est alors grisé). */
    canReset: boolean;
  };
  let {
    sortKey, sortDir, ontoggleSort, hiddenCols, autoHidden = [], ontogglecol,
    colWidths = $bindable(), visible, onreset, canReset,
  }: Props = $props();

  let showSize  = $derived(!hiddenCols.includes("size"));
  let showAudio = $derived(!hiddenCols.includes("audio"));
  let showSubs  = $derived(!hiddenCols.includes("subs"));
  let showTime  = $derived(!hiddenCols.includes("time"));
  let showPreset = $derived(!hiddenCols.includes("preset"));

  let colMenuOpen = $state(false);

  function startResize(e: MouseEvent, key: ColKey) {
    e.preventDefault();
    const startX = e.clientX;
    const start = colWidths; // état au début du glissement : le delta est cumulé depuis ce point
    const tableW = (e.currentTarget as HTMLElement).closest("table")?.offsetWidth || 800;
    const onMove = (ev: MouseEvent) => {
      colWidths = resizeColumn(start, visible, key, ((ev.clientX - startX) / tableW) * 100);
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
    {#if sortKey === key}
      {#if sortDir === "asc"}<ArrowUp class="w-3 h-3" />{:else}<ArrowDown class="w-3 h-3" />{/if}
    {:else}
      <ChevronsUpDown class="w-3 h-3" />
    {/if}
  </span>
{/snippet}

<!-- Poignée de redimensionnement à droite d'une colonne (souris uniquement) -->
{#snippet resizeHandle(key: ColKey)}
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div
    class="col-resize-handle"
    role="separator"
    aria-orientation="vertical"
    aria-label="Redimensionner la colonne"
    onmousedown={(e) => startResize(e, key)}
  ></div>
{/snippet}

<thead class="sticky top-0 z-10 file-thead">
  <tr>
    <th class="text-left th-resizable" class:th-sorted={sortKey === "name"} aria-sort={sortKey === "name" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}>
      <button class="th-sort-btn" onclick={() => ontoggleSort("name")} aria-label="Trier par nom">
        Fichier de sortie
        {@render sortIcon("name")}
      </button>
      {@render resizeHandle("name")}
    </th>
    {#if showSize}
      <th class="text-center th-resizable" class:th-sorted={sortKey === "size"} aria-sort={sortKey === "size" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}>
        <button class="th-sort-btn th-sort-center" onclick={() => ontoggleSort("size")} aria-label="Trier par taille">
          Taille
          {@render sortIcon("size")}
        </button>
        {@render resizeHandle("size")}
      </th>
    {/if}
    {#if showAudio}<th class="text-center th-resizable">Audio{@render resizeHandle("audio")}</th>{/if}
    {#if showSubs}<th class="text-center th-resizable">Sous-titres{@render resizeHandle("subs")}</th>{/if}
    {#if showTime}
      <th class="text-center th-resizable" class:th-sorted={sortKey === "duration"} aria-sort={sortKey === "duration" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}>
        <button class="th-sort-btn th-sort-center" onclick={() => ontoggleSort("duration")} aria-label="Trier par durée">
          Durée
          {@render sortIcon("duration")}
        </button>
        {@render resizeHandle("time")}
      </th>
    {/if}
    {#if showPreset}
      <th class="text-center th-resizable" class:th-sorted={sortKey === "preset"} aria-sort={sortKey === "preset" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}>
        <button class="th-sort-btn th-sort-center" onclick={() => ontoggleSort("preset")} aria-label="Trier par préréglage">
          Préréglage
          {@render sortIcon("preset")}
        </button>
        {@render resizeHandle("preset")}
      </th>
    {/if}
    <th class="text-center th-last" class:th-sorted={sortKey === "status"} aria-sort={sortKey === "status" ? (sortDir === "asc" ? "ascending" : "descending") : "none"}>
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
            <div class="col-menu-title">Colonnes affichées</div>
            {#each OPT_COLS as c}
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={!hiddenCols.includes(c.key)}
                class="col-menu-item"
                disabled={autoHidden.includes(c.key)}
                title={autoHidden.includes(c.key) ? "Masquée : identique pour tous les fichiers (elle réapparaît dès qu'un fichier a son propre préréglage)" : undefined}
                onclick={(e) => { e.stopPropagation(); ontogglecol(c.key); }}
              >
                <span class="col-menu-check" class:col-menu-check--on={!hiddenCols.includes(c.key)}>{#if !hiddenCols.includes(c.key)}<Check class="w-3 h-3" aria-hidden="true" />{/if}</span>
                {c.label}
              </button>
            {/each}
            <div class="col-menu-foot">
              <button
                type="button"
                role="menuitem"
                class="col-menu-item"
                disabled={!canReset}
                title="Remet le tri, les largeurs, les colonnes et les filtres par défaut"
                onclick={(e) => { e.stopPropagation(); onreset(); colMenuOpen = false; }}
              >
                <RotateCcw class="w-3 h-3" aria-hidden="true" />
                Réinitialiser l'affichage
              </button>
            </div>
          </div>
        {/if}
      </div>
    </th>
  </tr>
</thead>

<style>
  /* ── Barre d'en-tête ── */
  .file-thead { background: var(--color-panel, var(--color-surface)); }
  thead th {
    padding: 0 12px;
    height: 32px;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-sm);
    font-weight: 500;
    color: var(--color-subtext);
    white-space: nowrap;
    box-shadow: inset 0 -1px 0 var(--color-border2, var(--color-border));
    transition: color calc(0.12s * var(--motion-scale, 1));
  }
  /* Colonne actuellement triée : texte plus marqué + filet d'accent sous l'en-tête. */
  thead th.th-sorted {
    color: var(--color-text);
  }

  /* ── Colonne redimensionnable : fin séparateur, poignée plus large au survol ── */
  .th-resizable { position: relative; }
  .col-resize-handle {
    position: absolute;
    right: -3px;
    top: 25%;
    bottom: 25%;
    width: 7px;
    cursor: col-resize;
    z-index: 1;
    background: transparent;
  }
  .col-resize-handle::after {
    content: "";
    position: absolute;
    left: 3px; top: 0; bottom: 0;
    width: 1px;
    background: var(--color-border2, var(--color-border));
    transition: background calc(0.1s * var(--motion-scale, 1)), width calc(0.1s * var(--motion-scale, 1)), left calc(0.1s * var(--motion-scale, 1));
  }
  .col-resize-handle:hover::after,
  .col-resize-handle:active::after {
    left: 2px;
    width: 3px;
    border-radius: 2px;
    background: var(--color-accent);
  }

  /* ── En-têtes triables ── */
  .th-sort-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    background: transparent;
    border: none;
    cursor: pointer;
    font-family: inherit;
    font-size: inherit;
    font-weight: inherit;
    letter-spacing: inherit;
    text-transform: inherit;
    color: inherit;
    padding: 0;
    white-space: nowrap;
    transition: color calc(0.1s * var(--motion-scale, 1));
  }
  .th-sort-btn:hover { color: var(--color-text); }
  /* `.file-table th { text-align: left }` (app.css) l'emporte sur la classe utilitaire
     `.text-center` : on recentre explicitement. */
  thead th.text-center { text-align: center; }
  /* Titre réellement centré : l'icône de tri sort du flux (sinon, même invisible, elle décale le texte). */
  .th-sort-center { position: relative; }
  .th-sort-center .sort-icon {
    position: absolute;
    left: calc(100% + 4px);
    top: 50%;
    transform: translateY(-50%);
  }
  .sort-icon {
    display: inline-flex;
    line-height: 1;
    opacity: 0;
    transition: opacity calc(0.1s * var(--motion-scale, 1));
  }
  .th-sort-btn:hover .sort-icon { opacity: 0.55; }
  .th-sort-btn .sort-icon.sort-active { opacity: 1; color: var(--color-accent); }

  /* ── Menu des colonnes ── */
  .th-last { position: relative; }
  .col-menu-wrap { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); }
  .col-menu-btn {
    display: inline-flex; align-items: center; justify-content: center;
    padding: 4px; border: 1px solid transparent; border-radius: var(--radius-sm);
    background: transparent; color: var(--color-subtext2); cursor: pointer;
    transition: background calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1)), border-color calc(0.1s * var(--motion-scale, 1));
  }
  .col-menu-btn:hover, .col-menu-btn[aria-expanded="true"] {
    background: var(--color-surface); border-color: var(--color-border); color: var(--color-text);
  }
  .col-menu {
    position: absolute; right: 0; top: calc(100% + 6px); z-index: 40;
    min-width: 176px; padding: 6px;
    background: var(--color-panel);
    border: 1px solid var(--color-border2, var(--color-border));
    border-radius: var(--r-card);
    box-shadow: var(--sh-menu);
    text-transform: none; letter-spacing: 0; font-weight: 400; white-space: nowrap;
  }
  .col-menu-title {
    padding: 4px 8px 6px; margin-bottom: 2px;
    font-size: var(--fs-sm); font-weight: 600;
    color: var(--color-subtext);
    border-bottom: 1px solid var(--color-border);
  }
  .col-menu-item {
    display: flex; align-items: center; gap: 8px; width: 100%;
    padding: 6px 8px; border: none; border-radius: var(--radius-sm);
    background: transparent; color: var(--color-text);
    font-family: var(--font-ui), sans-serif; font-size: var(--fs-sm); text-align: left; cursor: pointer;
    transition: background calc(0.1s * var(--motion-scale, 1));
  }
  .col-menu-item:hover:not(:disabled) { background: color-mix(in srgb, var(--color-text) 8%, transparent); }
  .col-menu-item:disabled { opacity: 0.45; cursor: default; }
  .col-menu-foot { margin-top: 4px; padding-top: 4px; border-top: 1px solid var(--color-border); }
  /* Case à cocher dessinée : carré arrondi, rempli d'accent quand la colonne est visible. */
  .col-menu-check {
    display: inline-flex; align-items: center; justify-content: center;
    width: 14px; height: 14px; flex-shrink: 0;
    border: 1px solid var(--color-border2, var(--color-border)); border-radius: 3px;
    color: var(--color-on-accent);
  }
  .col-menu-check--on { background: var(--color-accent); border-color: var(--color-accent); }
</style>