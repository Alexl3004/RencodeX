<script lang="ts">
  import { onDestroy } from "svelte";
  import { Columns3, Check, ArrowUp, ArrowDown, RotateCcw } from "@lucide/svelte";
  import { COLUMNS, columnDef, type ColumnId } from "$lib/fileTable/columns";
  import type { ColumnWidths } from "$lib/fileTable/columnWidths";
  import { columnsStore } from "$lib/fileTable/columns.store.svelte";
  import { COLUMN_ALIGN, COLUMN_HEADER_LABEL } from "$lib/fileTable/rowSignals";
  import type { SortKey, SortDir } from "$lib/fileTable/sortFilter";

  type Props = {
    sortKey: SortKey | null;
    sortDir: SortDir;
    ontoggleSort: (key: SortKey) => void;
    /** Remet tri, largeurs, colonnes et filtres par défaut. */
    onreset: () => void;
    /** Faux quand l'affichage est déjà celui d'usine (le bouton est alors grisé). */
    canReset: boolean;
  };
  let { sortKey, sortDir, ontoggleSort, onreset, canReset }: Props = $props();

  // Colonnes, visibilité et largeurs : tout vient de `columnsStore` (une seule source avec les lignes
  // et le <colgroup> de FileTable). Les largeurs (px) sont portées par le <colgroup>, pas par les <th>.
  let visible = $derived(columnsStore.visibleIds);
  let menuColumns = COLUMNS.filter((c) => c.hideable);

  let colMenuOpen = $state(false);

  /** Pas du redimensionnement au clavier (px) ; Maj = pas fin. */
  const KEY_STEP = 10;
  const KEY_STEP_FINE = 1;

  const headerLabel = (id: ColumnId) => COLUMN_HEADER_LABEL[id] ?? columnDef(id).label;
  /** Double-clic sur la poignée : retour à la largeur par défaut de la colonne. */
  function resetWidth(id: ColumnId) {
    const o = { ...columnsStore.widthOverrides };
    for (const v of columnsStore.visibleIds) o[v] = Math.round(columnsStore.fitted[v]);
    o[id] = columnDef(id).default;
    columnsStore.widthOverrides = o;
    columnsStore.save();
  }
  const ariaSort = (id: ColumnId) => (sortKey === id ? (sortDir === "asc" ? "ascending" : "descending") : "none");

  // ── Redimensionnement à la souris ──────────────────────────────────────────
  // `resize(id, delta, base)` : `delta` = déplacement TOTAL depuis `base` (largeurs au début du
  // glissement). Seule la colonne change : les suivantes se décalent, la poignée suit la souris.
  let resizingId = $state<ColumnId | null>(null);
  let drag: { id: ColumnId; startX: number; base: ColumnWidths; pointerId: number } | null = null;
  let prevBodyCursor = "";
  let prevBodySelect = "";

  const snapshotWidths = () => ({ ...columnsStore.fitted });

  function lockBody() {
    prevBodyCursor = document.body.style.cursor;
    prevBodySelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize"; // reste « col-resize » même hors de la poignée
    document.body.style.userSelect = "none";   // pas de sélection de texte pendant le glissement
  }
  function unlockBody() {
    document.body.style.cursor = prevBodyCursor;
    document.body.style.userSelect = prevBodySelect;
  }

  function onHandleDown(e: PointerEvent, id: ColumnId) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { id, startX: e.clientX, base: snapshotWidths(), pointerId: e.pointerId };
    resizingId = id;
    lockBody();
  }

  function onHandleMove(e: PointerEvent) {
    if (!drag) return;
    columnsStore.resizeFit(drag.id, e.clientX - drag.startX, drag.base);
  }

  function endDrag(e: PointerEvent) {
    if (!drag) return;
    columnsStore.resizeFit(drag.id, e.clientX - drag.startX, drag.base);
    const el = e.currentTarget as HTMLElement;
    if (el.hasPointerCapture(drag.pointerId)) el.releasePointerCapture(drag.pointerId);
    columnsStore.save(); // écrit tout de suite : pas d'attente du délai de sauvegarde
    drag = null;
    resizingId = null;
    unlockBody();
  }

  /** Clavier : ←/→ ±10 px (±1 avec Maj). Incrémental : la base est la largeur courante. */
  function onHandleKey(e: KeyboardEvent, id: ColumnId) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const step = e.shiftKey ? KEY_STEP_FINE : KEY_STEP;
    columnsStore.resizeFit(id, e.key === "ArrowRight" ? step : -step);
  }

  // Démontage pendant un glissement (changement d'onglet) : rendre le curseur et la sélection.
  onDestroy(() => { if (drag) unlockBody(); });
