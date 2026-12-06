<!--
  ExtractionTab.svelte — Statistiques › Extraction (direction Studio, comme Statistiques › Encodage) : bandeau des
  chiffres principaux, ligne compacte des chiffres secondaires, puis une rangée qui prend toute la hauteur restante
  (pistes par session à gauche, tableau de toutes les sessions à droite, qui défile dans son bloc).
  Cases à cocher (Maj + clic : plage) puis « Supprimer… » dans l'en-tête du tableau : suppression définitive après confirmation.
-->
<script lang="ts">
  import { stats } from "#lib/stores/app/stats.svelte";
  import { statsView as v } from "#lib/stores/app/statsView.svelte";
  import { deleteCopy, pruneSelection, selectionState, toggleAll, toggleRow } from "#lib/stores/app/historyDelete";
  import { formatDateTimeFr, frNum, frPct } from "#lib/utils";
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

  interface ExtractSession { date: string; files: number; tracks: number }

  let {
    hasExtractData,
    totalTracksExtracted,
    totalExtractedFiles,
    totalExtractLaunched,
    avgTracksPerFile,
    extractSessions,
    showSuccess = true,
  }: {
    hasExtractData: boolean;
    totalTracksExtracted: number;
    totalExtractedFiles: number;
    totalExtractLaunched: number;
    avgTracksPerFile: number;
    extractSessions: ExtractSession[];
    /** false quand un filtre de période est actif : « lancés » n'est pas daté. */
    showSuccess?: boolean;
  } = $props();

  const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
  const fmtInt = (n: number) => new Intl.NumberFormat("fr-FR").format(n);

  let successRate = $derived(totalExtractLaunched > 0 ? (totalExtractedFiles / totalExtractLaunched) * 100 : 0);

  /** Sessions dans l'ordre chronologique (graphique, mini-courbe). */
  let chrono = $derived([...extractSessions].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()));
  let maxTracks = $derived(Math.max(1, ...extractSessions.map((s) => s.tracks)));
  let last = $derived(chrono.at(-1) ?? null);

  type SortCol = "date" | "files" | "tracks";
  type SortDir = "asc" | "desc";
  let sortCol = $state<SortCol>("date");
  let sortDir = $state<SortDir>("desc");

  function toggleSort(col: SortCol) {
    if (sortCol === col) sortDir = sortDir === "asc" ? "desc" : "asc";
    else { sortCol = col; sortDir = "desc"; }
  }
  const ariaSort = (col: SortCol) => (sortCol === col ? (sortDir === "asc" ? "ascending" : "descending") : undefined);

  let sortedSessions = $derived(
    [...extractSessions].sort((a, b) => {
      const av = sortCol === "date" ? new Date(a.date).getTime() : a[sortCol];
      const bv = sortCol === "date" ? new Date(b.date).getTime() : b[sortCol];
      return sortDir === "asc" ? av - bv : bv - av;
    }),
  );

  /** Graphique en colonnes (une colonne = une session), dimensionné sur la zone mesurée. */
  let chartW = $state(0);
  let chartH = $state(0);
  const AXIS = 18;
  let cols = $derived.by(() => {
    const n = chrono.length;
    if (!n || chartW <= 0 || chartH <= AXIS) return [];
    const slot = chartW / n;
    const w = Math.max(2, Math.min(28, slot * 0.7));
    const plot = chartH - AXIS;
    return chrono.map((s, i) => {
      const h = Math.max(s.tracks > 0 ? 2 : 0, (s.tracks / maxTracks) * (plot - 4));
      return { s, x: i * slot + (slot - w) / 2, y: plot - h, w, h };
    });
  });
  let axisFirst = $derived(chrono[0] ? new Date(chrono[0].date).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "");
  let axisLast = $derived(last ? new Date(last.date).toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) : "");

  // ── Sélection et suppression ────────────────────────────────────────────
  const keyOf = (s: ExtractSession) => `${s.date}|${s.files}`;
  let picked = $state<Set<string>>(new Set());
  let anchor: string | null = null;
  let order = $derived(sortedSessions.map(keyOf));
  let sel = $derived(pruneSelection(picked, order));
  let chosen = $derived(sortedSessions.filter((s) => sel.has(keyOf(s))));
  let confirmOpen = $state(false);
  let deleting = $state(false);
  let deleteError = $state<string | null>(null);

  function onRow(s: ExtractSession, shift: boolean) {
    const r = toggleRow(sel, keyOf(s), order, anchor, shift);
    picked = r.sel;
    anchor = r.anchor;
  }
  // Clic droit sur une ligne : non cochée → elle seule est sélectionnée (comme l'Explorateur), puis le menu.
  let rowMenu = $state<{ x: number; y: number; title: string; info: string } | null>(null);
  function openRowMenu(e: MouseEvent, s: ExtractSession) {
    e.preventDefault();
    const k = keyOf(s);
    if (!sel.has(k)) { picked = new Set([k]); anchor = k; }
    rowMenu = { ...menuPoint(e), title: `Session du ${formatDateTimeFr(s.date)}`, info: `${plural(s.files, "fichier")} · ${plural(s.tracks, "piste")}` };
  }
  /** Lignes copiées : colonnes séparées par des tabulations (se collent telles quelles dans un tableur). */
  const rowText = (s: ExtractSession) => [formatDateTimeFr(s.date), plural(s.files, "fichier"), plural(s.tracks, "piste")].join("\t");
  const dayFmt = (t: number) => new Date(t).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
  let copy = $derived.by(() => {
    const t = chosen.map((s) => new Date(s.date).getTime());
    const range: [string, string] | undefined = t.length ? [dayFmt(Math.min(...t)), dayFmt(Math.max(...t))] : undefined;
    return deleteCopy("extract", chosen.length, { files: chosen.reduce((n, s) => n + s.files, 0), range });
  });
  async function confirmDelete() {
    deleting = true;
    deleteError = null;
    const ok = await stats.deleteExtractSessions(chosen);
    deleting = false;
    if (!ok) { deleteError = "La suppression a échoué : rien n'a été supprimé. Réessayez."; return; }
    picked = new Set();
    anchor = null;
    confirmOpen = false;
  }
