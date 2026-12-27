<!--
  FilesTab.svelte — Statistiques › Historique par fichier (direction Studio, comme Statistiques › Encodage).
  Exploite l'historique détaillé par fichier (table `encoded_files`) : bandeau des chiffres principaux, ligne compacte
  (réglage le plus utilisé, meilleur gain), tableau « Par réglages » compact, puis le tableau de TOUS les fichiers, qui
  prend la hauteur restante et défile dans son bloc (en-tête et colonne « Fichier » collés, colonnes triables).
  Filtre Codec actif : les copies n'ont pas de codec, elles sont exclues des lignes reçues ; le mode « Copie » est alors
  grisé (et ramené à « Tous ») au lieu d'afficher un tableau vide sans explication.
  Cases à cocher dans la colonne « Fichier » (Maj + clic : plage ; l'en-tête coche les lignes filtrées) puis
  « Supprimer… » dans l'en-tête du bloc : suppression définitive de l'historique après confirmation.
-->
<script lang="ts">
  import { Button, Flyout, Segmented, Switch, SearchField } from "#components/base";
  import { ListPlus } from "@lucide/svelte";
  import { stats } from "#lib/stores/app/stats.svelte";
  import { statsView as v } from "#lib/stores/app/statsView.svelte";
  import { deleteCopy, pruneSelection, selectionState, toggleAll, toggleRow } from "#lib/stores/app/historyDelete";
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
  import DashEmpty from "./parts/DashEmpty.svelte";
  import SortButton from "./parts/SortButton.svelte";
  import StatsPage from "./parts/StatsPage.svelte";
  import KpiCard from "./charts/KpiCard.svelte";
  import StatPanel from "./charts/StatPanel.svelte";
  import BarCell from "./charts/BarCell.svelte";
  import SelCheck from "./parts/SelCheck.svelte";
  import SelectionActions from "./parts/SelectionActions.svelte";
  import DeleteConfirm from "./parts/DeleteConfirm.svelte";
  import HistoryRowMenu from "#components/menus/HistoryRowMenu.svelte";
  import { menuPoint } from "#components/menus/menuPoint";
  import { VirtualRows } from "#lib/actions/virtualRows.svelte";

  let { loaded, rows }: { loaded: boolean; rows: EncodedFileRow[] } = $props();

  const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
  type Dir = "asc" | "desc";
  const ariaSort = (active: boolean, dir: Dir) => (active ? (dir === "asc" ? "ascending" : "descending") : undefined);

  // ── Agrégats ────────────────────────────────────────────────────────────
  let summary = $derived(summarize(rows));
  let groups = $derived(groupBySettings(rows));
  let encodes = $derived(rows.filter((r) => r.video_mode !== "copy"));
  let savedTotal = $derived(rows.reduce((n, r) => n + Math.max(0, r.original_mb - r.encoded_mb), 0));
  let avgVariation = $derived(encodes.length ? encodes.reduce((n, r) => n + r.ratio_pct, 0) / encodes.length : null);
  let copyCount = $derived(rows.length - encodes.length);

  // ── Tableau « Par réglages » : tri ──────────────────────────────────────
  type GroupSort = "count" | "avgRatioPct" | "speedX" | "savedMb";
  let gSort = $state<GroupSort>("count");
  let gDir = $state<Dir>("desc");
  function toggleGroupSort(c: GroupSort) {
    if (gSort === c) gDir = gDir === "asc" ? "desc" : "asc";
    else { gSort = c; gDir = "desc"; }
  }
  let sortedGroups = $derived(
    [...groups].sort((a, b) => {
      const av = (a[gSort] ?? -1) as number;
      const bv = (b[gSort] ?? -1) as number;
      return gDir === "asc" ? av - bv : bv - av;
    }),
  );
  let gMaxSpeed = $derived(Math.max(0.01, ...groups.map((g) => g.speedX ?? 0)));

  // ── Tableau des fichiers : filtre (mode, nom) et tri ────────────────────
  let mode = $state<ModeFilter>("all");
  let query = $state("");
  // Filtre Codec actif : plus aucune copie dans les lignes → le mode « Copie » n'a plus de sens.
  $effect(() => {
    if (v.codecFiltered && mode === "copy") mode = "all";
  });
  let modes = $derived<{ id: ModeFilter; label: string; disabled?: boolean }[]>([
    { id: "all", label: "Tous" },
    { id: "encode", label: "Encodage" },
    { id: "copy", label: "Copie", disabled: v.codecFiltered },
  ]);

  type FileSort = "date" | "size" | "ratio" | "secs" | "speed";
  let fSort = $state<FileSort>("date");
  let fDir = $state<Dir>("desc");
  function toggleFileSort(c: FileSort) {
    if (fSort === c) fDir = fDir === "asc" ? "desc" : "asc";
    else { fSort = c; fDir = "desc"; }
  }
  const fileKey: Record<FileSort, (r: EncodedFileRow) => number> = {
    date: (r) => new Date(r.encoded_at).getTime() || 0,
    size: (r) => r.original_mb,
    ratio: (r) => r.ratio_pct,
    secs: (r) => r.encode_secs || -1,
    speed: (r) => speedX(r) ?? -1,
  };
  let filtered = $derived(filterRows(rows, mode, query));
  let sortedFiles = $derived.by(() => {
    const k = fileKey[fSort];
    return [...filtered].sort((a, b) => (fDir === "asc" ? k(a) - k(b) : k(b) - k(a)));
  });

  // ── Virtualisation : seules les lignes proches de la zone visible sont montées ──
  const vr = new VirtualRows(() => sortedFiles.length);
  let shown = $derived(sortedFiles.slice(vr.win.start, vr.win.end));
  // Nouveau tri ou nouveau filtre : retour en haut du tableau (la ligne regardée n'a plus la même place).
  $effect(() => {
    void [fSort, fDir, mode, query];
    vr.toTop();
  });

  // ── Sélection et suppression ────────────────────────────────────────────
  const keyOf = (r: EncodedFileRow) => `${r.name}|${r.encoded_at}`;
  let picked = $state<Set<string>>(new Set());
  let anchor: string | null = null;
  let order = $derived(sortedFiles.map(keyOf));
  // Seules les lignes visibles (filtre de mode, de nom, de période) restent sélectionnées.
  let sel = $derived(pruneSelection(picked, order));
  let chosen = $derived(sortedFiles.filter((r) => sel.has(keyOf(r))));
  let confirmOpen = $state(false);
  let deleting = $state(false);
  let deleteError = $state<string | null>(null);

  function onRow(r: EncodedFileRow, shift: boolean) {
    const t = toggleRow(sel, keyOf(r), order, anchor, shift);
    picked = t.sel;
    anchor = t.anchor;
  }
  // Clic droit sur une ligne : non cochée → elle seule est sélectionnée (comme l'Explorateur), puis le menu.
  let rowMenu = $state<{ x: number; y: number; title: string; info: string } | null>(null);
  function openRowMenu(e: MouseEvent, r: EncodedFileRow) {
    e.preventDefault();
    const k = keyOf(r);
    if (!sel.has(k)) { picked = new Set([k]); anchor = k; }
    rowMenu = { ...menuPoint(e), title: r.name, info: `${shortDate(r.encoded_at)} · ${formatVariation(r.ratio_pct)}` };
  }
  const dayFmt = (t: number) => new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
  let copy = $derived.by(() => {
    const t = chosen.map((r) => new Date(r.encoded_at).getTime()).filter((x) => x > 0);
    const range: [string, string] | undefined = t.length ? [dayFmt(Math.min(...t)), dayFmt(Math.max(...t))] : undefined;
    return deleteCopy("files", chosen.length, { range });
  });
  async function confirmDelete() {
    deleting = true;
    deleteError = null;
    const ok = await stats.deleteEncodedFiles(chosen);
    deleting = false;
    if (!ok) { deleteError = "La suppression a échoué : rien n'a été supprimé. Réessayez."; return; }
    picked = new Set();
    anchor = null;
    confirmOpen = false;
  }

  // ── Formats ─────────────────────────────────────────────────────────────
  const shortDate = formatDateTimeFr;
  function formatDuration(secs: number): string {
    if (!secs || secs <= 0) return "—";
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = Math.floor(secs % 60);
    if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
    if (m > 0) return `${m}m ${String(s).padStart(2, "0")}s`;
    return `${s}s`;
  }
  /** Détails sous le nom du fichier : champs choisis dans le volet « Détails ». */
  function subLine(r: EncodedFileRow): string {
    return buildSubline(r, sublineFields.fields, { shortDate, duration: formatDuration, size: formatSize, gain: formatVariation });
  }
  const codecCell = (r: EncodedFileRow) => (r.video_mode === "copy" ? "Copie" : rowCodec(r) === "h264" ? "H.264" : "H.265");

  // ── Volet « Détails » (informations sous le nom) ────────────────────────
  let detailsOpen = $state(false);
  const sublineIsDefault = $derived(
    !sublineFields.always &&
      sublineFields.fields.length === DEFAULT_SUBLINE_FIELDS.length &&
      DEFAULT_SUBLINE_FIELDS.every((f) => sublineFields.has(f)),
  );
</script>

{#if !loaded}
  <DashEmpty loading />
{:else if rows.length === 0}
  <DashEmpty label="Aucun fichier enregistré" sub="Chaque fichier encodé avec succès apparaîtra ici avec ses réglages." />
{:else}
  <StatsPage label="Historique par fichier">
    <div class="spg-kpis">
      <KpiCard hero label="Fichiers" value={String(summary.count)} num={{ value: summary.count }} note={copyCount > 0 ? `dont ${plural(copyCount, "copie")}` : undefined} />
      <KpiCard hero label="Économisé" value={formatSize(savedTotal)} note="source − sortie" />
      <KpiCard hero label="Variation moyenne" value={avgVariation !== null ? formatVariation(avgVariation) : "—"} note="hors copies" />
      <KpiCard hero label="Vitesse moyenne" value={formatSpeed(summary.avgSpeedX)} note="temps réel · hors copies" />
    </div>

    <div class="spg-minor">
      <span class="mi"><span class="mi-l">Réglage le plus utilisé</span><span class="mi-v" class:mi-v--idle={!summary.mostUsed}>{summary.mostUsed?.label ?? "—"}</span>{#if summary.mostUsed}<span class="mi-n">{plural(summary.mostUsed.count, "fichier")}</span>{/if}</span>
      <span class="mi"><span class="mi-l">Meilleur gain moyen</span><span class="mi-v" class:mi-v--idle={!summary.bestGroup}>{summary.bestGroup?.label ?? "au moins 2 fichiers requis"}</span>{#if summary.bestGroup}<span class="mi-n">{formatVariation(summary.bestGroup.avgRatioPct)} · {plural(summary.bestGroup.count, "fichier")}</span>{/if}</span>
      {#if summary.legacyCount > 0}
        <span class="mi" title="Encodés avant l'enregistrement des réglages"><span class="mi-l">Sans réglages</span><span class="mi-v">{summary.legacyCount}</span></span>
      {/if}
      <span class="mi-foot">{v.isFiltered ? v.filterLabel : "tout l'historique"}</span>
    </div>

    <div class="spg-row row-groups">
      <StatPanel fill title="Par réglages" sub={plural(groups.length, "réglage")}>
        <div class="dt-wrap spg-scroll">
          <table class="dt dt--groups">
            <thead>
              <tr>
                <th>Réglage</th>
                <th class="dt-r" aria-sort={ariaSort(gSort === "count", gDir)}><SortButton label="Fichiers" active={gSort === "count"} dir={gDir} onsort={() => toggleGroupSort("count")} /></th>
                <th class="spg-bar" aria-sort={ariaSort(gSort === "avgRatioPct", gDir)}><SortButton label="Variation moy." active={gSort === "avgRatioPct"} dir={gDir} onsort={() => toggleGroupSort("avgRatioPct")} /></th>
                <th class="spg-bar col-opt" aria-sort={ariaSort(gSort === "speedX", gDir)}><SortButton label="Vitesse" active={gSort === "speedX"} dir={gDir} onsort={() => toggleGroupSort("speedX")} /></th>
                <th class="dt-r" aria-sort={ariaSort(gSort === "savedMb", gDir)}><SortButton label="Économisé" active={gSort === "savedMb"} dir={gDir} onsort={() => toggleGroupSort("savedMb")} /></th>
              </tr>
            </thead>
            <tbody>
              {#each sortedGroups as g (g.key)}
                <tr class:spg-idle={g.savedMb <= 0}>
                  <td class="dt-text">{g.label}</td>
                  <td class="dt-r">{g.count}</td>
                  <td class="spg-bar"><BarCell pct={(Math.max(0, g.avgRatioPct) / 80) * 100} label={formatVariation(g.avgRatioPct)} /></td>
                  <td class="spg-bar col-opt">{#if g.speedX !== null}<BarCell tone="accent2" pct={(g.speedX / gMaxSpeed) * 100} label={formatSpeed(g.speedX)} />{:else}—{/if}</td>
                  <td class="dt-r">{formatSize(g.savedMb)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </StatPanel>
    </div>

    <div class="spg-row spg-grow">
      <StatPanel fill title="Fichiers encodés">
        {#snippet actions()}
          <SelectionActions count={chosen.length} noun="fichier" sub={filtered.length === rows.length ? plural(rows.length, "fichier") : `${filtered.length} / ${plural(rows.length, "fichier")}`}
            onclear={() => { picked = new Set(); anchor = null; }} ondelete={() => { deleteError = null; confirmOpen = true; }} />
        {/snippet}
        <div class="ft-bar">
          <span title={v.codecFiltered ? "Les copies n'ont pas de codec : choisissez « Tous » dans Codec pour les voir" : undefined}>
            <Segmented label="Mode vidéo" options={modes} value={mode} onchange={(id) => (mode = id)} />
          </span>
          <SearchField size="sm" class="search" hotkey placeholder="Filtrer par nom…" label="Filtrer par nom" bind:value={query} />
          <span class="ft-gap"></span>
          <Flyout label="Informations sous le nom du fichier" placement="bottom-end" width={300} title="Choisir les informations affichées sous le nom du fichier" bind:open={detailsOpen}>
            {#snippet trigger()}<ListPlus class="ico-sm" aria-hidden="true" /> Détails{/snippet}
            <div class="dm">
              <span class="dm-title">Sous le nom du fichier</span>
              {#each SUBLINE_FIELDS as f (f.id)}
                <div class="dm-row">
                  <span class="dm-label">{f.label}<span class="dm-ex">{f.example}</span></span>
                  <Switch checked={sublineFields.has(f.id)} label={f.label} onchange={() => sublineFields.toggle(f.id)} />
                </div>
              {/each}
              <div class="dm-row dm-row--sep" title="Sinon, il n'apparaît que lorsque le panneau est étroit">
                <span class="dm-label">Toujours afficher<span class="dm-ex">sinon seulement en fenêtre étroite</span></span>
                <Switch checked={sublineFields.always} label="Toujours afficher" onchange={(c) => sublineFields.setAlways(c)} />
              </div>
              {#if !sublineIsDefault}
                <div class="dm-reset"><Button size="sm" variant="ghost" onclick={() => sublineFields.reset()}>Réinitialiser</Button></div>
              {/if}
            </div>
          </Flyout>
        </div>

        <div class="dt-wrap spg-scroll" {@attach vr.attach}>
          <table class="dt dt--files" class:dt--subline={sublineFields.always} aria-rowcount={sortedFiles.length + 1}>
            <thead>
              <tr>
                <th><span class="nm"><SelCheck state={selectionState(sel, order)} label="Sélectionner tous les fichiers affichés" ontoggle={() => (picked = toggleAll(sel, order))} />Fichier</span></th>
                <th class="col-wide" aria-sort={ariaSort(fSort === "date", fDir)}><SortButton label="Date" active={fSort === "date"} dir={fDir} onsort={() => toggleFileSort("date")} /></th>
                <th class="col-wide">Codec</th>
                <th class="col-wide">Réglage</th>
                <th class="dt-r" aria-sort={ariaSort(fSort === "size", fDir)}><SortButton label="Taille" active={fSort === "size"} dir={fDir} onsort={() => toggleFileSort("size")} /></th>
                <th class="dt-r" aria-sort={ariaSort(fSort === "ratio", fDir)}><SortButton label="Variation" active={fSort === "ratio"} dir={fDir} onsort={() => toggleFileSort("ratio")} /></th>
                <th class="dt-r col-wide" aria-sort={ariaSort(fSort === "secs", fDir)}><SortButton label="Encodage" active={fSort === "secs"} dir={fDir} onsort={() => toggleFileSort("secs")} /></th>
                <th class="dt-r col-wide" aria-sort={ariaSort(fSort === "speed", fDir)}><SortButton label="Vitesse" active={fSort === "speed"} dir={fDir} onsort={() => toggleFileSort("speed")} /></th>
              </tr>
            </thead>
            <tbody>
              {#if vr.win.padTop > 0}<tr class="dt-pad" aria-hidden="true"><td colspan="8" style:height="{vr.win.padTop}px"></td></tr>{/if}
              {#each shown as r, j (r.encoded_at + r.name + (vr.win.start + j))}
                {@const sub = subLine(r)}
                <tr aria-rowindex={vr.win.start + j + 2} class:spg-idle={r.video_mode === "copy"} class:dt-picked={sel.has(keyOf(r))} oncontextmenu={(e) => openRowMenu(e, r)}>
                  <td class="td-name">
                    <span class="nm">
                      <SelCheck state={sel.has(keyOf(r)) ? "all" : "none"} label="Sélectionner {r.name}" ontoggle={(sh) => onRow(r, sh)} />
                      <span class="nm-txt" title={r.name}>
                        <span class="name-main">{r.name}</span>
                        <!-- Toujours présente (espace insécable si vide) : toutes les lignes gardent la même hauteur, condition de la virtualisation. -->
                        <span class="name-sub">{sub || " "}</span>
                      </span>
                    </span>
                  </td>
                  <td class="col-wide">{shortDate(r.encoded_at)}</td>
                  <td class="col-wide">{codecCell(r)}</td>
                  <td class={["col-wide", !isLegacy(r) && r.video_mode !== "copy" && "dt-text"]}>{settingsLabel(r)}</td>
                  <td class="dt-r">{formatSize(r.original_mb)} → {formatSize(r.encoded_mb)}</td>
                  <td class="dt-r dt-text">{formatVariation(r.ratio_pct)}</td>
                  <td class="dt-r col-wide">{formatDuration(r.encode_secs)}</td>
                  <td class="dt-r col-wide">{formatSpeed(speedX(r))}</td>
                </tr>
              {:else}
                <tr><td colspan="8" class="td-empty">Aucun fichier ne correspond au filtre.</td></tr>
              {/each}
              {#if vr.win.padBottom > 0}<tr class="dt-pad" aria-hidden="true"><td colspan="8" style:height="{vr.win.padBottom}px"></td></tr>{/if}
            </tbody>
          </table>
        </div>
      </StatPanel>
    </div>
  </StatsPage>
  <HistoryRowMenu menu={rowMenu} onclose={() => (rowMenu = null)} noun="fichier" count={chosen.length} total={order.length}
    copyLabel={chosen.length > 1 ? "Copier les noms" : "Copier le nom"} copyText={() => chosen.map((r) => r.name).join("\n")}
    onselectAll={() => (picked = new Set(order))} onclear={() => { picked = new Set(); anchor = null; }}
    ondelete={() => { deleteError = null; confirmOpen = true; }} />
  {#if confirmOpen && chosen.length}
    <DeleteConfirm
      {copy}
      items={chosen.map((r) => r.name)}
      busy={deleting}
      error={deleteError}
      onconfirm={confirmDelete}
      oncancel={() => { if (!deleting) confirmOpen = false; }}
    />
  {/if}
{/if}

<style>
  /* Par réglages : hauteur réelle du tableau, plafonnée (il défile au-delà) ; les fichiers prennent le reste. */
  .spg-row.row-groups { flex: none; min-height: calc(var(--ctl-h-md) * 4); max-height: 34%; grid-template-rows: minmax(0, 1fr); }
  .spg-row.row-groups :global(.spg-scroll) { flex: 0 1 auto; }

  .ft-bar { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); margin-bottom: var(--sp-4); }
  .ft-gap { flex: 1 1 auto; }
  :global(.search-field.search) { flex: 1 1 160px; max-width: 280px; }

  /* Volet « Détails » : une ligne par information, interrupteur à droite (rendu dans le volet, hors du flux). */
  .dm { display: flex; flex-direction: column; gap: var(--sp-1); }
  .dm-title { padding-bottom: var(--sp-2); font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .dm-row { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-5); min-height: var(--ctl-h-md); }
  .dm-row--sep { margin-top: var(--sp-2); padding-top: var(--sp-3); border-top: 1px solid var(--color-border); }
  .dm-label { display: flex; flex-direction: column; min-width: 0; font-size: var(--fs-sm); color: var(--color-text); }
  .dm-ex { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .dm-reset { display: flex; justify-content: flex-end; padding-top: var(--sp-2); }

  /* Tableaux */
  .dt--groups { min-width: 340px; }
  .dt--files { min-width: 760px; }
  .td-name { max-width: 280px; overflow: hidden; text-overflow: ellipsis; color: var(--color-text); }
  .name-sub { display: none; }
  /* Case à cocher + nom dans la même cellule (la colonne « Fichier » reste collée au défilement horizontal). */
  .nm { display: flex; align-items: center; gap: var(--sp-4); min-width: 0; }
  .nm-txt { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  /* Défilement horizontal : colonne « Fichier » collée, pour garder le nom sous les yeux. Son fond doit être opaque
     (les autres colonnes passent dessous) : celui de la carte (StatPanel), plus les voiles de la ligne. */
  .dt--files th:first-child,
  .dt--files td:first-child { position: sticky; left: 0; z-index: 1; background: var(--color-layer-1); }
  .dt--files thead th:first-child { z-index: 2; background: var(--color-layer-2); }
  /* L'en-tête collé passe au-dessus de la colonne collée (même z-index sinon : la colonne, plus loin dans le DOM, le recouvrait). */
  .dt--files thead { z-index: 3; }
  .dt--files tbody tr:hover td:first-child { background-image: linear-gradient(var(--row-hover), var(--row-hover)); }
  .dt--files tbody tr.dt-picked td:first-child { background-color: var(--color-layer-1); background-image: linear-gradient(var(--row-selected), var(--row-selected)); }
  .dt--files tbody tr.dt-picked:hover td:first-child { background-image: linear-gradient(var(--row-selected), var(--row-selected)), linear-gradient(var(--row-hover), var(--row-hover)); }
  .td-empty { padding: var(--sp-6) 0; text-align: center; color: var(--color-subtext2); }

  /* « Toujours afficher » : le sous-titre apparaît aussi en mode large. */
  .dt--subline .name-main,
  .dt--subline .name-sub { display: block; overflow: hidden; text-overflow: ellipsis; }
  .dt--subline .name-sub { margin-top: 2px; font-size: var(--fs-xs); color: var(--color-subtext2); }

  /* ── Responsive (largeur de la page, pas de la fenêtre) ───────────────── */
  /* < 760 px : colonnes secondaires masquées, rendues sous le nom du fichier → plus de défilement horizontal. */
  @container (max-width: 759px) {
    .dt--files { min-width: 0; }
    .dt--files .col-wide { display: none; }
    .dt--files td.td-name { width: 100%; max-width: 0; }
    .dt--files .name-main,
    .dt--files .name-sub { display: block; overflow: hidden; text-overflow: ellipsis; }
    .dt--files .name-sub { margin-top: 2px; font-size: var(--fs-xs); color: var(--color-subtext2); }
    .dt--files td { height: auto; padding-top: var(--sp-3); padding-bottom: var(--sp-3); }
  }
  /* < 480 px : colonne « Vitesse » des réglages masquée. */
  @container (max-width: 479px) {
    .col-opt { display: none; }
    .dt--groups, .dt--files { min-width: 0; }
    :global(.search-field.search) { flex-basis: 100%; max-width: none; }
  }
</style>
