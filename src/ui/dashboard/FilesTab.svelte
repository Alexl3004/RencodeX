<!--
  FilesTab.svelte — « Fichiers & réglages »
  Exploite l'historique détaillé par fichier (table `encoded_files`) :
  taille, durée, temps d'encodage, CRF, preset, mode vidéo.
-->
<script lang="ts">
  import {
    FileVideo,
    Gauge,
    SlidersHorizontal,
    Award,
    Search,
    ListPlus,
    Check,
  } from "@lucide/svelte";
  import { formatSize } from "$lib/utils";
  import {
    groupBySettings,
    summarize,
    filterRows,
    speedX,
    formatSpeed,
    settingsLabel,
    isLegacy,
    SUBLINE_FIELDS,
    DEFAULT_SUBLINE_FIELDS,
    buildSubline,
    type EncodedFileRow,
    type ModeFilter,
  } from "$lib/stores/files/encodedFiles";

  import { sublineFields } from "$lib/stores/app/sublineFields.store.svelte";
  let { loaded, rows }: { loaded: boolean; rows: EncodedFileRow[] } = $props();

  // ── Agrégats ────────────────────────────────────────────────────────────
  let summary = $derived(summarize(rows));
  let groups = $derived(groupBySettings(rows));

  // ── Tableau « Par réglages » : tri ──────────────────────────────────────
  type GroupSort = "count" | "avgRatioPct" | "speedX" | "savedMb";
  let gSort = $state<GroupSort>("count");
  let gDir = $state<"asc" | "desc">("desc");
  function toggleGroupSort(c: GroupSort) {
    if (gSort === c) gDir = gDir === "asc" ? "desc" : "asc";
    else {
      gSort = c;
      gDir = "desc";
    }
  }
  let sortedGroups = $derived(
    [...groups].sort((a, b) => {
      const av = (a[gSort] ?? -1) as number;
      const bv = (b[gSort] ?? -1) as number;
      return gDir === "asc" ? av - bv : bv - av;
    }),
  );

  // ── Tableau « Derniers fichiers » : filtre + pagination ─────────────────
  const PAGE = 50;
  let mode = $state<ModeFilter>("all");
  let query = $state("");
  let shown = $state(PAGE);

  let filtered = $derived(filterRows(rows, mode, query));
  let visible = $derived(filtered.slice(0, shown));
  // Tout changement de filtre repart de la première page.
  $effect(() => {
    mode;
    query;
    shown = PAGE;
  });

  const MODES: { id: ModeFilter; label: string }[] = [
    { id: "all", label: "Tous" },
    { id: "encode", label: "Encodage" },
    { id: "copy", label: "Copie" },
  ];

  // ── Formats ─────────────────────────────────────────────────────────────
  function shortDate(iso: string): string {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "--";
    return (
      d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }) +
      " " +
      d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
    );
  }
  function formatDuration(secs: number): string {
    if (!secs || secs <= 0) return "--";
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = Math.floor(secs % 60);
    if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
    if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
    return `${s}s`;
  }
  function gain(r: number): string {
    return r >= 0 ? `−${r.toFixed(1)}%` : `+${Math.abs(r).toFixed(1)}%`;
  }
  /** Détails sous le nom du fichier : champs choisis dans le menu « Détails ». */
  function subLine(r: EncodedFileRow): string {
    return buildSubline(r, sublineFields.fields, { shortDate, duration: formatDuration, size: formatSize, gain });
  }

  // Menu « Détails » (informations sous le nom).
  let detailsOpen = $state(false);
  let detailsEl = $state<HTMLDivElement | null>(null);
  function onWindowPointer(e: PointerEvent) {
    if (detailsOpen && detailsEl && !detailsEl.contains(e.target as Node)) detailsOpen = false;
  }
  const sublineIsDefault = $derived(
    !sublineFields.always &&
      sublineFields.fields.length === DEFAULT_SUBLINE_FIELDS.length &&
      DEFAULT_SUBLINE_FIELDS.every((f) => sublineFields.has(f)),
  );
  const arrow = (active: boolean, dir: "asc" | "desc") =>
    active ? (dir === "asc" ? "↑" : "↓") : "↕";
</script>

