<!--
  QueueBar — tête de la file (FileTable), sur toute la largeur de l'espace de travail (au-dessus des œuvres, de la liste et
  de l'inspecteur) : état de la file en clair (queueHead), recherche, Ajouter et « ⋯ » ; dessous, une ligne d'onglets (les
  états, avec leur compteur) et les outils d'affichage (filtres, tri, groupement, disposition). En mode sélection, la ligne
  d'onglets devient la barre de sélection. Filtres partagés avec la file (`QueueFilters`) ; les filtres actifs, retirables,
  sont au-dessus de la liste (QueueChips). File vide : seul l'en-tête reste.
-->
<script lang="ts">
  import { renameOnly } from "#lib/stores/app/renameOnly.svelte";
  import { Button, FoldAllButton, Segmented, Menu, MenuItem, MenuSeparator, SearchField, Tabs } from "#components/base";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import { queueHead } from "#lib/fileTable/queueHead";
  import { statusViews } from "#lib/fileTable/queueViewsModel";
  import { useBatchEstimate } from "#lib/stores/encoding/useBatchEstimate.svelte";
  import { fileSettingsUi } from "#lib/stores/encoding/fileSettingsUi.svelte";
  import { workChooser } from "#lib/inspector/workChooser.svelte";
  import { refreshableFiles } from "#lib/inspector/detectionView";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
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
  import ShowInspectorButton from "#components/inspector/ShowInspectorButton.svelte";
  import { Popover, Portal } from "@skeletonlabs/skeleton-svelte";
  import { Captions, Check, ListFilter, Search, ListVideo, ArrowUpDown, ArrowUp, ArrowDown, Layers, ChevronDown, PanelLeftOpen, Ellipsis, List, LayoutGrid, Plus, SlidersHorizontal, Trash2 } from "@lucide/svelte";
  import { FACET_ALL, PRESET_GLOBAL, type GroupBy, type StatusCounts, type StatusFilter, computeFacets } from "#lib/fileTable/sortFilter";
  import { formatSize } from "#lib/utils";
  import type { AppFile } from "#lib/stores/types";
  import { SORT_KEY_LABELS } from "#lib/fileTable/columns";
  import { codecLabel, resolutionLabel, type FacetKey, type QueueFilters } from "#lib/fileTable/queueFilters.svelte";
  import { GRID_STYLE_OPTIONS, GROUP_OPTIONS, LIST_LINES_OPTIONS, SORT_OPTIONS, applySortChoice, sortChoiceOf } from "#lib/fileTable/queueBarOptions";

  type Props = {
    filters: QueueFilters;
    /** Valeurs présentes dans la liste (codec, résolution, préréglage). */
    facets: ReturnType<typeof computeFacets>;
    presetOptionLabel: (id: string) => string;
    statusCounts: StatusCounts;
    /** Une œuvre est affichée seule : le groupement n'a plus d'objet. */
    solo: boolean;
    grouped: boolean;
    allCollapsed: boolean;
    oncollapseall: () => void;
    onexpandall: () => void;
    selMode: boolean;
    selCount: number;
    /** Fichiers sélectionnés. */
    selFiles: AppFile[];
    selSizeMb: number;
    selHidden: number;
    onselectall: () => void;
    onclearselection: () => void;
    onexitselection: () => void;
    onremove: (paths: string[]) => void;
    /** « Vider la liste » (avec confirmation). */
    onclear: () => Promise<void> | void;
    /** Fichiers que « Renommer sans encoder » traiterait. */
    renameReady: string[];
  };
  let {
    filters, facets, presetOptionLabel, statusCounts, solo, grouped, allCollapsed, oncollapseall, onexpandall,
    selMode, selCount, selFiles, selSizeMb, selHidden, onselectall, onclearselection, onexitselection, onremove, onclear, renameReady,
  }: Props = $props();

  const grid = $derived(queueLayout.value === "grid");
  const sort = $derived(tableView.sort);
  const groupByPref = $derived(tableView.groupBy);
  const sortChoice = $derived(sortChoiceOf(sort.key));
  const sortTriggerLabel = $derived(sort.key ? (SORT_KEY_LABELS[sort.key] ?? "Ordre d'ajout") : "Ordre d'ajout");
  const groupTriggerLabel = $derived(groupByPref === "none" ? "Sans groupe" : `Par ${(GROUP_OPTIONS.find((o) => o.id === groupByPref)?.label ?? "").toLowerCase()}`);
  function toggleSortDir() {
    if (sort.key) tableView.sort = { key: sort.key, dir: sort.dir === "asc" ? "desc" : "asc" };
  }
  function setGroupBy(g: GroupBy) { tableView.groupBy = g; }

  const totalSizeMb = $derived(encoder.files.reduce((n, f) => n + (f.size_mb || 0), 0));
  const failedCount = $derived(encoder.files.filter(isRetryable).length);
  const doneCount = $derived(donePaths(encoder.files).length);
  let searchInput = $state<HTMLInputElement | null>(null);

  // ── En-tête : ce qui est prêt, ce que le lot fera gagner, ce qui demande un regard ──
  const estimate = useBatchEstimate(() => encoder.files);
  const head = $derived(queueHead({
    counts: statusCounts,
    analysing: Math.max(encoder.files.filter((f) => f.status === "analysing" || f.status === "pending").length, encoder.files.length === 0 && encoder.analysis.active ? 1 : 0),
    totalMb: totalSizeMb, estimate: estimate.raw, timeLabel: estimate.view?.timeLabel ?? null,
  }));
  const HEAD_COLOR = { neutral: "var(--color-subtext2)", accent: "var(--color-accent)", success: "var(--color-success)", warning: "var(--color-warning)", danger: "var(--color-danger)" } as const;

  // ── Onglets : les filtres d'état, avec leur compteur (un état vide est masqué) ──
  const TABS_PREFIX = "queue-status";
  const tabs = $derived(statusViews(statusCounts, filters.status).map((v) => ({ id: v.key, label: v.label, count: v.count })));

  // ── Sélection : réglages communs et retrait ──
  const settingsBlocked = $derived(selFiles.length === 0 ? "Aucun fichier sélectionné" : fileSettingsUi.blockedReason(selFiles));
  // ── Choix de l'œuvre : mêmes fichiers et mêmes garde-fous que le menu du clic droit ──
  const choosable = $derived(refreshableFiles(selFiles, encoder.canSetContentKind).filter((f) => !encoder.isKindRefreshing(f.path)));
  const chooseBlocked = $derived(
    selFiles.length === 0 ? "Aucun fichier sélectionné" : encoder.encoding ? "Indisponible pendant un encodage"
      : choosable.length === 0 ? "Aucun fichier modifiable (en file, terminé, ou recherche en cours)"
      : !detectionSettings.hasKey ? "Il faut une clé API TMDB (Paramètres › Détection)"
      : null,
  );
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
    void windows.open({ id: "settings-appearance", anchor: "Contenu de la file" });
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

