<!--
  QueueViews — colonne des œuvres de la file d'attente (--views-w), panneau à gauche de la liste.
    « Toute la file » puis les œuvres : séries détectées dans les noms, puis les films, avec affiche, type et avancement.
             Un clic n'affiche QUE cette œuvre dans la file (`tableView.work`, lu par FileTable) et la fait apparaître
             (`queue:reveal-series` / `queue:reveal-movie`) ; un second clic, ou « Toute la file », rend la vue complète.
             L'œuvre du fichier focalisé est mise en évidence. Clic droit / Maj+F10 : menu de l'œuvre (évènement
             `queue:work-menu`, rendu par FileTable). Clavier : un seul arrêt de tabulation, ↑ ↓ Début Fin, Entrée.
             Survol : infobulle de l'œuvre (affiche, type, année, saisons, taille, avancement).
    Pied : définitions, codecs et dossier de sortie (Ctrl+clic l'ouvre dans l'Explorateur).
  Les états (Prêts, Terminés…) sont les onglets de QueueBar. Repliable ; affiches seules sur une fenêtre étroite (`narrow`),
  repliée d'office en dessous (voir queueViews).
-->
<script lang="ts">
  import { withShortcut } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { Layers, PanelLeftClose } from "@lucide/svelte";
  import { Button, FolderLink } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { settingsConfig } from "#lib/stores/app/settingsConfig.svelte";
  import { tableView } from "#lib/fileTable/tableView.store.svelte";
  import { computePendingPaths } from "#lib/fileTable/sortFilter";
  import { filesOfWork, workKeys, workProgress, workSummary, workViews, type WorkView } from "#lib/fileTable/queueViewsModel";
  import WorkPoster from "#components/WorkPoster.svelte";
  import { menuPoint } from "#components/menus/menuPoint";
  import { queueViews } from "#lib/stores/app/queueViews.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { compactSize } from "#lib/fileTable/gridModel";
  import { queueSummary } from "#lib/fileTable/queueSummary";

  const pending = $derived(
    encoder.encoding ? computePendingPaths(encoder.files, encoder.progress?.file_index ?? -1) : new Set<string>(),
  );
  const works = $derived(
    workViews(encoder.files).map((w) => {
      const files = filesOfWork(encoder.files, w);
      return { w, files, progress: workProgress(files, pending), sum: workSummary(w, files, pending), mb: files.reduce((n, f) => n + (f.size_mb || 0), 0) };
    }),
  );

  const summary = $derived(queueSummary(encoder.files));

  const workKeyOf = $derived(workKeys(encoder.files));
  /** Œuvre du fichier focalisé (curseur de la file / inspecteur). */
  const currentKey = $derived.by(() => {
    const p = inspector.focusedPath;
    const f = p ? encoder.files.find((x) => x.path === p) : undefined;
    return f ? workKeyOf(f) : null;
  });

  /** Œuvre isolée (filtre de la file) : c'est elle qui est en évidence ; sinon l'œuvre du fichier focalisé. */
  const isolated = $derived(tableView.work);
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

