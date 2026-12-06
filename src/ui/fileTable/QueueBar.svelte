<!--
  QueueBar — barre au-dessus de la file (FileTable) : titre, nombre et poids du lot, filtres (statut, codec, résolution,
  préréglage), disposition liste / grille, tri, groupement, recherche, menu « ⋯ » des actions du lot. Pendant le mode
  sélection, elle devient la barre de sélection. Les filtres sont partagés avec la file (`QueueFilters`) ; tri, groupement
  et disposition vivent dans leurs stores. Liste vide : les contrôles sans objet sont estompés et inertes.
-->
<script lang="ts">
  import { renameOnly } from "#lib/stores/app/renameOnly.svelte";
  import { Button, Segmented, Menu, MenuItem, MenuSeparator, SearchField } from "#components/base";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import type { ListLines } from "#lib/stores/appearance/appearanceModel";
  import { isRetryable } from "#lib/stores/encoding/encoding.store.svelte";
  import { retryCounts, retryNoun } from "#lib/encoding/retryLabel";
  import { donePaths } from "#lib/fileTable/doneFiles";
  import { tableView } from "#lib/fileTable/tableView.store.svelte";
  import { shortcutLabel, withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { queueLayout, ROW_TITLE_OPTIONS, type GridStyle } from "#lib/stores/app/queueLayout.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { GRID_GAP_OPTIONS, LIST_THUMB_OPTIONS, TILE_IMAGE_OPTIONS, type GridGap, type ListThumb, type TileImage } from "#lib/stores/app/queueDisplayModel";
  import GridSizeControls from "#components/fileTable/GridSizeControls.svelte";
  import { queueViews } from "#lib/stores/app/queueViews.svelte";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
  import { Popover, Portal } from "@skeletonlabs/skeleton-svelte";
  import { X, ListFilter, Check, ArrowUpDown, ArrowUp, ArrowDown, Layers, ChevronDown, ChevronsDownUp, ChevronsUpDown, PanelLeftOpen, PanelRightOpen, Ellipsis, List, LayoutGrid } from "@lucide/svelte";
  import { FACET_ALL, PRESET_GLOBAL, type GroupBy, computeFacets } from "#lib/fileTable/sortFilter";
  import { groupCountLabel } from "#lib/fileTable/listItems";
  import { formatSize } from "#lib/utils";
  import { SORT_KEY_LABELS } from "#lib/fileTable/columns";
  import { STATUS_FILTER_LABELS, codecLabel, resolutionLabel, type FacetKey, type QueueFilters } from "#lib/fileTable/queueFilters.svelte";
  import { GRID_STYLE_OPTIONS, GROUP_OPTIONS, LIST_LINES_OPTIONS, SORT_OPTIONS, applySortChoice, sortChoiceOf } from "#lib/fileTable/queueBarOptions";

  type Props = {
    filters: QueueFilters;
    /** Valeurs présentes dans la liste (codec, résolution, préréglage). */
    facets: ReturnType<typeof computeFacets>;
    presetOptionLabel: (id: string) => string;
    /** Nombre de fichiers affichés après filtres. */
    filteredCount: number;
    grouped: boolean;
    allCollapsed: boolean;
    noneCollapsed: boolean;
    oncollapseall: () => void;
    onexpandall: () => void;
    selMode: boolean;
    selCount: number;
    selSizeMb: number;
    selHidden: number;
    onselectall: () => void;
    onclearselection: () => void;
    onexitselection: () => void;
    /** « Vider la liste » (avec confirmation). */
    onclear: () => Promise<void> | void;
    /** Fichiers que « Renommer sans encoder » traiterait. */
    renameReady: string[];
  };
  let {
    filters, facets, presetOptionLabel, filteredCount, grouped, allCollapsed, noneCollapsed, oncollapseall, onexpandall,
    selMode, selCount, selSizeMb, selHidden, onselectall, onclearselection, onexitselection, onclear, renameReady,
  }: Props = $props();

  const grid = $derived(queueLayout.value === "grid");
  const sort = $derived(tableView.sort);
  const groupByPref = $derived(tableView.groupBy);
  const sortChoice = $derived(sortChoiceOf(sort.key));
  const sortTriggerLabel = $derived(sort.key ? (SORT_KEY_LABELS[sort.key] ?? "Ordre d'ajout") : "Ordre d'ajout");
  const groupTriggerLabel = $derived(GROUP_OPTIONS.find((o) => o.id === groupByPref)?.label ?? "Aucun");
  function toggleSortDir() {
    if (sort.key) tableView.sort = { key: sort.key, dir: sort.dir === "asc" ? "desc" : "asc" };
  }
  function setGroupBy(g: GroupBy) { tableView.groupBy = g; }

  const totalSizeMb = $derived(encoder.files.reduce((n, f) => n + (f.size_mb || 0), 0));
  const failedCount = $derived(encoder.files.filter(isRetryable).length);
  const doneCount = $derived(donePaths(encoder.files).length);
  let searchInput = $state<HTMLInputElement | null>(null);

  const presetFilterLabel = (id: string) => (id === PRESET_GLOBAL ? "Réglages globaux" : presetOptionLabel(id));
  /** Groupes proposés dans le menu « Filtres » (uniquement ceux qui ont un vrai choix, ou déjà actifs). */
  const facetGroups = $derived.by(() => {
    const groups: { key: FacetKey; title: string; value: string; options: { value: string; label: string }[] }[] = [];
    if (facets.codecs.length > 1 || filters.codec !== FACET_ALL)
      groups.push({ key: "codec", title: "Codec vidéo", value: filters.codec, options: facets.codecs.map((c) => ({ value: c, label: codecLabel(c) })) });
    if (facets.resolutions.length > 1 || filters.resolution !== FACET_ALL)
      groups.push({ key: "resolution", title: "Résolution", value: filters.resolution, options: facets.resolutions.map((r) => ({ value: r, label: resolutionLabel(r) })) });
    if (facets.presetIds.length + (facets.hasGlobal ? 1 : 0) > 1 || filters.preset !== FACET_ALL)
      groups.push({
        key: "preset", title: "Préréglage", value: filters.preset,
        options: [...(facets.hasGlobal ? [{ value: PRESET_GLOBAL, label: "Réglages globaux" }] : []), ...facets.presetIds.map((id) => ({ value: id, label: presetOptionLabel(id) }))],
      });
    return groups;
  });

  function openDisplaySettings() {
    void windows.open({ id: "settings-appearance", anchor: "Affichage de la file" });
  }

  // ── Menu « ⋯ » : actions du lot (extraire, renommer, réessayer, retirer les terminés, vider la liste) ──
  // (Ouvrir des fichiers / un dossier : menu Fichier, en haut à gauche.)
  // Mêmes chemins que le clavier (évènement app:run-shortcut → ShortcutManager) : mêmes gardes, un seul code.
  let barMenu = $state<{ id: "more"; x: number; y: number } | null>(null);
  let barSub = $state<string | null>(null);
  function openBarMenu(id: "more", e: MouseEvent) {
    if (barMenu?.id === id) { barMenu = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    barMenu = { id, x: r.right, y: r.bottom + 4 };
  }
  function runShortcut(id: string) {
    barMenu = null;
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: id }));
  }