</script>

<svelte:window
  onclickcapture={(e) => { if (colMenuOpen && !(e.target as HTMLElement).closest?.(".col-menu-wrap")) colMenuOpen = false; }}
  onkeydown={(e) => { if (e.key === "Escape" && colMenuOpen) colMenuOpen = false; }}
/>

<thead class="sticky top-0 z-10 file-thead">
  <tr>
    {#each visible as id (id)}
      {@const def = columnDef(id)}
      {@const align = COLUMN_ALIGN[id]}
      <th
        class="th-{align}"
        class:th-sorted={sortKey === id}
        class:th-resizing={resizingId === id}
        aria-sort={def.sortable ? ariaSort(id) : undefined}
      >
        <!-- Toute la cellule trie (pas seulement le texte). L'icône de tri occupe un emplacement FIXE : le libellé ne bouge pas. -->
        <button
          type="button"
          class="th-sort-btn"
          title={headerLabel(id) !== def.label ? def.label : undefined}
          aria-label={`Trier par ${def.label.toLowerCase()}`}
          onclick={() => ontoggleSort(id)}
        >
          <span class="th-label">{headerLabel(id)}</span>
          <span class="sort-icon" class:sort-icon--on={sortKey === id} aria-hidden="true">
            {#if sortKey === id && sortDir === "desc"}<ArrowDown class="w-3 h-3" />{:else}<ArrowUp class="w-3 h-3" />{/if}
          </span>
        </button>

        <!-- Poignée : séparateur FOCALISABLE = widget (« window splitter »), que Svelte classe à tort comme non interactif. -->
        <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
        <div
          class="col-resize-handle"
          role="separator"
          aria-orientation="vertical"
          aria-label={`Largeur de la colonne ${def.label.toLowerCase()}`}
          aria-valuenow={Math.round(columnsStore.fitted[id])}
          aria-valuemin={def.min}
          title="Glisser pour redimensionner · double-clic : largeur par défaut"
          tabindex="0"
          onpointerdown={(e) => onHandleDown(e, id)}
          onpointermove={onHandleMove}
          onpointerup={endDrag}
          onpointercancel={endDrag}
          ondblclick={() => resetWidth(id)}
          onkeydown={(e) => onHandleKey(e, id)}
        ></div>
      </th>
    {/each}

    <!-- Colonne vide de fin : absorbe la place restante ; porte le menu des colonnes. -->
    <th class="th-filler">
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
            {#each menuColumns as c (c.id)}
              {@const on = columnsStore.visibility[c.id]}
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={on}
                class="col-menu-item"
                onclick={(e) => { e.stopPropagation(); columnsStore.toggleVisibility(c.id); }}
              >
                <span class="col-menu-check" class:col-menu-check--on={on}>{#if on}<Check class="w-3 h-3" aria-hidden="true" />{/if}</span>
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
    position: relative;
    padding: 0;
    height: 32px;
    overflow: visible; /* la poignée et le menu des colonnes ne sont jamais rognés */
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-sm);
    font-weight: 500;
    color: var(--color-subtext);
    white-space: nowrap;
    box-shadow: inset 0 -1px 0 var(--color-border2, var(--color-border));
    transition: color calc(0.12s * var(--motion-scale, 1));
  }
  /* `.file-table th { text-align: left }` (app.css) : on fixe l'alignement ici, plus spécifique. */
  /* `.file-table th { text-align: left }` (app.css) : on fixe l'alignement ici, plus spécifique. */
  thead th.th-start  { text-align: left; }
  thead th.th-center { text-align: center; }
  thead th.th-end    { text-align: right; }
  /* Colonne actuellement triée : texte plus marqué. */
  thead th.th-sorted { color: var(--color-text); }
  thead th:hover { color: var(--color-text); }
  thead th.th-filler { padding: 0 6px; text-align: right; overflow: visible; }

  /* ── En-têtes triables : le bouton remplit TOUTE la cellule (zone de clic = l'en-tête entier). ── */
  .th-sort-btn {
    display: flex;
    align-items: center;
    gap: 4px;
    width: 100%;
    height: 32px;
    min-width: 0;
    padding: 0 8px; /* 8 px comme les cellules ; la poignée (6 px) se superpose au bord droit */
    background: transparent;
    border: none;
    cursor: pointer;
    font-family: inherit;
    font-size: inherit;
    font-weight: inherit;
    color: inherit;
    white-space: nowrap;
  }
  .th-start .th-sort-btn { justify-content: flex-start; }
  .th-center .th-sort-btn { justify-content: center; }
  .th-end .th-sort-btn { justify-content: flex-end; }
  .th-sort-btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -2px; border-radius: var(--radius-sm); }
  /* Colonne étroite : le libellé se tronque (le libellé complet est dans l'infobulle), jamais l'icône de tri. */
  .th-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  /* Emplacement fixe (12 px) : l'apparition de la flèche ne décale rien. Fantôme au survol, pleine couleur si triée. */
  .sort-icon {
    display: inline-flex; align-items: center; justify-content: center;
    flex: 0 0 12px; width: 12px; line-height: 1;
    opacity: 0; color: var(--color-subtext2);
    transition: opacity calc(0.1s * var(--motion-scale, 1));
  }
  .th-sort-btn:hover .sort-icon { opacity: 0.45; }
  .sort-icon--on, .th-sort-btn:hover .sort-icon--on { opacity: 1; color: var(--color-accent); }

  /* ── Poignée de redimensionnement : zone de 6 px DANS la cellule (pas de débordement → pas de
        barre de défilement parasite sur la dernière colonne), trait de 1 px à droite. ── */
  .col-resize-handle {
    position: absolute;
    top: 0;
    bottom: 0;
    right: 0;
    width: 6px;
    cursor: col-resize;
    touch-action: none;
    z-index: 1;
    outline: none;
  }
  .col-resize-handle::after {
    content: "";
    position: absolute;
    right: 0;
    top: 25%;
    bottom: 25%;
    width: 1px;
    background: var(--color-border);
    transition: background calc(0.1s * var(--motion-scale, 1));
  }
  .col-resize-handle:hover::after,
  .col-resize-handle:focus-visible::after,
  th.th-resizing .col-resize-handle::after {
    background: var(--color-border2);
  }
  .col-resize-handle:focus-visible::after,
  th.th-resizing .col-resize-handle::after {
    width: 2px;
    background: var(--color-accent);
  }

  /* ── Menu des colonnes ── */
  .col-menu-wrap { position: relative; display: inline-flex; align-items: center; height: 100%; }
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
    position: absolute; right: 0; top: calc(100% + 2px); z-index: 40;
    min-width: 176px; padding: 6px;
    background: var(--color-panel);
    border: 1px solid var(--color-border2, var(--color-border));
    border-radius: var(--r-card);
    box-shadow: var(--sh-menu);
    text-transform: none; letter-spacing: 0; font-weight: 400; white-space: nowrap; text-align: left;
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
