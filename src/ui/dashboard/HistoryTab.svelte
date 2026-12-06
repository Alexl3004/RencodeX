<!--
  HistoryTab.svelte — Statistiques › Historique des encodages (direction Studio, comme Statistiques › Encodage) :
  bandeau des chiffres principaux (sessions, dernière session, les deux records), ligne compacte des cumuls, puis le
  tableau de toutes les sessions, qui prend toute la hauteur restante et défile dans son bloc (tri par colonne conservé).
  Cases à cocher (Maj + clic : plage) puis « Supprimer… » dans l'en-tête du bloc : suppression définitive après confirmation.
-->
<script lang="ts">
  import type { EncodeSession, FileRecord } from "#lib/stores/app/stats.svelte";
  import { stats } from "#lib/stores/app/stats.svelte";
  import { statsView as v } from "#lib/stores/app/statsView.svelte";
  import { deleteCopy, pruneSelection, selectionState, toggleAll, toggleRow } from "#lib/stores/app/historyDelete";
  import { formatDateTimeFr, formatSize, formatTime, formatVariation, frNum, frPct } from "#lib/utils";
  import { noGainSessions } from "#lib/stores/app/noGainSessions.svelte";
  import DashEmpty from "./parts/DashEmpty.svelte";
  import SortButton from "./parts/SortButton.svelte";
  import StatsPage from "./parts/StatsPage.svelte";
  import KpiCard from "./charts/KpiCard.svelte";
  import StatPanel from "./charts/StatPanel.svelte";
  import BarCell from "./charts/BarCell.svelte";
  import SelCheck from "./parts/SelCheck.svelte";
  import SelectionActions from "./parts/SelectionActions.svelte";
  import { Switch } from "#components/base";
  import DeleteConfirm from "./parts/DeleteConfirm.svelte";
  import HistoryRowMenu from "#components/menus/HistoryRowMenu.svelte";
  import { menuPoint } from "#components/menus/menuPoint";
  import { VirtualRows } from "#lib/actions/virtualRows.svelte";

  let {
    hasData,
    lastSession,
    recordHeaviest,
    recordBestRatio,
    encodeSessions,
  }: {
    hasData: boolean;
    lastSession: EncodeSession | null;
    recordHeaviest: FileRecord | null;
    recordBestRatio: FileRecord | null;
    encodeSessions: EncodeSession[];
  } = $props();

  const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
  const shortDay = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  const codecLabel = (c?: string) => (c === "mixed" ? "H.265 + H.264" : c === "h264" ? "H.264" : "H.265");
  const hasVmaf = (s: EncodeSession) => s.quality_metric === "vmaf" && s.quality_score !== undefined;

  let chrono = $derived([...encodeSessions].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()));
  let totals = $derived({
    files: encodeSessions.reduce((n, s) => n + s.files, 0),
    saved: encodeSessions.reduce((n, s) => n + Math.max(0, s.saved_mb), 0),
    secs: encodeSessions.reduce((n, s) => n + Math.max(0, s.encode_secs || 0), 0),
  });
  let maxSaved = $derived(Math.max(1, ...encodeSessions.map((s) => s.saved_mb)));
  let anyVmaf = $derived(encodeSessions.some(hasVmaf));

  type SortCol = "date" | "files" | "saved_mb" | "ratio_pct" | "encode_secs";
  type SortDir = "asc" | "desc";
  let sortCol = $state<SortCol>("date");
  let sortDir = $state<SortDir>("desc");

  function toggleSort(col: SortCol) {
    if (sortCol === col) sortDir = sortDir === "asc" ? "desc" : "asc";
    else { sortCol = col; sortDir = "desc"; }
  }
  const ariaSort = (col: SortCol) => (sortCol === col ? (sortDir === "asc" ? "ascending" : "descending") : undefined);

  // Sessions sans gain (copies / remux, taille inchangée) : masquables, préférence partagée avec le tableau de bord.
  const hideNoGain = $derived(noGainSessions.hidden);
  const setHideNoGain = (on: boolean) => noGainSessions.setHidden(on);
  let noGainCount = $derived(encodeSessions.filter((s) => s.saved_mb <= 0).length);

  let sortedSessions = $derived(
    [...encodeSessions].filter((s) => !hideNoGain || s.saved_mb > 0).sort((a, b) => {
      const av = sortCol === "date" ? new Date(a.date).getTime() : a[sortCol];
      const bv = sortCol === "date" ? new Date(b.date).getTime() : b[sortCol];
      return sortDir === "asc" ? av - bv : bv - av;
    }),
  );

  // ── Virtualisation : seules les lignes proches de la zone visible sont montées ──
  const vr = new VirtualRows(() => sortedSessions.length);
  let shown = $derived(sortedSessions.slice(vr.win.start, vr.win.end));
  let colCount = $derived(anyVmaf ? 8 : 7);
  // Nouveau tri ou nouveau filtre : retour en haut du tableau.
  $effect(() => {
    void [sortCol, sortDir, hideNoGain];
    vr.toTop();
  });

  // ── Sélection et suppression ────────────────────────────────────────────
  const keyOf = (s: EncodeSession) => `${s.date}|${s.files}`;
  let picked = $state<Set<string>>(new Set());
  let anchor: string | null = null;
  let order = $derived(sortedSessions.map(keyOf));
  // Les lignes qui sortent de la vue (filtre de période, suppression) quittent aussi la sélection.
  let sel = $derived(pruneSelection(picked, order));
  let chosen = $derived(sortedSessions.filter((s) => sel.has(keyOf(s))));
  let confirmOpen = $state(false);
  let deleting = $state(false);
  let deleteError = $state<string | null>(null);

  function onRow(s: EncodeSession, shift: boolean) {
    const r = toggleRow(sel, keyOf(s), order, anchor, shift);
    picked = r.sel;
    anchor = r.anchor;
  }
  // Clic droit sur une ligne : non cochée → elle seule est sélectionnée (comme l'Explorateur), puis le menu.
  let rowMenu = $state<{ x: number; y: number; title: string; info: string } | null>(null);
  function openRowMenu(e: MouseEvent, s: EncodeSession) {
    e.preventDefault();
    const k = keyOf(s);
    if (!sel.has(k)) { picked = new Set([k]); anchor = k; }
    rowMenu = { ...menuPoint(e), title: `Session du ${formatDateTimeFr(s.date)}`, info: `${plural(s.files, "fichier")} · ${formatSize(s.saved_mb)} économisés` };
  }
  /** Lignes copiées : colonnes séparées par des tabulations (se collent telles quelles dans un tableur). */
  const rowText = (s: EncodeSession) => [formatDateTimeFr(s.date), plural(s.files, "fichier"), formatSize(s.saved_mb), formatVariation(s.ratio_pct), s.encode_secs > 0 ? formatTime(s.encode_secs) : "—", codecLabel(s.video_codec)].join("\t");
  const dayFmt = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" });
  let copy = $derived.by(() => {
    const t = chosen.map((s) => new Date(s.date).getTime());
    const range: [string, string] | undefined = t.length ? [dayFmt(new Date(Math.min(...t)).toISOString()), dayFmt(new Date(Math.max(...t)).toISOString())] : undefined;
    return deleteCopy("encode", chosen.length, { files: chosen.reduce((n, s) => n + s.files, 0), range });
  });
  async function confirmDelete() {
    deleting = true;
    deleteError = null;
    const ok = await stats.deleteEncodeSessions(chosen);
    deleting = false;
    if (!ok) { deleteError = "La suppression a échoué : rien n'a été supprimé. Réessayez."; return; }
    picked = new Set();
    anchor = null;
    confirmOpen = false;
  }