</script>

<div class="table-bar" class:table-bar--empty={encoder.files.length === 0} class:table-bar--sel={selMode}>
  {#if selMode}
    <!-- Barre de sélection : remplace la barre de la file tant que le mode sélection est actif. -->
    <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon" title="Quitter la sélection (Échap)" aria-label="Quitter la sélection" onclick={onexitselection}>
      <X class="ico" aria-hidden="true" />
    </Button>
    <h2 class="bar-title" aria-live="polite">{selCount === 0 ? "Aucun fichier sélectionné" : `${selCount} fichier${selCount > 1 ? "s" : ""} sélectionné${selCount > 1 ? "s" : ""}`}</h2>
    {#if selCount > 0}<span class="bar-meta">{formatSize(selSizeMb)}</span>{/if}
    {#if selHidden > 0}
      <span class="sel-hidden" title="La sélection inclut les fichiers des groupes repliés (Ctrl+A, Tout…)">dont {selHidden} dans des groupes repliés</span>
    {/if}
    <div class="flex-1"></div>
    <Button variant="ghost" size="sm" class="bar-btn" onclick={onselectall} title={withShortcut("Tout sélectionner", "select-all")}>Tout</Button>
    <Button variant="ghost" size="sm" class="bar-btn" onclick={onclearselection} disabled={selCount === 0} title={withShortcut("Tout désélectionner", "deselect-all")}>Aucun</Button>
  {:else}
    <!-- Colonne de vues repliée (choix de l'utilisateur) : ce bouton la rouvre. Fenêtre trop étroite : rien. -->
    {#if !queueViews.shown && queueViews.roomy}
      <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon bar-keep" title={withShortcut("Afficher la colonne de vues", "toggle-views")} aria-label="Afficher la colonne de vues" onclick={() => queueViews.set(false)}>
        <PanelLeftOpen class="ico" aria-hidden="true" />
      </Button>
    {/if}
    <!-- Titre de la file (direction Studio) : la barre se lit comme un en-tête, nombre et poids du lot à côté. -->
    <h2 class="bar-title">File d'attente</h2>
    <span class="bar-meta">{encoder.files.length === 0 ? "Aucun fichier" : `${groupCountLabel(encoder.files.length)} · ${formatSize(totalSizeMb)}`}</span>
    <div class="bar-sep" aria-hidden="true"></div>

    <div class="bar-dim" inert={encoder.files.length === 0}>
    <!-- Filtres par statut : dans la colonne de vues (QueueViews). Ici, seulement le filtre actif, retirable, quand
         la colonne est masquée. -->
    {#if filters.status !== "all" && !queueViews.shown}
      <Button variant="ghost" size="sm" class="bar-btn btn--on facet-chip" onclick={() => (filters.status = "all")} aria-label="Retirer le filtre {STATUS_FILTER_LABELS[filters.status] ?? filters.status}" title="Retirer le filtre">
        <span class="facet-chip-label">{STATUS_FILTER_LABELS[filters.status] ?? filters.status}</span> <X class="ico-sm" aria-hidden="true" />
      </Button>
    {/if}

    <!-- Filtres codec / résolution / préréglage : un seul menu, valeurs présentes dans la liste -->
    {#if facetGroups.length > 0}
      <Popover positioning={{ placement: "bottom-start" }}>
        <Popover.Trigger class="btn btn-ghost btn-sm bar-btn {filters.facetCount > 0 ? 'btn--on' : ''}" title="Filtrer par codec, résolution ou préréglage">
          <ListFilter class="ico" aria-hidden="true" />
          <span>Filtres</span>
          {#if filters.facetCount > 0}<span class="bar-count">{filters.facetCount}</span>{/if}
        </Popover.Trigger>
        <Portal>
          <Popover.Positioner>
            <Popover.Content class="facet-popover">
              {#each facetGroups as g (g.key)}
                <div class="facet-group" role="radiogroup" aria-label={g.title}>
                  <p class="facet-title">{g.title}</p>
                  <div class="facet-options">
                    {#each g.options as o (o.value)}
                      <Button
                        variant="ghost"
                        size="sm"
                        role="radio"
                        aria-checked={g.value === o.value}
                        class="facet-opt {g.value === o.value ? 'btn--on' : ''}"
                        onclick={() => filters.setFacet(g.key, o.value)}
                        title={o.label}
                      >
                        {#if g.value === o.value}<Check class="ico-sm" aria-hidden="true" />{/if}
                        <span class="facet-opt-label">{o.label}</span>
                      </Button>
                    {/each}
                  </div>
                </div>
              {/each}
              {#if filters.facetActive}
                <div class="facet-foot">
                  <Button variant="ghost" size="sm" class="facet-clear" onclick={() => filters.resetFacets()}>Effacer les filtres</Button>
                </div>
              {/if}
            </Popover.Content>
          </Popover.Positioner>
        </Portal>
      </Popover>

      <!-- Filtres actifs : pastilles retirables -->
      {#if filters.codec !== FACET_ALL}
        <Button variant="ghost" size="sm" class="bar-btn btn--on facet-chip" onclick={() => (filters.codec = FACET_ALL)} aria-label="Retirer le filtre codec {codecLabel(filters.codec)}" title="Retirer le filtre">
          <span class="facet-chip-label">{codecLabel(filters.codec)}</span> <X class="ico-sm" aria-hidden="true" />
        </Button>
      {/if}
      {#if filters.resolution !== FACET_ALL}
        <Button variant="ghost" size="sm" class="bar-btn btn--on facet-chip" onclick={() => (filters.resolution = FACET_ALL)} aria-label="Retirer le filtre résolution {resolutionLabel(filters.resolution)}" title="Retirer le filtre">
          <span class="facet-chip-label">{resolutionLabel(filters.resolution)}</span> <X class="ico-sm" aria-hidden="true" />
        </Button>
      {/if}
      {#if filters.preset !== FACET_ALL}
        <Button variant="ghost" size="sm" class="bar-btn btn--on facet-chip" onclick={() => (filters.preset = FACET_ALL)} aria-label="Retirer le filtre préréglage {presetFilterLabel(filters.preset)}" title="Retirer le filtre">
          <span class="facet-chip-label">{presetFilterLabel(filters.preset)}</span> <X class="ico-sm" aria-hidden="true" />
        </Button>
      {/if}
    {/if}

    </div>

    <!-- Disposition : liste (défaut) ou grille de vignettes -->
    <div class="layout-switch" role="group" aria-label="Disposition de la file">
      <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon" aria-pressed={!grid} title={withShortcut("Liste", "queue-toggle-layout")} aria-label="Afficher en liste" onclick={() => queueLayout.set("list")}><List class="ico" aria-hidden="true" /></Button>
      <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon" aria-pressed={grid} title={withShortcut("Grille", "queue-toggle-layout")} aria-label="Afficher en grille" onclick={() => queueLayout.set("grid")}><LayoutGrid class="ico" aria-hidden="true" /></Button>
      {#if !grid}
        <!-- Disposition de la liste : une ligne (32 px, nom seul) ou deux lignes (nom et détails). Même réglage que
             Paramètres › Apparence, mis à portée de main : il dépend du lot en cours (5 fichiers ou 80). -->
        <Popover positioning={{ placement: "bottom-end" }}>
          <Popover.Trigger class="btn btn-ghost btn-sm bar-btn bar-btn--caret" title="Disposition de la liste" aria-label="Disposition de la liste">
            <ChevronDown class="ico-sm" aria-hidden="true" />
          </Popover.Trigger>
          <Portal>
            <Popover.Positioner>
              <Popover.Content class="facet-popover">
                <div class="facet-group">
                  <p class="facet-title">Lignes</p>
                  <Segmented label="Lignes de la liste" options={LIST_LINES_OPTIONS} value={appearance.listLines} onchange={(v: ListLines) => appearance.setListLines(v)} />
                </div>
                <div class="facet-group">
                  <p class="facet-title">Miniature</p>
                  <Segmented label="Miniature dans la liste" options={LIST_THUMB_OPTIONS} value={queueLayout.display.listThumb} onchange={(v: ListThumb) => queueLayout.setDisplay({ listThumb: v })} />
                </div>
                <div class="facet-foot">
                  <Button variant="ghost" size="sm" class="facet-clear" onclick={openDisplaySettings}>Plus d'options d'affichage…</Button>
                </div>
              </Popover.Content>
            </Popover.Positioner>
          </Portal>
        </Popover>
      {:else}
        <!-- Disposition de la grille : cartes (image à gauche) ou vignettes (image au-dessus), et taille des cellules. -->
        <Popover positioning={{ placement: "bottom-end" }}>
          <Popover.Trigger class="btn btn-ghost btn-sm bar-btn bar-btn--caret" title="Disposition de la grille" aria-label="Disposition de la grille">
            <ChevronDown class="ico-sm" aria-hidden="true" />
          </Popover.Trigger>
          <Portal>
            <Popover.Positioner>
              <Popover.Content class="facet-popover">
                <div class="facet-group">
                  <p class="facet-title">Disposition</p>
                  <Segmented label="Disposition de la grille" options={GRID_STYLE_OPTIONS} value={queueLayout.gridStyle} onchange={(v: GridStyle) => queueLayout.setGridStyle(v)} />
                </div>
                <div class="facet-group">
                  <p class="facet-title">Éléments par ligne</p>
                  <GridSizeControls part="cols" />
                </div>
                <div class="facet-group">
                  <p class="facet-title">Taille des éléments</p>
                  <GridSizeControls part="scale" />
                </div>
                <div class="facet-group">
                  <p class="facet-title">Image</p>
                  <Segmented label="Image de la grille" options={TILE_IMAGE_OPTIONS} value={queueLayout.display.tileImage} onchange={(v: TileImage) => queueLayout.setDisplay({ tileImage: v })} />
                </div>
                <div class="facet-group">
                  <p class="facet-title">Espacement</p>
                  <Segmented label="Espacement de la grille" options={GRID_GAP_OPTIONS} value={queueLayout.display.gridGap} onchange={(v: GridGap) => queueLayout.setDisplay({ gridGap: v })} />
                </div>
                <div class="facet-foot">
                  <Button variant="ghost" size="sm" class="facet-clear" onclick={openDisplaySettings}>Plus d'options d'affichage…</Button>
                </div>
              </Popover.Content>
            </Popover.Positioner>
          </Portal>
        </Popover>
      {/if}
    </div>

    <div class="bar-dim" inert={encoder.files.length === 0}>
    <!-- Menus Trier / Grouper : même Popover que « Filtres » -->
    <Popover positioning={{ placement: "bottom-start" }}>
      <Popover.Trigger class="btn btn-ghost btn-sm bar-btn {sort.key ? 'btn--on' : ''}" title="Trier la liste">
        <ArrowUpDown class="ico" aria-hidden="true" />
        <span>Trier : {sortTriggerLabel}</span>
        {#if sort.key}
          {#if sort.dir === "asc"}<ArrowUp class="ico-sm" aria-hidden="true" />{:else}<ArrowDown class="ico-sm" aria-hidden="true" />{/if}
        {/if}
      </Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content class="facet-popover">
            <div class="facet-group">
              <p class="facet-title">Trier par</p>
              <Segmented label="Trier par" options={SORT_OPTIONS} value={sortChoice} onchange={applySortChoice} />
            </div>
            <div class="facet-group">
              <p class="facet-title">Sens</p>
              <Button size="sm" disabled={!sort.key} onclick={toggleSortDir}
                aria-label={sort.dir === "asc" ? "Croissant : passer en décroissant" : "Décroissant : passer en croissant"}>
                {#if sort.dir === "asc"}<ArrowUp class="ico-sm" aria-hidden="true" /> Croissant{:else}<ArrowDown class="ico-sm" aria-hidden="true" /> Décroissant{/if}
              </Button>
            </div>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover>

    <Popover positioning={{ placement: "bottom-start" }}>
      <Popover.Trigger class="btn btn-ghost btn-sm bar-btn {groupByPref !== 'none' ? 'btn--on' : ''}" title="Grouper la liste">
        <Layers class="ico" aria-hidden="true" />
        <span>Grouper : {groupTriggerLabel}</span>
      </Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content class="facet-popover">
            <div class="facet-group">
              <p class="facet-title">Grouper par</p>
              <Segmented label="Grouper par" options={GROUP_OPTIONS} value={groupByPref} onchange={setGroupBy} />
            </div>
            {#if groupByPref !== "none" && !grouped}
              <p class="facet-note">Aucune série ni saison détectée : la liste reste à plat.</p>
            {:else if grouped}
              <p class="facet-note">Le glisser-déposer est désactivé quand la liste est groupée.</p>
            {/if}
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover>

    {#if grouped}
      <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon" disabled={allCollapsed} title={withShortcut("Tout replier", "queue-collapse-all")} aria-label="Replier tous les groupes" onclick={oncollapseall}><ChevronsDownUp class="ico" aria-hidden="true" /></Button>
      <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon" disabled={noneCollapsed} title={withShortcut("Tout déplier", "queue-expand-all")} aria-label="Déplier tous les groupes" onclick={onexpandall}><ChevronsUpDown class="ico" aria-hidden="true" /></Button>
    {/if}

    {#if filters.text || filters.status !== "all" || filters.facetActive}
      <span class="tabular-nums text-meta text-subtext">
        {filteredCount}/{encoder.files.length}
      </span>
    {/if}

    </div>

    <!-- Spacer -->
    <div class="flex-1"></div>

    <div class="bar-dim" inert={encoder.files.length === 0}>
    <!-- Recherche -->
    <SearchField
      class="ft-search"
      size="sm"
      hotkey
      bind:el={searchInput}
      bind:value={filters.text}
      onkeydown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        searchInput?.blur();
      }}
      placeholder="Rechercher…"
      label="Rechercher dans la liste"
    />


    </div>
  {/if}

    <!-- Autres actions du lot (ex-menu Fichier) -->
    <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon" aria-label="Autres actions" title="Autres actions" aria-haspopup="menu" aria-expanded={barMenu?.id === "more"}
      onclick={(e) => openBarMenu("more", e)}>
      <Ellipsis class="ico" aria-hidden="true" />
    </Button>
    <!-- Inspecteur replié (choix de l'utilisateur) : ce bouton le rouvre. Fenêtre trop étroite : rien. -->
    {#if !inspectorPanel.shown && inspectorPanel.roomy}
      <div class="bar-sep" aria-hidden="true"></div>
      <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon bar-keep" title={withShortcut("Afficher l'inspecteur", "toggle-inspector")}
        aria-label="Afficher l'inspecteur" onclick={() => inspectorPanel.set(false)}>
        <PanelRightOpen class="ico" aria-hidden="true" />
      </Button>
    {/if}
</div>

{#if barMenu?.id === "more"}
  <Menu x={barMenu.x} y={barMenu.y} anchor="element" alignEnd label="Autres actions" bind:sub={barSub} flyLabel="Titre dans les lignes"
    onclose={() => { barMenu = null; barSub = null; }}>
    <MenuItem disabled={encoder.encoding} hint={shortcutLabel("extract-subs") ?? undefined} onclick={() => runShortcut("extract-subs")}>Extraire les sous-titres…</MenuItem>
    <MenuItem disabled={encoder.encoding || renameReady.length === 0}
      title="Donne aux sources (sélection, sinon tous les fichiers prêts) leur nom de sortie, sur place : aucune copie, aucun encodage"
      onclick={() => { barMenu = null; renameOnly.open(renameReady); }}>Renommer les sources sans encoder{renameReady.length > 0 ? ` (${renameReady.length})` : ""}…</MenuItem>
    <MenuItem disabled={encoder.encoding || failedCount === 0} onclick={() => { barMenu = null; void encoder.retryFailed(); }}>Réessayer{failedCount > 0 ? ` (${retryNoun(retryCounts(encoder.files))})` : " les échecs"}</MenuItem>
    <MenuSeparator />
    <MenuItem disabled={doneCount === 0} onclick={() => { barMenu = null; encoder.clearDone(); }}>Retirer les terminés{doneCount > 0 ? ` (${doneCount})` : ""}</MenuItem>
    <MenuItem disabled={encoder.files.length === 0 || encoder.encoding} title="Retirer tous les fichiers de la liste (Ctrl+Z pour annuler)" onclick={() => { barMenu = null; void onclear(); }}>Vider la liste</MenuItem>
    <MenuSeparator />
    <!-- Affichage : titre dans les lignes (liste et grille). Le nom écrit sur le disque n'en dépend pas. -->
    <MenuItem sub="row-title" expanded={barSub === "row-title"} value={ROW_TITLE_OPTIONS.find((o) => o.id === queueLayout.rowTitle)?.label}
      title="Ce que montre chaque ligne : le nom sur le disque ne change pas" onclick={() => (barSub = "row-title")}>Titre dans les lignes</MenuItem>
    {#snippet fly()}
      {#each ROW_TITLE_OPTIONS as o (o.id)}
        <MenuItem checked={queueLayout.rowTitle === o.id} hint={o.hint} onclick={() => { queueLayout.setRowTitle(o.id); barMenu = null; barSub = null; }}>{o.label}</MenuItem>
      {/each}
    {/snippet}
  </Menu>
{/if}

<style>
  /* ── Barre au-dessus de la liste ── */
  /* Liste vide : barre visible (squelette) mais grisée ; `inert` côté balise la rend non interactive. */
  /* Groupes de contrôles sans objet quand la liste est vide : transparents pour la mise en page (display: contents),
     estompés et inertes (attribut `inert`) tant qu'il n'y a aucun fichier. */
  .bar-dim { display: contents; }
  /* File vide (maquette L1-01) : seuls le titre et « Aucun fichier » restent, plus les boutons qui rouvrent la colonne de
     vues et l'inspecteur ; filtres, tri, recherche, Liste / Grille et « ⋯ » n'ont pas d'objet. */
  .table-bar--empty > :global(:not(.bar-title, .bar-meta, .bar-keep, .flex-1)) { display: none; }
  .table-bar {
    display: flex; align-items: center; flex-wrap: wrap; flex-shrink: 0; gap: var(--sp-4);
    /* Marge verticale réduite (2 px) : contrôle 32 + 2 × 2 + filet 1 = 37 ≤ 40, la barre garde exactement --bar-h
       (avec 4 px, elle montait à 41 px et son filet passait 1 px sous ceux des Vues et de l'inspecteur). */
    box-sizing: border-box;
    padding: var(--sp-1) var(--sp-5);
    min-height: var(--bar-h);  /* même hauteur que l'en-tête du fichier actif (inspecteur) : les filets se prolongent de part et d'autre de la poignée */
    background: var(--bar-bg);
    border-bottom: 1px solid var(--color-border);
  }
  .bar-sep { width: 1px; height: var(--sp-6); flex-shrink: 0; background: var(--color-border); }
  .bar-title { margin: 0; flex-shrink: 0; font-family: var(--font-display); font-size: var(--fs-md); font-weight: 600; color: var(--color-text); white-space: nowrap; }
  .bar-meta { flex-shrink: 0; margin-right: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; font-variant-numeric: tabular-nums; }

  /* ── Contrôles de la barre : UNE recette ──
     <Button variant="ghost" size="sm"> (ou un déclencheur de Popover habillé des mêmes classes .btn) : texte atténué au repos,
     clair au survol, voile neutre à l'état actif (.btn[aria-pressed] / .btn--on, app.css). Ni bordure ni accent : l'accent reste
     au focus clavier, à la sélection de lignes et à l'action principale (Encoder). */
  .table-bar :global(.bar-btn) { flex-shrink: 0; gap: var(--sp-2); padding: 0 var(--sp-3); font-weight: 400; color: var(--color-subtext); }
  .table-bar :global(.bar-btn:hover:not(:disabled)),
  .table-bar :global(.bar-btn:is([aria-pressed="true"], .btn--on)) { color: var(--color-text); }
  .table-bar :global(.bar-btn[data-state="open"]) { background-color: var(--pressed-veil); color: var(--color-text); }
  /* « Vider » : seule l'intention destructive se signale au survol, par la couleur du texte (la bordure ne bouge pas). */
  .bar-count { font-variant-numeric: tabular-nums; }
  .table-bar :global(.bar-btn--icon) { padding: 0 var(--sp-2); }
  /* Flèche du choix de disposition, collée au bouton Grille. */
  .table-bar :global(.bar-btn--caret) { padding: 0 var(--sp-1); }
  /* Filtre actif retirable : même bouton à l'état actif, libellé tronqué. */
  .table-bar :global(.facet-chip) { max-width: 160px; }
  .facet-chip-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* Recherche. */
  .bar-dim :global(.ft-search) { flex: 0 1 200px; min-width: 120px; }

  :global(.facet-popover) {
    /* Gabarit des volets (<Flyout>) : marges --sp-5, coins --r-card. */
    display: flex; flex-direction: column; gap: var(--sp-4); min-width: 240px; max-width: 340px; max-height: 70vh; overflow-y: auto;
    padding: var(--sp-5); border-radius: var(--r-card); border: 1px solid var(--color-border);
    background: var(--color-layer-3); box-shadow: var(--sh-popover); z-index: 60;
  }
  /* Titre de groupe du popover : casse normale, comme un en-tête de colonne. */
  .facet-title { margin: 0 0 var(--sp-3); font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  .facet-options { display: flex; flex-wrap: wrap; gap: var(--sp-1); }
  /* Options : mêmes boutons que la barre (rendu en portail, donc hors de .table-bar). */
  :global(.facet-popover .btn.facet-opt) { max-width: 100%; gap: var(--sp-2); padding: 0 var(--sp-3); font-weight: 400; color: var(--color-subtext); }
  :global(.facet-popover .btn.facet-opt:hover),
  :global(.facet-popover .btn.facet-opt.btn--on) { color: var(--color-text); }
  .facet-opt-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .facet-note { margin: 0; max-width: 260px; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .facet-foot { display: flex; justify-content: flex-end; padding-top: var(--sp-4); border-top: 1px solid var(--color-border); }
  :global(.facet-popover .btn.facet-clear) { font-weight: 400; color: var(--color-subtext); }
  :global(.facet-popover .btn.facet-clear:hover) { color: var(--color-text); }
  .layout-switch { display: inline-flex; align-items: center; gap: var(--sp-1); flex-shrink: 0; }
  /* Barre de sélection (mode sélection actif) : teinte de sélection des lignes, mêmes boutons que la barre (.bar-btn). */
  .table-bar.table-bar--sel { background: var(--row-selected); }
  .sel-hidden { padding: 0 var(--sp-2); font-size: var(--fs-xs); white-space: nowrap; color: var(--color-subtext); }
</style>
