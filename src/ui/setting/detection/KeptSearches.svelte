<!-- KeptSearches.svelte — Paramètres › Détection › Recherches gardées : une ligne par titre déjà cherché sur TMDB, à filtrer et à
     supprimer une par une ou par sélection (cases, Maj+clic, Ctrl+A, Suppr), et à ouvrir sur TMDB (bouton de la ligne ou clic droit). La liste occupe la hauteur libre, seules les lignes visibles sont
     dans la page (jusqu'à 5 000) ; la dernière ligne, réservée, dit la sélection ou le résultat de l'action. -->
<script lang="ts">
  import { onMount, tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { Copy, ExternalLink, ListChecks, SquareCheck, Trash2, X } from "@lucide/svelte";
  import { Button, EmptyState, Menu, MenuItem, MenuSeparator, SearchField, Segmented } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import { clearConfirm } from "#lib/stores/app/clearConfirm.svelte";
  import { openTmdbPage } from "#lib/inspector/detectionActions";
  import { detectionSettings as d } from "#lib/stores/prefs/detectionSettings.svelte";
  import { detectionHistory } from "#lib/stores/prefs/detectionHistory.svelte";
  import {
    KEPT_FILTERS, KIND_LABELS, deletedLine, filterKept, foundDetail, keptStatus, keyRange, namesLine, queryLabel, searchedDay, shortDay, tmdbPage,
    type KeptFilter, type KeptSearch,
  } from "#lib/stores/prefs/keptSearches";
  import { cueWindow } from "#lib/sync/cueListWindow";

  const ROW_H = 36;
  /** La réponse est écrite dans la base juste après son affichage. */
  const WRITE_DELAY_MS = 600;

  let root = $state<HTMLElement | null>(null);
  let list = $state<HTMLElement | null>(null);
  let query = $state("");
  let filter = $state<KeptFilter>("all");
  let scrollTop = $state(0);
  let viewH = $state(0);
  /** Résultat de la dernière suppression, jusqu'à l'action suivante. */
  let said = $state<{ text: string; bad?: boolean } | null>(null);
  let anchor: string | null = null;
  let shift = false;
  const picked = new SvelteSet<string>();

  onMount(() => void d.loadKept());
  // Un titre cherché pendant que la page est ouverte rejoint la liste.
  const lastRequest = $derived(detectionHistory.entries[0]?.id);
  let seen: number | undefined = detectionHistory.entries[0]?.id;
  $effect(() => {
    if (lastRequest === seen) return;
    seen = lastRequest;
    const t = setTimeout(() => void d.loadKept(), WRITE_DELAY_MS);
    return () => clearTimeout(t);
  });

  const rows = $derived(d.kept ?? []);
  const shown = $derived(filterKept(rows, filter, query));
  const win = $derived(cueWindow({ total: shown.length, scrollTop, viewH, rowH: ROW_H }));
  const now = $derived.by(() => { void rows; return new Date(); });
  const chosen = $derived(rows.filter((r) => picked.has(r.key)).map((r) => r.key));
  const chosenShown = $derived(shown.filter((r) => picked.has(r.key)).length);
  const status = $derived(
    said ?? (d.statsError ? { text: d.statsError, bad: true }
    : { text: keptStatus({ total: rows.length, shown: shown.length, selected: chosen.length, hidden: chosen.length - chosenShown }, d.config), bad: false }),
  );

  function flip(key: string) {
    said = null;
    if (!picked.delete(key)) picked.add(key);
    anchor = key;
  }
  function toggle(input: HTMLInputElement, key: string) {
    if (shift) { said = null; keyRange(shown, anchor, key).forEach((k) => picked.add(k)); anchor = key; }
    else flip(key);
    input.checked = picked.has(key);
  }
  function toggleAll(on: boolean) {
    said = null;
    for (const r of shown) { if (on) picked.add(r.key); else picked.delete(r.key); }
  }
  function setFilter(id: KeptFilter) { filter = id; said = null; toTop(); }
  function toTop() { said = null; if (list) list.scrollTop = 0; }

  async function finish(n: number | null) {
    said = n === null ? { text: "Suppression impossible : le détail est dans le journal.", bad: true } : { text: deletedLine(n) };
    if (n !== null) for (const k of [...picked]) if (!rows.some((r) => r.key === k)) picked.delete(k);
    // La ligne supprimée emportait le focus : le clavier reste dans la liste.
    await tick();
    if (!root?.contains(document.activeElement)) list?.focus({ preventScroll: true });
  }
  const remove = async (keys: readonly string[]) => { if (keys.length > 0 && !d.clearing) await finish(await d.deleteKept(keys)); };
  /** Rien n'est supprimé sans confirmation : une ligne, la sélection ou toute la liste. */
  async function askRemove(keys: readonly string[]) {
    if (keys.length === 0 || d.clearing) return;
    const wanted = new Set(keys);
    if (await clearConfirm.ask("kept", keys.length, namesLine(rows.filter((r) => wanted.has(r.key))))) await remove(keys);
  }
  async function removeAll() {
    if (rows.length > 0 && !d.clearing && (await clearConfirm.ask("kept-all", rows.length))) await finish(await d.clearCache());
  }

  // ── Clic droit : une recherche, ou la liste (en-tête, vide) ──
  let ctx = $state<{ x: number; y: number; row: KeptSearch | null } | null>(null);
  function openCtx(e: MouseEvent, row: KeptSearch | null) {
    e.preventDefault();
    e.stopPropagation();
    ctx = { ...menuPoint(e), row };
  }
  /** L'action d'abord : elle lit la ligne du menu, qui n'existe plus une fois fermé. */
  const act = (fn: () => void) => { try { fn(); } finally { ctx = null; } };
  async function openPage(r: KeptSearch) {
    said = (await openTmdbPage(tmdbPage(r).url)) ? null : { text: "Page TMDB impossible à ouvrir : le détail est dans le journal.", bad: true };
  }
  async function copyTitle(r: KeptSearch) {
    try { await navigator.clipboard.writeText(r.query_title); said = { text: `« ${r.query_title} » copié.` }; }
    catch { said = { text: "Copie impossible.", bad: true }; }
  }

  /** Raccourcis de la liste, avant ceux de la file d'attente (Suppr y retire des fichiers). */
  function onKey(e: KeyboardEvent) {
    const t = e.target;
    if (!(t instanceof HTMLElement) || !root?.contains(t) || t.matches("input[type=search]")) return;
    if (e.key === "Delete") void askRemove(chosen);
    else if (e.key === "Escape" && picked.size > 0) { picked.clear(); said = null; }
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a") toggleAll(true);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
</script>

<svelte:window onkeydowncapture={onKey} />

{#if ctx}
  {@const r = ctx.row}
  <Menu x={ctx.x} y={ctx.y} label={r ? queryLabel(r) : "Recherches gardées"} class="ctx-menu" onclose={() => (ctx = null)}>
    {#if r}
      <div class="ctx-filename"><span class="truncate" title={queryLabel(r)}>{queryLabel(r)}</span></div>
      <div class="ctx-detect-info">{r.title ? `${r.title} ${foundDetail(r)}` : "Rien trouvé"}</div>
      <MenuSeparator />
      <MenuItem onclick={() => act(() => void openPage(r))}><ExternalLink class="ico-sm shrink-0" />{tmdbPage(r).label}</MenuItem>
      <MenuItem onclick={() => act(() => void copyTitle(r))}><Copy class="ico-sm shrink-0" />Copier le titre cherché</MenuItem>
      <MenuSeparator />
      <MenuItem onclick={() => act(() => flip(r.key))}><SquareCheck class="ico-sm shrink-0" />{picked.has(r.key) ? "Décocher" : "Cocher"}</MenuItem>
    {/if}
    <MenuItem hint="Ctrl+A" disabled={shown.length === 0} onclick={() => act(() => toggleAll(true))}><ListChecks class="ico-sm shrink-0" />Tout cocher</MenuItem>
    <MenuSeparator />
    {#if r}
      <MenuItem danger disabled={d.clearing} onclick={() => act(() => void askRemove([r.key]))}><Trash2 class="ico-sm shrink-0" />Supprimer cette recherche</MenuItem>
    {/if}
    <MenuItem danger hint="Suppr" disabled={chosen.length === 0 || d.clearing} onclick={() => act(() => void askRemove(chosen))}>
      <Trash2 class="ico-sm shrink-0" />{chosen.length > 0 ? `Supprimer la sélection (${chosen.length})` : "Supprimer la sélection"}
    </MenuItem>
  </Menu>
{/if}

<div class="ks" bind:this={root}>
  <div class="ks-bar">
    <SearchField class="ks-search" label="Filtrer par titre" placeholder="Filtrer par titre" bind:value={query} oninput={toTop} />
    <Segmented options={KEPT_FILTERS} value={filter} label="Recherches affichées" onchange={setFilter} />
    <Button variant="danger" class="ks-del" disabled={chosen.length === 0 || d.clearing} onclick={() => askRemove(chosen)}>{chosen.length > 0 ? `Supprimer (${chosen.length})` : "Supprimer"}</Button>
    <Button variant="secondary" disabled={rows.length === 0 || d.clearing} title="Supprime toutes les recherches gardées, même masquées par le filtre" onclick={removeAll}>Tout vider</Button>
  </div>

  <div class="ks-list" role="group" aria-label="Recherches gardées" tabindex="-1" style:--ks-row="{ROW_H}px"
    oncontextmenu={(e) => openCtx(e, null)} bind:this={list} bind:clientHeight={viewH} onscroll={(e) => (scrollTop = e.currentTarget.scrollTop)}>
    <div class="ks-row ks-head">
      <label class="ks-pick">
        <input type="checkbox" aria-label="Tout sélectionner" disabled={shown.length === 0} checked={chosenShown > 0 && chosenShown === shown.length}
          indeterminate={chosenShown > 0 && chosenShown < shown.length} onchange={(e) => toggleAll(e.currentTarget.checked)} />
        <span>Titre cherché</span><span>Œuvre trouvée</span><span class="ks-wide">Type</span><span class="ks-wide">Cherché</span><span>Gardé jusqu'au</span>
      </label>
    </div>
    {#if shown.length === 0}
      {#if d.kept === null}
        {#if !d.statsError}<EmptyState title="Lecture des recherches gardées…" busy delay={200} />{/if}
      {:else if rows.length === 0}
        <EmptyState title="Aucune recherche gardée" description="Ajoutez des fichiers : chaque titre cherché sur TMDB sera gardé ici." />
      {:else}
        <EmptyState title="Aucune recherche ne correspond" description="Changez le texte ou le filtre." />
      {/if}
    {:else}
      <div style:height="{win.padTop}px" aria-hidden="true"></div>
      {#each shown.slice(win.start, win.end) as r (r.key)}
        {@const on = picked.has(r.key)}
        {@const label = queryLabel(r)}
        {@const page = tmdbPage(r)}
        <div class={["ks-row", on && "ks-row--on"]} role="presentation" oncontextmenu={(e) => openCtx(e, r)}>
          <label class="ks-pick">
            <input type="checkbox" checked={on} aria-label={`Sélectionner ${label}`} onclick={(e) => (shift = e.shiftKey)} onchange={(e) => toggle(e.currentTarget, r.key)} />
            <span title={label}>{label}</span>
            {#if r.title}
              <span title={`${r.title} ${foundDetail(r)}`}>{r.title} <span class="ks-sub">{foundDetail(r)}</span></span>
            {:else}
              <span class="ks-none">{r.found ? "À redemander à TMDB" : "Rien trouvé"}</span>
            {/if}
            <span class="ks-sub ks-wide">{KIND_LABELS[r.kind]}</span>
            <span class="ks-sub ks-wide">{searchedDay(r.fetched_at, now)}</span>
            <span class="ks-sub">{shortDay(r.expires_at, now)}</span>
          </label>
          <Button variant="ghost" size="sm" class="ks-act" title={page.label} aria-label={`${page.label} : ${label}`} onclick={() => void openPage(r)}>
            <ExternalLink class="ico-sm" aria-hidden="true" />
          </Button>
          <Button variant="ghost" size="sm" class="ks-act ks-x" title="Supprimer cette recherche" aria-label={`Supprimer ${label}`} disabled={d.clearing} onclick={() => askRemove([r.key])}>
            <X class="ico-sm" aria-hidden="true" />
          </Button>
        </div>
      {/each}
      <div style:height="{win.padBottom}px" aria-hidden="true"></div>
    {/if}
  </div>
  <p class={["ks-status", status.bad && "ks-status--bad"]} role="status" title={status.text}>{status.text}</p>
</div>

<style>
  .ks { flex: 1 0 auto; display: flex; flex-direction: column; min-width: 0; gap: var(--sp-5); font-size: var(--fs-sm); color: var(--color-text); }
  .ks-bar { display: flex; align-items: center; gap: var(--sp-5); }
  .ks-bar :global(.ks-search) { flex: 1 1 0; }
  /* Même largeur avec ou sans nombre. */
  .ks-bar :global(.btn.ks-del) { min-width: calc(var(--ctl-h-lg) * 3 + var(--sp-4)); }
  /* Texte rouge à même la carte : plus lisible que sur le fond d'un bouton, sur tous les thèmes clairs. */
  .ks-bar :global(.btn.ks-del:not(:hover)) { background-color: transparent; }
  .ks-list {
    flex: 1 1 0; min-height: calc(var(--ks-row) * 6); overflow-y: scroll; outline: none;
    background: var(--color-layer-0); border: 1px solid var(--color-border); border-radius: var(--r-ctl);
  }
  .ks-row {
    display: grid; grid-template-columns: 16px minmax(0, 1.15fr) minmax(0, 1.4fr) 104px 96px 112px var(--ctl-h-sm) var(--ctl-h-sm); align-items: center;
    column-gap: var(--sp-5); box-sizing: border-box; height: var(--ks-row); padding: 0 var(--sp-4) 0 var(--sp-5); border-bottom: 1px solid var(--color-border);
  }
  .ks-row:hover { background: var(--row-hover); }
  .ks-row--on, .ks-row--on:hover { background: var(--row-selected); }
  .ks-head, .ks-head:hover { position: sticky; top: 0; z-index: 1; font-size: var(--fs-xs); color: var(--color-subtext); background: var(--color-layer-1); }
  .ks-pick { grid-column: 1 / -3; display: grid; grid-template-columns: subgrid; align-items: center; height: 100%; user-select: none; }
  .ks-pick > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ks-pick input { width: 16px; height: 16px; margin: 0; }
  .ks-sub { color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .ks-none { color: var(--color-warning); }
  .ks-row :global(.btn.ks-act) { width: var(--ctl-h-sm); padding: 0; color: var(--color-subtext); }
  .ks-row :global(.btn.ks-act + .btn.ks-act) { margin-left: calc(-1 * var(--sp-4)); }
  .ks-row :global(.btn.ks-act:hover) { color: var(--color-text); }
  .ks-row :global(.btn.ks-x:hover) { color: var(--color-danger); }
  .ks-status { margin: 0; min-height: 1.42em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .ks-status--bad { color: var(--color-danger); }
  /* Étroit : le champ prend sa ligne ; type et date de recherche laissent la place aux titres. */
  @container win (max-width: 760px) {
    .ks-bar { flex-wrap: wrap; }
    .ks-bar :global(.ks-search) { flex: 1 0 100%; }
    .ks-bar :global(.btn.ks-del) { margin-left: auto; }
    .ks-row { grid-template-columns: 16px minmax(0, 1fr) minmax(0, 1fr) 112px var(--ctl-h-sm) var(--ctl-h-sm); }
    .ks-wide { display: none; }
  }
</style>
