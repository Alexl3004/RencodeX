<!--
  QueueViews — colonne de vues de la file d'attente (direction « Studio », --views-w), entre le rail et la file.
    Vues : les filtres de statut de la file (ex-boutons de la barre d'outils), compteur et pastille de couleur d'état.
           Écrit `tableView.filters.status`, que FileTable lit : une seule source pour le filtre.
    Œuvres : séries détectées dans les noms, puis les films. Un clic n'affiche QUE cette œuvre dans la file
             (`tableView.work`, lu par FileTable) et la fait apparaître (`queue:reveal-series` / `queue:reveal-movie`) ;
             un second clic sur la même œuvre, ou « Tous les fichiers », rend la vue complète.
             Compteur « terminés / total » et pastille d'état (en cours, erreur, terminée) ; l'œuvre du fichier focalisé
             est mise en évidence. Clic droit / Maj+F10 : menu de l'œuvre (évènement `queue:work-menu`, rendu par
             FileTable avec ses actions de groupe). Clavier : un seul arrêt de tabulation, ↑ ↓ Début Fin, Entrée.
             Survol : infobulle de l'œuvre (affiche, type, année, saisons, taille, avancement).
    Résumé : volume, durée, définitions et codecs des sources de la file (lecture seule).
    Pied : dossier de sortie (Ctrl+clic l'ouvre dans l'Explorateur).
  Repliable (en-tête, ou barre de la file) ; repliée d'office sur une fenêtre étroite (voir queueViews).