{#snippet headMark()}<ListVideo class="ico" />{/snippet}
{#snippet headActions()}
  {#if encoder.files.length > 0}
    <SearchField
      class="ft-search"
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
    <Button variant="secondary" disabled={encoder.encoding} title={withShortcut("Ajouter des fichiers", "add-files")} onclick={() => runShortcut("add-files")}>
      <Plus class="ico" aria-hidden="true" />Ajouter
    </Button>
    <!-- Autres actions du lot (ex-menu Fichier) -->
    <Button variant="ghost" class="q-more" aria-label="Autres actions" title="Autres actions" aria-haspopup="menu" aria-expanded={barMenu?.id === "more"}
      onclick={(e) => openBarMenu("more", e)}>
      <Ellipsis class="ico" aria-hidden="true" />
    </Button>
  {/if}
{/snippet}

<header class="q-head" aria-label="File d'attente">
  <ServiceHeader title={head.title} detail={head.detail} color={HEAD_COLOR[head.tone]} mark={headMark} actions={headActions} />
  {#if encoder.files.length === 0}
    <div class="q-line" aria-hidden="true"></div>
  {:else if selMode}
    <!-- Barre de sélection : remplace les onglets tant que le mode sélection est actif. -->
    <div class="q-bar q-bar--sel" role="toolbar" aria-label="Sélection">
      <strong class="sel-title" aria-live="polite">{selCount === 0 ? "Aucun fichier sélectionné" : `${selCount} fichier${selCount > 1 ? "s" : ""} sélectionné${selCount > 1 ? "s" : ""}`}</strong>
      {#if selCount > 0}<span class="sel-meta">{formatSize(selSizeMb)}</span>{/if}
      {#if selHidden > 0}
        <span class="sel-meta" title="La sélection inclut les fichiers des groupes repliés (Ctrl+A, Tout…)">dont {selHidden} dans des groupes repliés</span>
      {/if}
      <div class="q-tools">
        <Button variant="ghost" size="sm" class="bar-btn" onclick={onselectall} title={withShortcut("Tout sélectionner", "select-all")}>Tout</Button>
        <Button variant="ghost" size="sm" class="bar-btn" onclick={onclearselection} disabled={selCount === 0} title={withShortcut("Tout désélectionner", "deselect-all")}>Aucun</Button>
        <span class="bar-sep" aria-hidden="true"></span>
        <Button variant="ghost" size="sm" class="bar-btn" disabled={encoder.encoding || selCount === 0} title={withShortcut("Extraire les sous-titres", "extract-subs")} onclick={() => runShortcut("extract-subs")}><Captions class="ico" aria-hidden="true" /><span class="q-lbl">Extraire les sous-titres…</span></Button>
        <Button variant="ghost" size="sm" class="bar-btn" disabled={!!chooseBlocked} title={chooseBlocked ?? "Choisir l'œuvre de ces fichiers sur TMDB ; rien ne change avant votre validation"} onclick={() => workChooser.open(choosable)}><Search class="ico" aria-hidden="true" /><span class="q-lbl">Choisir l'œuvre…</span></Button>
        <Button variant="ghost" size="sm" class="bar-btn" disabled={!!settingsBlocked} title={settingsBlocked ?? "Réglages d'encodage de ces fichiers"} onclick={() => fileSettingsUi.open(selFiles)}><SlidersHorizontal class="ico" aria-hidden="true" /><span class="q-lbl">Réglages…</span></Button>
        <Button variant="ghost" size="sm" class="bar-btn" disabled={encoder.encoding || selCount === 0} title={withShortcut("Retirer de la file", "delete-selected")} onclick={() => onremove(selFiles.map((f) => f.path))}><Trash2 class="ico" aria-hidden="true" /><span class="q-lbl">Retirer de la file</span></Button>
        <Button variant="secondary" size="sm" title="Quitter la sélection (Échap)" onclick={onexitselection}>Terminer</Button>
        <ShowInspectorButton class="bar-btn bar-btn--icon" />
      </div>
    </div>
  {:else}
    <div class="q-bar">
      <!-- Colonne des œuvres repliée (choix de l'utilisateur) : ce bouton la rouvre. Fenêtre trop étroite : rien. -->
      {#if !queueViews.shown && queueViews.roomy}
        <Button variant="ghost" size="sm" class="bar-btn bar-btn--icon" title={withShortcut("Afficher les œuvres", "toggle-views")} aria-label="Afficher les œuvres" onclick={() => queueViews.set(false)}>
          <PanelLeftOpen class="ico" aria-hidden="true" />
        </Button>
      {/if}
      <Tabs label="Filtrer par état" idPrefix={TABS_PREFIX} {tabs} activeId={filters.status} onChange={(id) => (filters.status = id as StatusFilter)} />
      <div class="q-tools">
        <!-- Filtres codec / résolution / préréglage : un seul menu, valeurs présentes dans la liste -->
        {#if facetGroups.length > 0}
          <Popover positioning={{ placement: "bottom-start" }}>
            <Popover.Trigger class="btn btn-ghost btn-sm bar-btn {filters.facetCount > 0 ? 'btn--on' : ''}" title="Filtrer par codec, résolution ou préréglage" aria-label="Filtres">
              <ListFilter class="ico" aria-hidden="true" />
              <span class="q-lbl">Filtres</span>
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
        {/if}
        <Popover positioning={{ placement: "bottom-start" }}>
          <Popover.Trigger class="btn btn-ghost btn-sm bar-btn {sort.key ? 'btn--on' : ''}" title="Trier la liste : {sortTriggerLabel}">
            <ArrowUpDown class="ico" aria-hidden="true" />
            <span class="q-lbl">{sortTriggerLabel}</span>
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
        {#if !solo}
          <Popover positioning={{ placement: "bottom-start" }}>
            <Popover.Trigger class="btn btn-ghost btn-sm bar-btn " title="Grouper la liste : {groupTriggerLabel}">
              <Layers class="ico" aria-hidden="true" />
              <span class="q-lbl">{groupTriggerLabel}</span>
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
        {/if}
        {#if grouped}
          <FoldAllButton class="bar-btn bar-btn--icon" anyOpen={!allCollapsed} oncollapse={oncollapseall} onexpand={onexpandall}
            collapseTitle={withShortcut("Tout replier", "queue-collapse-all")} expandTitle={withShortcut("Tout déplier", "queue-expand-all")} />
        {/if}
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
        <!-- Inspecteur replié (choix de l'utilisateur) : ce bouton le rouvre. Fenêtre trop étroite : rien. -->
        <ShowInspectorButton class="bar-btn bar-btn--icon" />
      </div>
    </div>
  {/if}
</header>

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
  .q-head { flex: none; min-width: 0; }
  .q-head :global(.svh) { padding-block: var(--sp-4); }
  .q-head :global(.ft-search) { flex: 0 1 260px; min-width: 140px; }
  .q-head :global(.btn.q-more) { padding: 0 var(--sp-4); }
  .q-line { height: 1px; background: var(--color-border); }

  /* ── Ligne d'onglets : même recette que les pages de réglages (ServicePage) ── */
  .q-bar {
    display: flex; align-items: center; gap: var(--sp-2); box-sizing: border-box; min-height: calc(var(--ctl-h-lg) + 1px);
    padding: 0 var(--sp-6); background: var(--color-layer-1); border-bottom: 1px solid var(--color-border);
  }
  .q-bar :global(.tabs) { flex: 0 1 auto; border-bottom: 0; }
  .q-bar :global(.tab) { height: var(--ctl-h-lg); font-size: var(--fs-body-lg); }
  .q-tools { flex: none; display: flex; align-items: center; gap: var(--sp-2); margin-left: auto; }
  /* Sélection en cours : teinte de sélection des lignes, mêmes boutons. */
  .q-bar--sel { gap: var(--sp-4); background-image: linear-gradient(var(--row-selected), var(--row-selected)); padding-left: var(--sp-7); }
  .sel-title { flex: none; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); white-space: nowrap; }
  .sel-meta { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: var(--fs-xs); white-space: nowrap; color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .bar-sep { width: 1px; height: var(--sp-6); flex-shrink: 0; background: var(--color-border); }

  /* ── Outils : UNE recette ──
     <Button variant="ghost" size="sm"> (ou un déclencheur de Popover habillé des mêmes classes .btn) : texte atténué au repos,
     clair au survol, voile neutre à l'état actif (.btn[aria-pressed] / .btn--on, app.css). */
  .q-bar :global(.bar-btn) { flex-shrink: 0; gap: var(--sp-3); height: var(--ctl-h-md); padding: 0 var(--sp-4); font-weight: 400; color: var(--color-subtext); }
  .q-bar :global(.bar-btn:hover:not(:disabled)),
  .q-bar :global(.bar-btn:is([aria-pressed="true"], .btn--on)) { color: var(--color-text); }
  .q-bar :global(.bar-btn[data-state="open"]) { background-color: var(--pressed-veil); color: var(--color-text); }
  .bar-count { font-variant-numeric: tabular-nums; }
  /* Flèche du choix de disposition, collée au bouton Grille. */
  .q-bar :global(.bar-btn--caret) { padding: 0 var(--sp-1); }
  /* Fenêtre étroite : les outils gardent leur icône, le libellé reste dans l'infobulle. */
  @media (width < 1320px) { .q-tools :global(.bar-btn > .q-lbl) { display: none; } }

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
</style>