<svelte:window onpointerdown={onWindowPointer} onkeydown={(e) => { if (e.key === "Escape" && detailsOpen) detailsOpen = false; }} />

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Fichiers & réglages</h2>
      <p class="section-desc">
        Historique détaillé de chaque fichier encodé, et résultats obtenus selon
        les réglages utilisés.
      </p>
    </div>
  </header>

  {#if !loaded}
    <div class="empty-state"><span class="empty-sub">Chargement…</span></div>
  {:else if rows.length === 0}
    <div class="empty-state">
      <FileVideo class="w-10 h-10" style="color:var(--color-subtext2);" />
      <span class="empty-label">Aucun fichier enregistré</span>
      <span class="empty-sub"
        >Chaque fichier encodé avec succès apparaîtra ici avec ses réglages.</span
      >
    </div>
  {:else}
    <!-- Cartes de synthèse -->
    <div class="cards">
      <div class="card">
        <div class="block-header">
          <FileVideo
            class="w-3.5 h-3.5"
            style="color:var(--color-accent);"
          /><span>Fichiers enregistrés</span>
        </div>
        <div class="card-value">{summary.count}</div>
        {#if summary.legacyCount > 0}
          <div
            class="card-sub"
            title="Encodés avant l'enregistrement des réglages"
          >
            dont {summary.legacyCount} sans réglages
          </div>
        {/if}
      </div>

      <div class="card">
        <div class="block-header">
          <Gauge class="w-3.5 h-3.5" style="color:var(--color-accent);" /><span
            >Vitesse moyenne</span
          >
        </div>
        <div class="card-value">{formatSpeed(summary.avgSpeedX)}</div>
        <div class="card-sub">temps réel · hors copie</div>
      </div>

      <div class="card">
        <div class="block-header">
          <SlidersHorizontal
            class="w-3.5 h-3.5"
            style="color:var(--color-subtext2);"
          /><span>Réglage le plus utilisé</span>
        </div>
        <div class="card-value card-value--sm">
          {summary.mostUsed?.label ?? "—"}
        </div>
        {#if summary.mostUsed}<div class="card-sub">
            {summary.mostUsed.count} fichier{summary.mostUsed.count > 1
              ? "s"
              : ""}
          </div>{/if}
      </div>

      <div class="card card--gold">
        <div class="block-header">
          <Award class="w-3.5 h-3.5" style="color:var(--color-warning);" /><span
            >Meilleur gain moyen</span
          >
        </div>
        <div class="card-value card-value--sm">
          {summary.bestGroup?.label ?? "—"}
        </div>
        <div class="card-sub">
          {#if summary.bestGroup}
            {gain(summary.bestGroup.avgRatioPct)} · {summary.bestGroup.count} fichiers
          {:else}
            au moins 2 fichiers requis
          {/if}
        </div>
      </div>
    </div>

    <!-- Par réglages -->
    <div class="block">
      <div class="block-header" style="margin-bottom: 12px;">
        <SlidersHorizontal
          class="w-3.5 h-3.5"
          style="color:var(--color-subtext2);"
        />
        <span>Par réglages</span>
      </div>
      <div class="table-wrap">
        <table class="tbl">
          <thead>
            <tr>
              <th class="th-left">Réglage</th>
              <th class="th-right"
                ><button
                  class="th-sort-btn"
                  onclick={() => toggleGroupSort("count")}
                  >Fichiers <span class="sort-icon"
                    >{arrow(gSort === "count", gDir)}</span
                  ></button
                ></th
              >
              <th class="th-right"
                ><button
                  class="th-sort-btn"
                  onclick={() => toggleGroupSort("avgRatioPct")}
                  >Gain moyen <span class="sort-icon"
                    >{arrow(gSort === "avgRatioPct", gDir)}</span
                  ></button
                ></th
              >
              <th class="th-right"
                ><button
                  class="th-sort-btn"
                  onclick={() => toggleGroupSort("speedX")}
                  >Vitesse <span class="sort-icon"
                    >{arrow(gSort === "speedX", gDir)}</span
                  ></button
                ></th
              >
              <th class="th-right col-opt"
                ><button
                  class="th-sort-btn"
                  onclick={() => toggleGroupSort("savedMb")}
                  >Économisé <span class="sort-icon"
                    >{arrow(gSort === "savedMb", gDir)}</span
                  ></button
                ></th
              >
            </tr>
          </thead>
          <tbody>
            {#each sortedGroups as g (g.key)}
              <tr>
                <td class="td-text">{g.label}</td>
                <td class="td-right">{g.count}</td>
                <td class="td-right td-ratio">{gain(g.avgRatioPct)}</td>
                <td class="td-right">{formatSpeed(g.speedX)}</td>
                <td class="td-right td-saved col-opt"
                  >{formatSize(g.savedMb)}</td
                >
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>

    <!-- Derniers fichiers -->
    <div class="block">
      <div class="block-header" style="margin-bottom: 12px;">
        <FileVideo class="w-3.5 h-3.5" style="color:var(--color-subtext2);" />
        <span>Fichiers encodés</span>
      </div>

      <div class="filters">
        <div class="chips" role="group" aria-label="Mode vidéo">
          {#each MODES as m}
            <button
              type="button"
              class="chip {mode === m.id ? 'chip--active' : ''}"
              aria-pressed={mode === m.id}
              onclick={() => (mode = m.id)}>{m.label}</button
            >
          {/each}
        </div>
        <label class="search">
          <Search class="w-3 h-3" style="color:var(--color-subtext2);" />
          <input
            type="text"
            placeholder="Filtrer par nom…"
            data-search-field
            bind:value={query}
          />
        </label>
        <div class="details" bind:this={detailsEl}>
          <button
            type="button"
            class="chip details-btn {detailsOpen ? 'chip--active' : ''}"
            aria-haspopup="true"
            aria-expanded={detailsOpen}
            title="Choisir les informations affichées sous le nom du fichier"
            onclick={() => (detailsOpen = !detailsOpen)}
          >
            <ListPlus class="w-3 h-3" /> Détails
          </button>
          {#if detailsOpen}
            <div class="details-menu" role="group" aria-label="Informations sous le nom du fichier">
              <span class="details-title">Sous le nom du fichier</span>
              {#each SUBLINE_FIELDS as f (f.id)}
                <button
                  type="button"
                  class="details-item"
                  role="checkbox"
                  aria-checked={sublineFields.has(f.id)}
                  onclick={() => sublineFields.toggle(f.id)}
                >
                  <span class="details-check">{#if sublineFields.has(f.id)}<Check class="w-3 h-3" />{/if}</span>
                  <span class="details-label">{f.label}</span>
                  <span class="details-example">{f.example}</span>
                </button>
              {/each}
              <div class="details-sep"></div>
              <button
                type="button"
                class="details-item"
                role="checkbox"
                aria-checked={sublineFields.always}
                onclick={() => sublineFields.setAlways(!sublineFields.always)}
                title="Sinon, il n'apparaît que lorsque le panneau est étroit"
              >
                <span class="details-check">{#if sublineFields.always}<Check class="w-3 h-3" />{/if}</span>
                <span class="details-label">Toujours afficher</span>
              </button>
              {#if !sublineIsDefault}
                <button type="button" class="details-reset" onclick={() => sublineFields.reset()}>Réinitialiser</button>
              {/if}
            </div>
          {/if}
        </div>
      </div>

      <div class="table-wrap table-wrap--tall">
        <table class="tbl tbl--files" class:tbl--subline-always={sublineFields.always}>
          <thead>
            <tr>
              <th class="th-left">Fichier</th>
              <th class="th-left col-wide">Date</th>
              <th class="th-left col-wide">Réglage</th>
              <th class="th-right">Taille</th>
              <th class="th-right">Gain</th>
              <th class="th-right col-wide">Encodage</th>
              <th class="th-right col-wide">Vitesse</th>
            </tr>
          </thead>
          <tbody>
            {#each visible as r, i (r.encoded_at + r.name + i)}
              <tr>
                <td class="td-name" title={r.name}>
                  <span class="name-main">{r.name}</span>
                  {#if subLine(r)}<span class="name-sub">{subLine(r)}</span>{/if}
                </td>
                <td class="td-date col-wide">{shortDate(r.encoded_at)}</td>
                <td class="td-text col-wide {isLegacy(r) ? 'td-muted' : ''}"
                  >{settingsLabel(r)}</td
                >
                <td class="td-right"
                  >{formatSize(r.original_mb)} → {formatSize(r.encoded_mb)}</td
                >
                <td class="td-right td-ratio">{gain(r.ratio_pct)}</td>
                <td class="td-right td-muted col-wide"
                  >{formatDuration(r.encode_secs)}</td
                >
                <td class="td-right col-wide">{formatSpeed(speedX(r))}</td>
              </tr>
            {:else}
              <tr
                ><td colspan="7" class="td-empty"
                  >Aucun fichier ne correspond au filtre.</td
                ></tr
              >
            {/each}
          </tbody>
        </table>
      </div>

      <div class="table-foot">
        <span
          >{visible.length} / {filtered.length} fichier{filtered.length > 1
            ? "s"
            : ""}</span
        >
        {#if visible.length < filtered.length}
          <button type="button" class="more-btn" onclick={() => (shown += PAGE)}
            >Afficher plus</button
          >
        {/if}
      </div>
    </div>
  {/if}
</section>

<style>
  .content-section {
    padding: 20px 16px;
    width: 100%;
    box-sizing: border-box;
    min-width: 0;
    container-type: inline-size;
  }
  .section-header {
    margin-bottom: 24px;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--color-border);
  }
  .section-title {
    font-size: 18px;
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 8px;
  }
  .section-desc {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    line-height: 1.6;
    margin: 0;
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 80px 24px;
    gap: 10px;
    text-align: center;
  }
  .empty-label {
    font-size: var(--fs-lg);
    font-weight: 500;
    color: var(--color-subtext);
    margin-top: 6px;
  }
  .empty-sub {
    font-size: var(--fs-sm);
    color: var(--color-subtext2);
    max-width: 320px;
    line-height: 1.6;
  }

  .block-header {
    display: flex;
    align-items: center;
    gap: 7px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
  }
  .block {
    margin-bottom: 24px;
  }

  /* Cartes */
  .cards {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
    margin-bottom: 24px;
  }
  @container (min-width: 640px) {
    .cards {
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
    }
  }
  .card {
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .card--gold {
    border-color: color-mix(
      in srgb,
      var(--color-warning) 30%,
      var(--color-border)
    );
    background: color-mix(in srgb, var(--color-warning) 5%, var(--color-panel));
  }
  .card-value {
    font-family: var(--font-mono), monospace;
    font-size: clamp(20px, 4cqi, 28px);
    font-weight: 700;
    color: var(--color-text);
    line-height: 1;
  }
  .card-value--sm {
    font-size: var(--fs-lg);
    line-height: 1.3;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .card-sub {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
  }

  /* Filtres */
  .filters {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 10px;
  }
  .chips {
    display: flex;
    gap: 4px;
  }
  .chip {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    padding: 4px 9px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border);
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
    transition:
      background calc(0.1s * var(--motion-scale, 1)),
      color calc(0.1s * var(--motion-scale, 1));
  }
  .chip:hover {
    color: var(--color-text);
    background: color-mix(in srgb, var(--color-muted) 30%, transparent);
  }
  .chip--active {
    color: var(--color-accent);
    border-color: color-mix(
      in srgb,
      var(--color-accent) 50%,
      var(--color-border)
    );
    background: color-mix(in srgb, var(--color-accent) 8%, transparent);
  }
  .search {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 8px;
    height: 26px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-xs);
    background: var(--color-panel);
    min-width: 160px;
  }
  .search input {
    flex: 1;
    min-width: 0;
    background: transparent;
    border: none;
    outline: none;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-text);
  }

  /* Tableaux */
  .table-wrap {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    max-height: 300px;
    overflow-y: auto;
    overflow-x: auto;
    position: relative;
  }
  .table-wrap--tall {
    max-height: 420px;
  }
  .table-wrap::-webkit-scrollbar {
    width: 6px;
    height: 6px;
  }
  .table-wrap::-webkit-scrollbar-track {
    background: transparent;
  }
  .table-wrap::-webkit-scrollbar-thumb {
    background: color-mix(in srgb, var(--color-subtext2) 40%, transparent);
    border-radius: 3px;
  }
  .tbl {
    width: 100%;
    min-width: 340px;
    text-align: left;
    font-size: var(--fs-xs);
    border-collapse: collapse;
  }
  .tbl--files {
    min-width: 760px;
  }
  .tbl thead {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--color-surface);
  }
  .tbl thead tr {
    border-bottom: 1px solid var(--color-border);
  }
  .tbl th {
    padding: 5px 8px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    color: var(--color-subtext2);
    white-space: nowrap;
  }
  .th-left {
    text-align: left;
  }
  .th-right {
    text-align: right;
  }
  .th-sort-btn {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    background: transparent;
    border: none;
    cursor: pointer;
    font: inherit;
    color: var(--color-subtext2);
    padding: 0;
    white-space: nowrap;
    transition: color calc(0.1s * var(--motion-scale, 1));
  }
  .th-sort-btn:hover {
    color: var(--color-text);
  }
  .sort-icon {
    font-size: var(--fs-2xs);
    opacity: 0.45;
    line-height: 1;
  }
  .tbl tbody tr {
    height: 36px;
    border-bottom: 1px solid var(--color-border);
    transition: background calc(0.08s * var(--motion-scale, 1));
  }
  .tbl tbody tr:last-child {
    border-bottom: none;
  }
  .tbl tbody tr:hover {
    background: color-mix(in srgb, var(--color-muted) 20%, transparent);
  }
  .tbl td {
    padding: 0 8px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    white-space: nowrap;
  }
  .td-right {
    text-align: right;
  }
  .td-text {
    color: var(--color-text);
  }
  .td-name {
    max-width: 280px;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--color-text);
  }
  .name-sub {
    display: none;
  }
  .td-date,
  .td-muted {
    color: var(--color-subtext2);
  }
  .td-saved {
    color: var(--color-success);
  }
  .td-ratio {
    font-weight: 700;
    color: var(--color-accent);
  }
  .td-empty {
    text-align: center;
    padding: 18px 0;
    color: var(--color-subtext2);
  }

  .table-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 8px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
  }
  .more-btn {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    padding: 3px 9px;
    border-radius: var(--radius-xs);
    border: 1px solid var(--color-border);
    background: transparent;
    color: var(--color-subtext);
    cursor: pointer;
  }
  .more-btn:hover {
    color: var(--color-text);
    background: color-mix(in srgb, var(--color-muted) 30%, transparent);
  }


  /* Menu « Détails » */
  .details { position: relative; }
  .details-btn { display: inline-flex; align-items: center; gap: 5px; }
  .details-menu {
    position: absolute; right: 0; top: calc(100% + 4px); z-index: 30; min-width: 270px; padding: 4px;
    display: flex; flex-direction: column; gap: 1px;
    background: var(--color-panel); border: 1px solid var(--color-border); border-radius: var(--radius-sm);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.35);
  }
  .details-title { padding: 4px 8px; font-size: var(--fs-2xs); font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--color-subtext2); }
  .details-item {
    display: flex; align-items: center; gap: 8px; padding: 4px 8px; text-align: left; cursor: pointer;
    font-size: var(--fs-xs); color: var(--color-text); background: transparent; border: none; border-radius: var(--radius-xs);
  }
  .details-item:hover { background: color-mix(in srgb, var(--color-muted) 30%, transparent); }
  .details-check {
    flex: none; display: inline-flex; align-items: center; justify-content: center; width: 14px; height: 14px;
    color: var(--color-accent); border: 1px solid var(--color-border); border-radius: 3px;
  }
  .details-item[aria-checked="true"] .details-check { border-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 12%, transparent); }
  .details-label { flex: 1; }
  .details-example { font-family: var(--font-mono), monospace; font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .details-sep { height: 1px; margin: 3px 0; background: var(--color-border); }
  .details-reset {
    margin: 2px 4px 2px auto; padding: 1px 8px; font-size: var(--fs-2xs); color: var(--color-accent); cursor: pointer;
    background: transparent; border: 1px solid color-mix(in srgb, var(--color-accent) 30%, transparent); border-radius: var(--radius-xs);
  }
  /* « Toujours afficher » : le sous-titre apparaît aussi en mode large. */
  .tbl--subline-always .name-main,
  .tbl--subline-always .name-sub { display: block; overflow: hidden; text-overflow: ellipsis; }
  .tbl--subline-always .name-sub { margin-top: 2px; font-size: var(--fs-xs); color: var(--color-subtext2); }

  /* ── Responsive (largeur du panneau, pas de la fenêtre) ───────────────── */
  /* < 760 px : on masque les colonnes secondaires (Date, Réglage, Encodage, Vitesse)
     et on les rend sous le nom du fichier → plus de défilement horizontal. */
  @container (max-width: 759px) {
    .tbl--files {
      min-width: 0;
    }
    .tbl--files .col-wide {
      display: none;
    }
    .tbl--files td.td-name {
      width: 100%;
      max-width: 0;
    }
    .tbl--files .name-main,
    .tbl--files .name-sub {
      display: block;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .tbl--files .name-sub {
      margin-top: 2px;
      font-size: var(--fs-xs);
      color: var(--color-subtext2);
    }
    .tbl--files tbody tr {
      height: auto;
    }
    .tbl--files td {
      padding: 7px 8px;
    }
  }
  /* < 480 px : colonne « Économisé » masquée (le gain moyen suffit). */
  @container (max-width: 479px) {
    .col-opt {
      display: none;
    }
    .tbl {
      min-width: 0;
    }
    .filters {
      flex-direction: column;
      align-items: stretch;
    }
    .search {
      min-width: 0;
    }
  }
</style>