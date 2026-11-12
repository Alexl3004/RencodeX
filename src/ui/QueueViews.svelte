<!--
  QueueViews — colonne de vues de la file d'attente (direction « Studio », --views-w), entre le rail et la file.
    Vues : les filtres de statut de la file (ex-boutons de la barre d'outils), compteur et pastille de couleur d'état.
           Écrit `tableView.filters.status`, que FileTable lit : une seule source pour le filtre.
    Œuvres : séries détectées dans les noms ; un clic déplie le groupe et fait défiler la file jusqu'à lui
             (évènement `queue:reveal-series`, écouté par FileTable). Ce n'est pas un filtre. Les films suivent les séries :
             un clic sélectionne le film et le fait apparaître (`queue:reveal-movie`).
    Pied : dossier de sortie (Ctrl+clic l'ouvre dans l'Explorateur).
  Repliable (en-tête, ou barre de la file) ; repliée d'office sur une fenêtre étroite (voir queueViews).
-->
<script lang="ts">
  import { PanelLeftClose, Folder } from "@lucide/svelte";
  import { Button, FolderLink } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { tableView } from "#lib/fileTable/tableView.store.svelte";
  import { computePendingPaths, computeStatusCounts, seriesInfo, type StatusFilter } from "#lib/fileTable/sortFilter";
  import { statusViews, workViews, type WorkView } from "#lib/fileTable/queueViewsModel";
  import WorkPoster from "#components/WorkPoster.svelte";
  import { queueViews } from "#lib/stores/app/queueViews.svelte";

  const pending = $derived(
    encoder.encoding ? computePendingPaths(encoder.files, encoder.progress?.file_index ?? -1) : new Set<string>(),
  );
  const active = $derived(tableView.filters.status);
  const views = $derived(statusViews(computeStatusCounts(encoder.files, pending), active));
  const works = $derived(workViews(encoder.files));

  /** Fichiers d'une série (pour son affiche). */
  const filesOf = (w: WorkView) =>
    w.kind === "series" ? encoder.files.filter((f) => seriesInfo(f)?.norm === w.norm) : encoder.files.filter((f) => f.path === w.path);

  function setStatus(key: StatusFilter) {
    tableView.filters = { ...tableView.filters, status: key };
  }
  function reveal(w: WorkView) {
    if (w.kind === "series") window.dispatchEvent(new CustomEvent("queue:reveal-series", { detail: w.norm }));
    else window.dispatchEvent(new CustomEvent("queue:reveal-movie", { detail: w.path }));
  }
</script>

<nav class="views" aria-label="Vues de la file d'attente">
  <div class="v-head">
    <span class="v-title">Vues</span>
    <Button variant="ghost" size="sm" class="v-toggle" title="Replier la colonne" aria-label="Replier la colonne de vues" onclick={() => queueViews.set(true)}>
      <PanelLeftClose class="ico" aria-hidden="true" />
    </Button>
  </div>
  <div class="v-list" role="group" aria-label="Filtrer par statut">
    {#each views as v (v.key)}
      <Button
        variant="ghost"
        class="v-item {active === v.key ? 'v-item--on' : ''}"
        aria-pressed={active === v.key}
        onclick={() => setStatus(v.key)}
      >
        {#if v.key !== "all"}<span class="v-dot v-dot--{v.tone}" aria-hidden="true"></span>{/if}
        <span class="v-label">{v.label}</span>
        <span class="v-count">{v.count}</span>
      </Button>
    {/each}
  </div>

  {#if works.length > 0}
    <div class="v-head v-head--sub"><span class="v-title">Œuvres</span></div>
    <div class="v-list v-list--scroll">
      {#each works as s (s.key)}
        <Button variant="ghost" class="v-item" title="Afficher {s.title} dans la file" onclick={() => reveal(s)}>
          <WorkPoster title={s.title} files={filesOf(s)} size="sm" />
          <span class="v-label">{s.title}</span>
          <span class="v-count">{s.count}</span>
        </Button>
      {/each}
    </div>
  {/if}

  <div class="v-foot">
    <span class="v-foot-label">Sortie</span>
    <span class="v-foot-path">
      <Folder class="ico-sm" aria-hidden="true" />
      {#if encoder.outputDir}
        <FolderLink path={encoder.outputDir} class="v-foot-link">{encoder.outputDir}</FolderLink>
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

  .v-foot {
    flex: none; margin-top: auto; display: flex; flex-direction: column; gap: var(--sp-1);
    padding: var(--sp-4) var(--sp-6) var(--sp-5);
    border-top: 1px solid var(--color-border);
  }
  .v-foot-label { font-size: var(--fs-2xs); color: var(--color-subtext); }
  .v-foot-path { display: flex; align-items: center; gap: var(--sp-3); min-width: 0; font-size: var(--fs-xs); color: var(--color-text); }
  .v-foot-path :global(.v-foot-link) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