</script>

{#if !hasData}
  <DashEmpty label="Aucun historique disponible" sub="L'historique se remplit à chaque encodage terminé." />
{:else}
  <StatsPage label="Historique des encodages">
    <div class="spg-kpis">
      <KpiCard hero label="Sessions" value={String(encodeSessions.length)} num={{ value: encodeSessions.length }} note={plural(totals.files, "fichier")} spark={chrono.slice(-30).map((s) => s.ratio_pct)} />
      <KpiCard
        hero
        label="Dernière session"
        value={lastSession ? formatSize(lastSession.saved_mb) : "—"}
        delta={lastSession ? formatVariation(lastSession.ratio_pct) : undefined}
        note={lastSession ? `${shortDay(lastSession.date)} · ${plural(lastSession.files, "fichier")}` : undefined}
      />
      <KpiCard
        hero
        label="Fichier le plus lourd"
        value={recordHeaviest ? formatSize(recordHeaviest.original_mb) : "—"}
        delta={recordHeaviest ? `→ ${formatSize(recordHeaviest.encoded_mb)}` : undefined}
        note={recordHeaviest?.name}
      />
      <KpiCard
        hero
        label="Meilleure compression"
        value={recordBestRatio ? `−${frPct(recordBestRatio.ratio_pct)}` : "—"}
        delta={recordBestRatio ? `${formatSize(recordBestRatio.original_mb)} → ${formatSize(recordBestRatio.encoded_mb)}` : undefined}
        note={recordBestRatio?.name}
      />
    </div>

    <div class="spg-minor">
      <span class="mi"><span class="mi-l">Fichiers encodés</span><span class="mi-v">{totals.files}</span></span>
      <span class="mi"><span class="mi-l">Économisé</span><span class="mi-v">{formatSize(totals.saved)}</span></span>
      <span class="mi"><span class="mi-l">Temps d'encodage</span><span class="mi-v">{totals.secs > 0 ? formatTime(totals.secs) : "—"}</span></span>
      <span class="mi-foot">{v.isFiltered ? v.filterLabel : "tout l'historique"} · courbe : compression des 30 dernières sessions</span>
    </div>

    <div class="spg-row spg-grow">
      <StatPanel fill title="Toutes les sessions">
        {#snippet actions()}
          {#if noGainCount > 0}
            <label class="hist-hide" title="Copies et remux : la taille ne change pas">
              <span>Masquer les sessions sans gain ({noGainCount})</span>
              <Switch checked={hideNoGain} onchange={setHideNoGain} label="Masquer les sessions sans gain" />
            </label>
          {/if}
          <SelectionActions count={chosen.length} noun="session" sub={hideNoGain ? "la plus récente surlignée" : "la plus récente surlignée · sans gain : grisées"}
            onclear={() => { picked = new Set(); anchor = null; }} ondelete={() => { deleteError = null; confirmOpen = true; }} />
        {/snippet}
        {#if encodeSessions.length}
          <div class="dt-wrap spg-scroll" {@attach vr.attach}>
            <table class="dt" aria-rowcount={sortedSessions.length + 1}>
              <thead>
                <tr>
                  <th class="dt-sel"><SelCheck state={selectionState(sel, order)} label="Sélectionner toutes les sessions affichées" ontoggle={() => (picked = toggleAll(sel, order))} /></th>
                  <th aria-sort={ariaSort("date")}><SortButton label="Date" active={sortCol === "date"} dir={sortDir} onsort={() => toggleSort("date")} /></th>
                  <th class="dt-r" aria-sort={ariaSort("files")}><SortButton label="Fichiers" active={sortCol === "files"} dir={sortDir} onsort={() => toggleSort("files")} /></th>
                  <th class="spg-bar" aria-sort={ariaSort("saved_mb")}><SortButton label="Économisé" active={sortCol === "saved_mb"} dir={sortDir} onsort={() => toggleSort("saved_mb")} /></th>
                  <th class="dt-r" aria-sort={ariaSort("ratio_pct")}><SortButton label="Variation" active={sortCol === "ratio_pct"} dir={sortDir} onsort={() => toggleSort("ratio_pct")} /></th>
                  <th class="dt-r" aria-sort={ariaSort("encode_secs")}><SortButton label="Durée" active={sortCol === "encode_secs"} dir={sortDir} onsort={() => toggleSort("encode_secs")} /></th>
                  {#if anyVmaf}<th class="dt-r">VMAF</th>{/if}
                  <th class="dt-r">Codec</th>
                </tr>
              </thead>
              <tbody>
                {#if vr.win.padTop > 0}<tr class="dt-pad" aria-hidden="true"><td colspan={colCount} style:height="{vr.win.padTop}px"></td></tr>{/if}
                {#each shown as s, j (s.date + (vr.win.start + j))}
                  <tr aria-rowindex={vr.win.start + j + 2} class:dt-hl={s === lastSession} class:spg-idle={s.saved_mb <= 0} class:dt-picked={sel.has(keyOf(s))} oncontextmenu={(e) => openRowMenu(e, s)}>
                    <td class="dt-sel"><SelCheck state={sel.has(keyOf(s)) ? "all" : "none"} label="Sélectionner la session du {formatDateTimeFr(s.date)}" ontoggle={(sh) => onRow(s, sh)} /></td>
                    <td class="dt-text">{formatDateTimeFr(s.date)}</td>
                    <td class="dt-r">{s.files}</td>
                    <td class="spg-bar"><BarCell pct={(Math.max(0, s.saved_mb) / maxSaved) * 100} label={formatSize(s.saved_mb)} /></td>
                    <td class="dt-r">{formatVariation(s.ratio_pct)}</td>
                    <td class="dt-r">{s.encode_secs > 0 ? formatTime(s.encode_secs) : "—"}</td>
                    {#if anyVmaf}<td class="dt-r">{hasVmaf(s) ? frNum(s.quality_score ?? 0, 1) : "—"}</td>{/if}
                    <td class="dt-r">{codecLabel(s.video_codec)}</td>
                  </tr>
                {/each}
                {#if vr.win.padBottom > 0}<tr class="dt-pad" aria-hidden="true"><td colspan={colCount} style:height="{vr.win.padBottom}px"></td></tr>{/if}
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
      items={chosen.map((s) => `${formatDateTimeFr(s.date)} · ${plural(s.files, "fichier")} · ${formatSize(s.saved_mb)}`)}
      busy={deleting}
      error={deleteError}
      onconfirm={confirmDelete}
      oncancel={() => { if (!deleting) confirmOpen = false; }}
    />
  {/if}
{/if}

<style>
  .hist-hide { display: flex; align-items: center; gap: var(--sp-3); margin-right: var(--sp-5); font-size: var(--fs-2xs); color: var(--color-subtext); white-space: nowrap; }
</style>