</script>

{#if !hasExtractData}
  <DashEmpty
    label="Aucune extraction enregistrée"
    sub={"Les statistiques apparaîtront après la première extraction de sous-titres (bouton « Extraire »)."}
  />
{:else}
  <StatsPage label="Statistiques d'extraction">
    <div class="spg-kpis">
      <KpiCard hero label="Pistes extraites" value={fmtInt(totalTracksExtracted)} num={{ value: totalTracksExtracted }} note={plural(extractSessions.length, "session")} spark={chrono.map((s) => s.tracks)} />
      <KpiCard hero label="Fichiers traités" value={fmtInt(totalExtractedFiles)} num={{ value: totalExtractedFiles }} note={showSuccess ? `sur ${fmtInt(totalExtractLaunched)} lancés` : undefined} />
      <KpiCard
        hero
        label="Taux de succès"
        value={showSuccess && totalExtractLaunched > 0 ? frPct(successRate, 0) : "—"}
        note={showSuccess ? undefined : "non daté : affiché sur « Tout »"}
      />
      <KpiCard hero label="Pistes par fichier" value={frNum(avgTracksPerFile, 1)} note="en moyenne" />
    </div>

    <div class="spg-minor">
      <span class="mi"><span class="mi-l">Dernière session</span><span class="mi-v">{last ? formatDateTimeFr(last.date) : "—"}</span>{#if last}<span class="mi-n">{plural(last.files, "fichier")} · {plural(last.tracks, "piste")}</span>{/if}</span>
      <span class="mi"><span class="mi-l">Record</span><span class="mi-v">{plural(maxTracks, "piste")}</span><span class="mi-n">en une session</span></span>
      <span class="mi-foot">{v.periodFiltered ? v.periodLabel.toLowerCase() : "tout l'historique"}</span>
    </div>

    <div class="spg-row spg-grow" style:--cols="minmax(0, 1fr) minmax(0, 1fr)">
      <StatPanel fill title="Pistes extraites par session" sub="ordre chronologique">
        {#if chrono.length}
          <div class="spg-fill" bind:clientWidth={chartW} bind:clientHeight={chartH}>
            <div>
              <svg class="cols" width={chartW} height={chartH} role="img" aria-label="Pistes extraites par session, de la plus ancienne à la plus récente">
                <line class="cols-base" x1="0" x2={chartW} y1={chartH - AXIS + 0.5} y2={chartH - AXIS + 0.5} />
                {#each cols as c, i (c.s.date + i)}
                  <rect class="cols-bar" x={c.x} y={c.y} width={c.w} height={c.h} rx="2">
                    <title>{formatDateTimeFr(c.s.date)} : {plural(c.s.tracks, "piste")}, {plural(c.s.files, "fichier")}</title>
                  </rect>
                {/each}
                <text class="cols-lbl" x="0" y={chartH - 4}>{axisFirst}</text>
                {#if chrono.length > 1}<text class="cols-lbl" x={chartW} y={chartH - 4} text-anchor="end">{axisLast}</text>{/if}
              </svg>
            </div>
          </div>
        {:else}
          <p class="spg-none">Aucune session sur cette période.</p>
        {/if}
      </StatPanel>

      <StatPanel fill title="Toutes les sessions">
        {#snippet actions()}
          <SelectionActions count={chosen.length} noun="session" sub={plural(extractSessions.length, "session")}
            onclear={() => { picked = new Set(); anchor = null; }} ondelete={() => { deleteError = null; confirmOpen = true; }} />
        {/snippet}
        {#if extractSessions.length}
          <div class="dt-wrap spg-scroll">
            <table class="dt">
              <thead>
                <tr>
                  <th class="dt-sel"><SelCheck state={selectionState(sel, order)} label="Sélectionner toutes les sessions affichées" ontoggle={() => (picked = toggleAll(sel, order))} /></th>
                  <th aria-sort={ariaSort("date")}><SortButton label="Date" active={sortCol === "date"} dir={sortDir} onsort={() => toggleSort("date")} /></th>
                  <th class="dt-r" aria-sort={ariaSort("files")}><SortButton label="Fichiers" active={sortCol === "files"} dir={sortDir} onsort={() => toggleSort("files")} /></th>
                  <th class="spg-bar" aria-sort={ariaSort("tracks")}><SortButton label="Pistes extraites" active={sortCol === "tracks"} dir={sortDir} onsort={() => toggleSort("tracks")} /></th>
                </tr>
              </thead>
              <tbody>
                {#each sortedSessions as s, i (s.date + i)}
                  <tr class:dt-hl={s === last} class:spg-idle={s.tracks <= 0} class:dt-picked={sel.has(keyOf(s))} oncontextmenu={(e) => openRowMenu(e, s)}>
                    <td class="dt-sel"><SelCheck state={sel.has(keyOf(s)) ? "all" : "none"} label="Sélectionner la session du {formatDateTimeFr(s.date)}" ontoggle={(sh) => onRow(s, sh)} /></td>
                    <td class="dt-text">{formatDateTimeFr(s.date)}</td>
                    <td class="dt-r">{s.files}</td>
                    <td class="spg-bar"><BarCell pct={(s.tracks / maxTracks) * 100} label={plural(s.tracks, "piste")} /></td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {:else}
          <p class="spg-none">Aucune session sur cette période.</p>
        {/if}
      </StatPanel>
    </div>
  </StatsPage>
  <HistoryRowMenu menu={rowMenu} onclose={() => (rowMenu = null)} noun="session" count={chosen.length} total={order.length}
    copyLabel={chosen.length > 1 ? "Copier les lignes" : "Copier la ligne"} copyText={() => chosen.map(rowText).join("\n")}
    onselectAll={() => (picked = new Set(order))} onclear={() => { picked = new Set(); anchor = null; }}
    ondelete={() => { deleteError = null; confirmOpen = true; }} />
  {#if confirmOpen && chosen.length}
    <DeleteConfirm
      {copy}
      items={chosen.map((s) => `${formatDateTimeFr(s.date)} · ${plural(s.files, "fichier")} · ${plural(s.tracks, "piste")}`)}
      busy={deleting}
      error={deleteError}
      onconfirm={confirmDelete}
      oncancel={() => { if (!deleting) confirmOpen = false; }}
    />
  {/if}
{/if}

<style>
  .cols { display: block; overflow: visible; }
  .cols-base { stroke: var(--color-border); stroke-width: 1; }
  .cols-bar { fill: var(--color-accent); opacity: 0.8; }
  .cols-bar:hover { opacity: 1; }
  .cols-lbl { fill: var(--color-subtext2); font-size: var(--fs-2xs); }
</style>
