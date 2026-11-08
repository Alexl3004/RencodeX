<!--
  FilesTab.svelte — « Fichiers & réglages »
  Exploite l'historique détaillé par fichier (table `encoded_files`) :
  taille, durée, temps d'encodage, CRF, preset, mode vidéo.
-->
<script lang="ts">
  import { Button, Field, Segmented, SettingGroup } from "#components/base";
  import DashPage from "./parts/DashPage.svelte";
  import DashEmpty from "./parts/DashEmpty.svelte";
  import StatCard from "./parts/StatCard.svelte";
  import StatGrid from "./parts/StatGrid.svelte";
  import SortButton from "./parts/SortButton.svelte";
  import {
    FileVideo,
    Gauge,
    SlidersHorizontal,
    Award,
    Search,
    ListPlus,
    Check,
  } from "@lucide/svelte";
  import { formatDateTimeFr, formatSize, formatVariation } from "#lib/utils";
  import {
    groupBySettings,
    summarize,
    filterRows,
    speedX,
    formatSpeed,
    settingsLabel,
    rowCodec,
    isLegacy,
    SUBLINE_FIELDS,
    DEFAULT_SUBLINE_FIELDS,
    buildSubline,
    type EncodedFileRow,
    type ModeFilter,
  } from "#lib/stores/files/encodedFiles";

  import { sublineFields } from "#lib/stores/app/sublineFields.store.svelte";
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
  const shortDate = formatDateTimeFr;
  function formatDuration(secs: number): string {
    if (!secs || secs <= 0) return "--";
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = Math.floor(secs % 60);
    if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
    if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
    return `${s}s`;
  }
  /** Variation de taille (voir `formatVariation`) : « −57,5 % », « inchangé »… */
  function gain(r: number): string {
    return formatVariation(r);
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
  const ariaSort = (active: boolean, dir: "asc" | "desc") =>
    active ? (dir === "asc" ? "ascending" : "descending") : undefined;

  let bestSub = $derived(
    summary.bestGroup
      ? `${gain(summary.bestGroup.avgRatioPct)} · ${summary.bestGroup.count} fichiers`
      : "au moins 2 fichiers requis",
  );
</script>

<svelte:window onpointerdown={onWindowPointer} onkeydown={(e) => { if (e.key === "Escape" && detailsOpen) detailsOpen = false; }} />

<DashPage
  title="Fichiers & réglages"
  description="Historique détaillé de chaque fichier encodé, et résultats obtenus selon les réglages utilisés."
>
  {#if !loaded}
    <DashEmpty loading />
  {:else if rows.length === 0}
    <DashEmpty
      label="Aucun fichier enregistré"
      sub="Chaque fichier encodé avec succès apparaîtra ici avec ses réglages."
    />
  {:else}
    <StatGrid min={200}>
      <StatCard
        icon={FileVideo}
        label="Fichiers enregistrés"
        size="lg"
        sub={summary.legacyCount > 0 ? `dont ${summary.legacyCount} sans réglages` : undefined}
        subTitle="Encodés avant l'enregistrement des réglages"
      >
        {summary.count}
      </StatCard>
      <StatCard icon={Gauge} label="Vitesse moyenne" size="lg" sub="temps réel · hors copie">
        {formatSpeed(summary.avgSpeedX)}
      </StatCard>
      <StatCard
        icon={SlidersHorizontal}
        label="Réglage le plus utilisé"
        size="text"
        sub={summary.mostUsed ? `${summary.mostUsed.count} fichier${summary.mostUsed.count > 1 ? "s" : ""}` : undefined}
      >
        {summary.mostUsed?.label ?? "—"}
      </StatCard>
      <StatCard icon={Award} label="Meilleur gain moyen" size="text" sub={bestSub}>
        {summary.bestGroup?.label ?? "—"}
      </StatCard>
    </StatGrid>

    <SettingGroup title="Par réglages">
      <div class="dt-wrap">
        <table class="dt dt--groups">
          <thead>
            <tr>
              <th>Réglage</th>
              <th class="dt-r" aria-sort={ariaSort(gSort === "count", gDir)}>
                <SortButton label="Fichiers" active={gSort === "count"} dir={gDir} onsort={() => toggleGroupSort("count")} />
              </th>
              <th class="dt-r" aria-sort={ariaSort(gSort === "avgRatioPct", gDir)}>
                <SortButton label="Variation moy." active={gSort === "avgRatioPct"} dir={gDir} onsort={() => toggleGroupSort("avgRatioPct")} />
              </th>
              <th class="dt-r" aria-sort={ariaSort(gSort === "speedX", gDir)}>
                <SortButton label="Vitesse" active={gSort === "speedX"} dir={gDir} onsort={() => toggleGroupSort("speedX")} />
              </th>
              <th class="dt-r col-opt" aria-sort={ariaSort(gSort === "savedMb", gDir)}>
                <SortButton label="Économisé" active={gSort === "savedMb"} dir={gDir} onsort={() => toggleGroupSort("savedMb")} />
              </th>
            </tr>
          </thead>
          <tbody>
            {#each sortedGroups as g (g.key)}
              <tr>
                <td class="dt-text">{g.label}</td>
                <td class="dt-r">{g.count}</td>
                <td class="dt-r dt-strong">{gain(g.avgRatioPct)}</td>
                <td class="dt-r">{formatSpeed(g.speedX)}</td>
                <td class="dt-r dt-ok col-opt">{formatSize(g.savedMb)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </SettingGroup>

    <SettingGroup title="Fichiers encodés">
      {#snippet toolbar()}
        <Segmented
          label="Mode vidéo"
          options={MODES}
          value={mode}
          onchange={(id) => (mode = id)}
        />
        <label class="search">
          <Search class="search-icon" />
          <Field size="sm" class="w-full"
            placeholder="Filtrer par nom…"
            aria-label="Filtrer par nom"
            data-search-field
            bind:value={query}
          />
        </label>
        <div class="details" bind:this={detailsEl}>
          <Button
            size="sm"
            variant={detailsOpen ? "default" : "secondary"}
            aria-haspopup="true"
            aria-expanded={detailsOpen}
            title="Choisir les informations affichées sous le nom du fichier"
            onclick={() => (detailsOpen = !detailsOpen)}
          >
            <ListPlus class="ico-sm" /> Détails
          </Button>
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
                  <span class="details-check">{#if sublineFields.has(f.id)}<Check class="ico-sm" />{/if}</span>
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
                <span class="details-check">{#if sublineFields.always}<Check class="ico-sm" />{/if}</span>
                <span class="details-label">Toujours afficher</span>
              </button>
              {#if !sublineIsDefault}
                <div class="details-reset">
                  <Button size="sm" variant="ghost" onclick={() => sublineFields.reset()}>Réinitialiser</Button>
                </div>
              {/if}
            </div>
          {/if}
        </div>
      {/snippet}

      <div class="dt-wrap dt-wrap--tall">
        <table class="dt dt--files" class:dt--subline={sublineFields.always}>
          <thead>
            <tr>
              <th>Fichier</th>
              <th class="col-wide">Date</th>
              <th class="col-wide">Codec</th>
              <th class="col-wide">Réglage</th>
              <th class="dt-r">Taille</th>
              <th class="dt-r">Variation</th>
              <th class="dt-r col-wide">Encodage</th>
              <th class="dt-r col-wide">Vitesse</th>
            </tr>
          </thead>
          <tbody>
            {#each visible as r, i (r.encoded_at + r.name + i)}
              <tr>
                <td class="td-name" title={r.name}>
                  <span class="name-main">{r.name}</span>
                  {#if subLine(r)}<span class="name-sub">{subLine(r)}</span>{/if}
                </td>
                <td class="dt-muted col-wide">{shortDate(r.encoded_at)}</td>
                <td class="dt-muted col-wide">{r.video_mode === "copy" ? "—" : rowCodec(r) === "h264" ? "H.264" : "H.265"}</td>
                <td class={["col-wide", isLegacy(r) ? "dt-muted" : "dt-text"]}>{settingsLabel(r)}</td>
                <td class="dt-r">{formatSize(r.original_mb)} → {formatSize(r.encoded_mb)}</td>
                <td class="dt-r dt-strong">{gain(r.ratio_pct)}</td>
                <td class="dt-r dt-muted col-wide">{formatDuration(r.encode_secs)}</td>
                <td class="dt-r col-wide">{formatSpeed(speedX(r))}</td>
              </tr>
            {:else}
              <tr><td colspan="8" class="td-empty">Aucun fichier ne correspond au filtre.</td></tr>
            {/each}
          </tbody>
        </table>
      </div>

      <div class="dt-foot">
        <span>{visible.length} / {filtered.length} fichier{filtered.length > 1 ? "s" : ""}</span>
        {#if visible.length < filtered.length}
          <Button size="sm" variant="secondary" onclick={() => (shown += PAGE)}>Afficher plus</Button>
        {/if}
      </div>
    </SettingGroup>
  {/if}
</DashPage>

<style>
  /* Recherche */
  .search {
    position: relative;
    display: flex;
    align-items: center;
    flex: 1 1 160px;
    max-width: 280px;
    min-width: 0;
  }
  .search :global(.ctl-input) { width: 100%; padding-left: 26px; }
  .search :global(.search-icon) {
    position: absolute;
    left: 8px;
    width: 12px;
    height: 12px;
    color: var(--color-subtext2);
    pointer-events: none;
  }

  /* Tableaux */
  .dt--groups { min-width: 340px; }
  .dt--files { min-width: 760px; }
  .td-name {
    max-width: 280px;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--color-text);
  }
  .name-sub { display: none; }
  /* Défilement horizontal : en-tête collant (global) et colonne « Fichier » collante, pour garder le nom sous les yeux. */
  .dt--files th:first-child,
  .dt--files td:first-child { position: sticky; left: 0; z-index: 1; background: var(--color-surface); }
  .dt--files thead th:first-child { z-index: 2; background: var(--color-layer-2); }
  .dt--files tbody tr:hover td:first-child { background: var(--color-layer-1); }
  .td-empty { padding: 18px 0; text-align: center; color: var(--color-subtext2); }

  /* Menu « Détails » (le trigger est un <Button> : seul le menu est stylé ici) */
  .details { position: relative; }
  .details-menu {
    position: absolute;
    right: 0;
    top: calc(100% + 4px);
    z-index: 30;
    min-width: 270px;
    padding: var(--sp-2);
    display: flex;
    flex-direction: column;
    gap: 1px;
    background: var(--color-layer-2);
    border: 1px solid var(--color-border2);
    border-radius: var(--r-card);
    box-shadow: var(--sh-menu);
  }
  .details-title { padding: 4px 8px; font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .details-item {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
    text-align: left;
    font-family: inherit;
    font-size: var(--fs-sm);
    color: var(--color-text);
    background: transparent;
    border: none;
    border-radius: var(--r-ctl);
  }
  .details-item:hover { background: var(--color-layer-1); }
  .details-check {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: 14px;
    color: var(--color-on-accent);
    border: 1px solid var(--color-border2);
    border-radius: 3px;
  }
  .details-item[aria-checked="true"] .details-check { border-color: var(--color-accent); background: var(--color-accent); }
  .details-label { flex: 1; }
  .details-example { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .details-sep { height: 1px; margin: 3px 0; background: var(--color-border); }
  .details-reset { display: flex; justify-content: flex-end; padding: 2px 4px; }

  /* « Toujours afficher » : le sous-titre apparaît aussi en mode large. */
  .dt--subline .name-main,
  .dt--subline .name-sub { display: block; overflow: hidden; text-overflow: ellipsis; }
  .dt--subline .name-sub { margin-top: 2px; font-size: var(--fs-xs); color: var(--color-subtext2); }

  /* ── Responsive (largeur du panneau, pas de la fenêtre) ───────────────── */
  /* < 760 px : on masque les colonnes secondaires (Date, Réglage, Encodage, Vitesse)
     et on les rend sous le nom du fichier → plus de défilement horizontal. */
  @container (max-width: 759px) {
    .dt--files { min-width: 0; }
    .dt--files .col-wide { display: none; }
    .dt--files td.td-name { width: 100%; max-width: 0; }
    .dt--files .name-main,
    .dt--files .name-sub { display: block; overflow: hidden; text-overflow: ellipsis; }
    .dt--files .name-sub { margin-top: 2px; font-size: var(--fs-xs); color: var(--color-subtext2); }
    .dt--files td { height: auto; padding-top: 7px; padding-bottom: 7px; }
  }
  /* < 480 px : colonne « Économisé » masquée (le gain moyen suffit). */
  @container (max-width: 479px) {
    .col-opt { display: none; }
    .dt--groups, .dt--files { min-width: 0; }
    .search { flex-basis: 100%; max-width: none; }
  }
</style>