<nav class="views" class:views--narrow={queueViews.narrow} aria-label="Œuvres de la file d'attente">
  <div class="v-head">
    <span class="v-title" id="v-works-title">Œuvres</span>
    <Button variant="ghost" class="v-toggle" title={withShortcut("Replier la colonne", "toggle-views")} aria-label="Replier la colonne des œuvres" onclick={() => queueViews.set(true)}>
      <PanelLeftClose class="ico" aria-hidden="true" />
    </Button>
  </div>
  <div bind:this={listEl} class="v-list" role="group" aria-labelledby="v-works-title" onscroll={hideTip}>
    <Button variant="ghost" class="v-item {isolated ? '' : 'v-item--on'}" aria-pressed={!isolated} title={queueViews.narrow ? "Toute la file" : undefined}
      aria-label="Toute la file, {encoder.files.length} fichier{encoder.files.length > 1 ? 's' : ''}" onclick={() => (tableView.work = null)}>
      <span class="v-all"><Layers class="ico" aria-hidden="true" /></span>
      <span class="v-text">
        <span class="v-name">Toute la file</span>
        <span class="v-line">{works.length > 0 ? `${works.length} œuvre${works.length > 1 ? "s" : ""} · ` : ""}{encoder.files.length} fichier{encoder.files.length > 1 ? "s" : ""}</span>
      </span>
    </Button>
    {#each works as { w, files, progress, sum, mb } (w.key)}
      <Button
        variant="ghost"
        class="v-item {isolated === w.key ? 'v-item--on' : ''} {!isolated && currentKey === w.key ? 'v-item--cur' : ''}"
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
        <WorkPoster title={w.title} {files} size="row" />
        <span class="v-text">
          <span class="v-name">{w.title}</span>
          <span class="v-line">{[sum.season || (w.kind === "movie" && sum.year ? `Film ${sum.year}` : sum.meta.split(" · ")[0]), progress.done > 0 ? `${progress.done} / ${progress.total}` : progress.total > 1 ? w.kind === "movie" ? `${progress.total} fichiers` : `${progress.total} ép.` : "", mb > 0 ? compactSize(mb) : ""].filter(Boolean).join(" · ")}</span>
        </span>
        {#if progress.tone}<span class="v-dot v-dot--{progress.tone}" aria-hidden="true"></span>{/if}
      </Button>
    {/each}
  </div>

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

  <dl class="v-sum" aria-label="Résumé de la file">
    {#if summary.resolutions}<dt>Définition</dt><dd title={summary.resolutions}>{summary.resolutions}</dd>{/if}
    {#if summary.codecs}<dt>Codec</dt><dd title={summary.codecs}>{summary.codecs}</dd>{/if}
    {#if summary.duration}<dt>Durée</dt><dd>{summary.duration}</dd>{/if}
    <dt>Sortie</dt>
    <dd>
      {#if encoder.outputDir}
        <FolderLink path={encoder.outputDir} class="v-foot-link" items={[{ label: "Changer…", onclick: () => void settingsConfig.pickOutputDir() }]}>{encoder.outputDir}</FolderLink>
      {:else}À côté de chaque source{/if}
    </dd>
  </dl>
</nav>

<style>
  .views {
    flex: none; box-sizing: border-box; width: var(--views-w); min-height: 0;
    display: flex; flex-direction: column; overflow: hidden;
    border: 1px solid var(--color-border); border-radius: var(--r-card); background: var(--color-layer-2);
    user-select: none;
  }
  .v-head { flex: none; display: flex; align-items: center; justify-content: space-between; padding: var(--sp-2) var(--sp-2) var(--sp-2) var(--sp-5); }
  .v-title { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .views :global(.btn.v-toggle) { padding: 0 var(--sp-4); min-width: 0; color: var(--color-subtext); }
  .views :global(.btn.v-toggle:hover) { color: var(--color-text); }

  .v-list { flex: 1 1 0; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 1px; padding: 0 var(--sp-2) var(--sp-2); }
  .views :global(.btn.v-item) {
    position: relative; flex: none; display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4);
    width: 100%; height: auto; min-height: 0; padding: var(--sp-2) var(--sp-4);
    border: 0; font-weight: 400; color: var(--color-text); text-align: left;
  }
  .views :global(.btn.v-item--on) { background-color: var(--pressed-veil); }
  /* Œuvre du fichier montré dans l'inspecteur : un trait, pas un fond (elle n'est pas affichée seule). */
  .views :global(.btn.v-item--cur)::before { content: ""; position: absolute; inset: var(--sp-4) auto var(--sp-4) 0; width: 3px; border-radius: var(--radius-full); background: var(--color-accent); }
  .v-all { flex: none; display: grid; place-items: center; width: 28px; height: 28px; border-radius: var(--r-ctl); background: var(--color-layer-3); color: var(--color-text); }
  .views :global(.v-item .wp) { width: 28px; height: 40px; font-size: var(--fs-2xs); }
  .v-text { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .v-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); font-weight: 600; line-height: 1.4; }
  .v-line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); line-height: 1.4; color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .v-dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--color-subtext2); }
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

  /* Pied : paires libellé / valeur alignées, filet au-dessus. */
  .v-sum {
    flex: none; display: grid; grid-template-columns: 72px minmax(0, 1fr); gap: var(--sp-1) var(--sp-4); margin: 0;
    padding: var(--sp-4) var(--sp-5); border-top: 1px solid var(--color-border); font-size: var(--fs-xs);
  }
  .v-sum dt { color: var(--color-subtext); }
  .v-sum dd { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .v-sum :global(.v-foot-link) { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  /* Fenêtre étroite : les affiches seules, le reste est dans l'infobulle. */
  .views--narrow { width: var(--views-w-narrow); }
  .views--narrow :is(.v-title, .v-text, .v-sum) { display: none; }
  .views--narrow .v-head { justify-content: center; padding-inline: 0; }
  .views--narrow .v-list { align-items: center; padding-inline: 0; scrollbar-width: none; }
  .views--narrow :global(.btn.v-item) { width: auto; }
  .views--narrow .v-dot { position: absolute; top: var(--sp-2); right: var(--sp-2); }
</style>