-->
<script lang="ts">
  import { withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { PanelLeftClose, Folder } from "@lucide/svelte";
  import { Button, FolderLink } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { settingsConfig } from "#lib/stores/app/settingsConfig.svelte";
  import { tableView } from "#lib/fileTable/tableView.store.svelte";
  import { computePendingPaths, computeStatusCounts, type StatusFilter } from "#lib/fileTable/sortFilter";
  import {
    filesOfWork, statusViews, workKeyOf, workProgress, workSummary, workViews, type WorkView,
  } from "#lib/fileTable/queueViewsModel";
  import WorkPoster from "#components/WorkPoster.svelte";
  import { menuPoint } from "#components/menus/menuPoint";
  import { queueViews } from "#lib/stores/app/queueViews.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { queueSummary } from "#lib/fileTable/queueSummary";

  const pending = $derived(
    encoder.encoding ? computePendingPaths(encoder.files, encoder.progress?.file_index ?? -1) : new Set<string>(),
  );
  const active = $derived(tableView.filters.status);
  const views = $derived(statusViews(computeStatusCounts(encoder.files, pending), active));
  const works = $derived(
    workViews(encoder.files).map((w) => {
      const files = filesOfWork(encoder.files, w);
      return { w, files, progress: workProgress(files, pending) };
    }),
  );

  const summary = $derived(queueSummary(encoder.files));

  /** Œuvre du fichier focalisé (curseur de la file / inspecteur). */
  const currentKey = $derived.by(() => {
    const p = inspector.focusedPath;
    const f = p ? encoder.files.find((x) => x.path === p) : undefined;
    return f ? workKeyOf(f) : null;
  });

  function setStatus(key: StatusFilter) {
    tableView.filters = { ...tableView.filters, status: key };
    if (key === "all") tableView.work = null; // « Tous les fichiers » : vue complète, œuvre isolée comprise
  }
  /** Œuvre isolée (filtre de la file) : c'est elle qui est en évidence ; sinon l'œuvre du fichier focalisé. */
  const isolated = $derived(tableView.work);
  const onKey = $derived(isolated ?? currentKey);
  /** « Tous les fichiers » n'est plus « actif » quand une œuvre est isolée : la file n'affiche pas tout. */
  const statusOn = (key: StatusFilter) => active === key && !(key === "all" && isolated);
  /** Clic : isole l'œuvre (un second clic rend la vue complète), puis fait défiler la file jusqu'à elle. */
  function pickWork(w: WorkView) {
    tableView.toggleWork(w.key);
    if (tableView.work) reveal(w);
  }
  function reveal(w: WorkView) {
    if (w.kind === "series") window.dispatchEvent(new CustomEvent("queue:reveal-series", { detail: w.norm }));
    else window.dispatchEvent(new CustomEvent("queue:reveal-movie", { detail: w.path }));
  }

  // ── Clavier : un seul arrêt de tabulation (l'œuvre « active »), ↑ ↓ Début Fin pour se déplacer ──
  let listEl = $state<HTMLDivElement | null>(null);
  let rovingKey = $state<string | null>(null);
  const tabKey = $derived(
    works.some((x) => x.w.key === rovingKey)
      ? rovingKey
      : works.some((x) => x.w.key === currentKey) ? currentKey : (works[0]?.w.key ?? null),
  );
  function focusWork(key: string) {
    rovingKey = key;
    listEl?.querySelector<HTMLElement>(`[data-work-key="${CSS.escape(key)}"]`)?.focus();
  }
  function onListKey(e: KeyboardEvent) {
    if (works.length === 0) return;
    const i = works.findIndex((x) => x.w.key === tabKey);
    let next = -1;
    if (e.key === "ArrowDown") next = Math.min(works.length - 1, i + 1);
    else if (e.key === "ArrowUp") next = Math.max(0, i - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = works.length - 1;
    if (next < 0) return;
    // La file écoute aussi ↑ ↓ Début Fin sur `window` (curseur de fichier) : ces touches sont pour la liste des œuvres.
    e.preventDefault();
    e.stopPropagation();
    hideTip();
    focusWork(works[next].w.key);
  }

  // ── Clic droit / Maj+F10 : menu de l'œuvre, rendu par FileTable (mêmes actions que l'en-tête de groupe) ──
  function openMenu(e: MouseEvent, w: WorkView) {
    e.preventDefault();
    hideTip();
    rovingKey = w.key;
    window.dispatchEvent(new CustomEvent("queue:work-menu", { detail: { ...menuPoint(e), work: w } }));
  }

  // ── Infobulle de l'œuvre (survol à la souris) ──
  const TIP_DELAY = 450;
  const TIP_GAP = 8;
  let tip = $state<{ key: string; x: number; y: number } | null>(null);
  let tipEl = $state<HTMLDivElement | null>(null);
  let tipTimer: ReturnType<typeof setTimeout> | undefined;
  const tipWork = $derived(tip ? works.find((x) => x.w.key === tip?.key) : undefined);
  const tipSummary = $derived(tipWork ? workSummary(tipWork.w, tipWork.files, pending) : null);
  function armTip(e: PointerEvent, key: string) {
    if (e.pointerType !== "mouse") return;
    clearTimeout(tipTimer);
    const el = e.currentTarget as HTMLElement;
    // Une infobulle déjà ouverte suit la souris sans nouveau délai (on balaie la liste).
    tipTimer = setTimeout(() => {
      const r = el.getBoundingClientRect();
      tip = { key, x: r.right + TIP_GAP, y: r.top };
    }, tip ? 0 : TIP_DELAY);
  }
  function hideTip() {
    clearTimeout(tipTimer);
    tip = null;
  }
  // Bornée au bas de la fenêtre une fois mesurée.
  $effect(() => {
    if (!tip || !tipEl) return;
    const max = window.innerHeight - tipEl.offsetHeight - TIP_GAP;
    if (tip.y > max) tip = { ...tip, y: Math.max(TIP_GAP, max) };
  });
  $effect(() => () => clearTimeout(tipTimer));

  const countLabel = (p: { done: number; total: number }) =>
    p.done > 0 ? `${p.done} terminé${p.done > 1 ? "s" : ""} sur ${p.total}` : `${p.total} fichier${p.total > 1 ? "s" : ""}`;
</script>

<nav class="views" aria-label="Vues de la file d'attente">
  <div class="v-head">
    <span class="v-title">Vues</span>
    <Button variant="ghost" size="sm" class="v-toggle" title={withShortcut("Replier la colonne", "toggle-views")} aria-label="Replier la colonne de vues" onclick={() => queueViews.set(true)}>
      <PanelLeftClose class="ico" aria-hidden="true" />
    </Button>
  </div>
  <div class="v-list" role="group" aria-label="Filtrer par statut">
    {#each views as v (v.key)}
      <Button
        variant="ghost"
        class="v-item {statusOn(v.key) ? 'v-item--on' : ''}"
        aria-pressed={statusOn(v.key)}
        onclick={() => setStatus(v.key)}
      >
        {#if v.key !== "all"}<span class="v-dot v-dot--{v.tone}" aria-hidden="true"></span>{/if}
        <span class="v-label">{v.label}</span>
        <span class="v-count">{v.count}</span>
      </Button>
    {/each}
  </div>

  {#if works.length > 0}
    <div class="v-head v-head--sub"><span class="v-title" id="v-works-title">Œuvres</span></div>
    <div
      bind:this={listEl}
      class="v-list v-list--scroll"
      role="group"
      aria-labelledby="v-works-title"
      onscroll={hideTip}
    >
      {#each works as { w, files, progress } (w.key)}
        <Button
          variant="ghost"
          class="v-item {onKey === w.key ? 'v-item--on' : ''}"
          tabindex={tabKey === w.key ? 0 : -1}
          data-work-key={w.key}
          aria-pressed={isolated === w.key}
          aria-current={!isolated && currentKey === w.key ? "true" : undefined}
          aria-label="{w.title}, {countLabel(progress)}{isolated === w.key ? ', affichée seule' : ''}"
          onclick={() => { hideTip(); rovingKey = w.key; pickWork(w); }}
          onfocus={() => (rovingKey = w.key)}
          onkeydown={onListKey}
          oncontextmenu={(e) => openMenu(e, w)}
          onpointerenter={(e) => armTip(e, w.key)}
          onpointerleave={hideTip}
          onpointerdown={hideTip}
        >
          <WorkPoster title={w.title} {files} size="sm" />
          <span class="v-label">{w.title}</span>
          {#if progress.tone}<span class="v-dot v-dot--{progress.tone}" aria-hidden="true"></span>{/if}
          <span class="v-count">{progress.countLabel}</span>
        </Button>
      {/each}
    </div>
  {/if}

  {#if tip && tipWork && tipSummary}
    <div bind:this={tipEl} class="w-tip" role="tooltip" style="left: {tip.x}px; top: {tip.y}px;">
      <WorkPoster title={tipWork.w.title} files={tipWork.files} size="lg" />
      <div class="w-tip-body">
        <span class="w-tip-title">{tipSummary.title}</span>
        {#if tipSummary.meta}<span class="w-tip-line">{tipSummary.meta}</span>{/if}
        {#if tipSummary.content}<span class="w-tip-line">{tipSummary.content}</span>{/if}
        {#if tipSummary.progress}<span class="w-tip-line w-tip-line--strong">{tipSummary.progress}</span>{/if}
        <span class="w-tip-hint">{tip.key === isolated ? "Clic : revenir à toute la file" : "Clic : afficher cette œuvre seule"} · clic droit : actions</span>
      </div>
    </div>
  {/if}

  {#if encoder.files.length > 0}
    <dl class="v-sum" aria-label="Résumé de la file">
      <dt>Volume</dt><dd>{summary.size || "—"}</dd>
      {#if summary.duration}<dt>Durée</dt><dd>{summary.duration}</dd>{/if}
      {#if summary.resolutions}<dt>Définition</dt><dd title={summary.resolutions}>{summary.resolutions}</dd>{/if}
      {#if summary.codecs}<dt>Codec</dt><dd title={summary.codecs}>{summary.codecs}</dd>{/if}
    </dl>
  {/if}

  <div class="v-foot">
    <span class="v-foot-label">Sortie</span>
    <span class="v-foot-path">
      <Folder class="ico-sm" aria-hidden="true" />
      {#if encoder.outputDir}
        <FolderLink path={encoder.outputDir} class="v-foot-link" items={[{ label: "Changer…", onclick: () => void settingsConfig.pickOutputDir() }]}>{encoder.outputDir}</FolderLink>
      {:else}
        <span class="v-foot-link">À côté de chaque source</span>
      {/if}
    </span>
  </div>
</nav>

<style>
  .views {
    flex: none;
    width: var(--views-w);
    min-height: 0;
    display: flex;
    flex-direction: column;
    background: var(--color-layer-1);
    border-right: 1px solid var(--color-border);
    user-select: none;
  }
  .v-head {
    flex: none; display: flex; align-items: center; justify-content: space-between;
    height: var(--bar-h); padding: 0 var(--sp-3) 0 var(--sp-6);
    border-bottom: 1px solid var(--color-border);
  }
  .v-head--sub { height: 32px; border-bottom: 0; margin-top: var(--sp-4); }
  .v-title { font-size: var(--fs-xs); color: var(--color-subtext); }
  .views :global(.btn.v-toggle) { padding: var(--sp-2); min-width: 0; color: var(--color-subtext); }
  .views :global(.btn.v-toggle:hover) { color: var(--color-text); }

  .v-list { flex: none; display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-3) var(--sp-4) 0; }
  .v-list--scroll { flex: 1 1 0; min-height: 0; overflow-y: auto; padding-top: 0; }
  .views :global(.btn.v-item) {
    flex: none; display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4);
    width: 100%; height: 28px; min-height: 0; padding: 0 var(--sp-4);
    border: 0; font-size: var(--fs-sm); font-weight: 400; color: var(--color-subtext); text-align: left;
  }
  .views :global(.btn.v-item:hover) { color: var(--color-text); }
  .views :global(.btn.v-item--on) { color: var(--color-text); background-color: var(--pressed-veil); }
  .v-label { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .v-count { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .v-dot { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--color-subtext2); }
  .v-dot--accent { background: var(--color-accent); }
  .v-dot--success { background: var(--color-success); }
  .v-dot--warning { background: var(--color-warning); }
  .v-dot--danger { background: var(--color-danger); }

  /* Infobulle d'œuvre : surface flottante (layer-3 + ombre d'infobulle), à droite de la colonne. */
  .w-tip {
    position: fixed; z-index: 10000;
    display: flex; gap: var(--sp-5); width: max-content; max-width: 320px;
    padding: var(--sp-4);
    border-radius: var(--r-card); border: 1px solid var(--color-border2);
    background: var(--color-layer-3); box-shadow: var(--sh-tooltip);
    pointer-events: none;
  }
  .w-tip-body { display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; }
  .w-tip-title { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); overflow-wrap: anywhere; }
  .w-tip-line { font-size: var(--fs-xs); color: var(--color-subtext); }
  .w-tip-line--strong { color: var(--color-text); }
  .w-tip-hint { margin-top: auto; padding-top: var(--sp-3); font-size: var(--fs-2xs); color: var(--color-subtext2); }

  /* Résumé : paires libellé / valeur alignées, filet au-dessus, au bas de la colonne (au-dessus du pied). */
  .v-sum {
    flex: none; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--sp-2) var(--sp-5); margin: auto 0 0;
    padding: var(--sp-4) var(--sp-6); border-top: 1px solid var(--color-border); font-size: var(--fs-xs);
  }
  .v-sum dt { color: var(--color-subtext); }
  .v-sum dd { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .v-sum + .v-foot { margin-top: 0; }
  .v-foot {
    flex: none; margin-top: auto; display: flex; flex-direction: column; gap: var(--sp-1);
    padding: var(--sp-4) var(--sp-6) var(--sp-5);
    border-top: 1px solid var(--color-border);
  }
  .v-foot-label { font-size: var(--fs-2xs); color: var(--color-subtext); }
  .v-foot-path { display: flex; align-items: center; gap: var(--sp-3); min-width: 0; font-size: var(--fs-xs); color: var(--color-text); }
  .v-foot-path :global(.v-foot-link) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
