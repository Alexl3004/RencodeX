<!--
  TrackLines — pistes d'un fichier, ou d'un groupe de fichiers aux mêmes pistes (`cells`, voir TrackGroups), à lire au premier regard :
  · la vidéo sur une ligne, puis « Audio » et « Sous-titres » ;
  · une ligne par piste : case « garder », langue en toutes lettres et rôles (« Par défaut », « Forcés »), format, puis étoile
    (par défaut) et drapeau (forcée) à basculer d'un clic. Le titre n'est écrit que s'il apprend quelque chose (`lineTitle`) ;
  · une piste retirée reste à sa place, décochée et estompée ;
  · clic (ou Entrée) : ouvre / referme les réglages de la piste (`detail`) sous sa ligne ; ↑ / ↓ changent de ligne ;
  · double-clic ou F2 : renommer (`onRename`) ; clic droit : menu du parent (`onContextMenu`) ;
  · ordre de sortie : poignée au survol (glisser, au pointeur) ou Alt+↑ / Alt+↓, au sein d'un type.
  Mode « avant » : état de la source ; « diff » : une phrase par écart sous la ligne. Textes : `trackLinesModel.ts`.
  Composant de présentation : aucun accès aux stores.
-->
<script lang="ts">
  import { ArrowLeft, Ellipsis, GripVertical, TriangleAlert } from "@lucide/svelte";
  import { tick, type Snippet } from "svelte";
  import { Button } from "#components/base";
  import PagedBox from "#components/fiche/PagedBox.svelte";
  import { KIND_LABEL, flagValue, isExcluded, warningTip, type PisteCardMode, type TrackFlag } from "#lib/inspector/pisteCardModel";
  import type { PisteExtraCells } from "#lib/inspector/pisteColumns";
  import { shortDelay } from "#lib/inspector/syncEntries";
  import { computeDelta } from "#lib/inspector/trackDelta";
  import { changeLines, lineFormat, lineLang, lineRoles, lineTitle } from "#lib/inspector/trackLinesModel";
  import type { GroupCell } from "#lib/inspector/trackGroupsModel";
  import type { TrackView } from "#lib/inspector/tracksModel";
  import TrackFlagToggle from "./TrackFlagToggle.svelte";

  type Kind = "audio" | "subtitle";

  let { tracks, mode, before, cells, extras, editable, whole, reorderable, opened, inline, onToggle, onIncludedChange, onFlagChange, onRename, onMove, onContextMenu, warningsOf, label, detail, subtitleActions, externals, externalCount = 0, columns = false, corner }: {
    /** Pistes à afficher, dans l'ordre de sortie. */
    tracks: readonly TrackView[];
    mode: PisteCardMode;
    before: ReadonlyMap<number, TrackView>;
    /** Groupe de fichiers : ce qui diffère de l'un à l'autre, par index de flux (les notes remplacent celles du mode « diff »). */
    cells?: ReadonlyMap<number, GroupCell>;
    /** Résolution de la vidéo (colonne Canaux du modèle), par index de flux. */
    extras?: ReadonlyMap<number, PisteExtraCells>;
    editable: boolean;
    /** Liste complète (ni filtre, ni piste isolée) : titres de type toujours présents. */
    whole: boolean;
    reorderable: boolean;
    /** Piste dont les réglages sont ouverts. */
    opened: number | null;
    /** Réglages sous la ligne ; faux : le parent les montre à côté, la ligne n'est que choisie. */
    inline: boolean;
    onToggle: (index: number) => void;
    onIncludedChange: (track: TrackView, included: boolean) => void;
    onFlagChange: (track: TrackView, flag: TrackFlag, value: boolean) => void;
    onRename: (track: TrackView) => void;
    onMove?: (from: number, to: number, side: "before" | "after") => void;
    onContextMenu?: (e: MouseEvent, track: TrackView) => void;
    warningsOf: (track: TrackView) => readonly string[];
    label: string;
    detail: Snippet;
    /** Boutons à droite du titre « Sous-titres ». */
    subtitleActions?: Snippet;
    /** Lignes des sous-titres venus d'un fichier (SubtitleFileLines). */
    externals?: Snippet;
    externalCount?: number;
    /** Fiche détaillée : Audio et Sous-titres côte à côte, sans défilement. */
    columns?: boolean;
    /** Menu de l'onglet, au bout de la ligne Vidéo (`columns`). */
    corner?: Snippet;
  } = $props();

  const KINDS: readonly Kind[] = ["audio", "subtitle"];
  const canEdit = $derived(editable && mode !== "before");

  const videos = $derived(tracks.filter((t) => t.kind === "video"));
  const groups = $derived(KINDS.map((kind) => {
    const list = tracks.filter((t) => t.kind === kind);
    return { kind, list, empty: list.length === 0 && (kind === "audio" || externalCount === 0) };
  }).filter((g) => whole || !g.empty));

  const shown = (t: TrackView): TrackView => (mode === "before" ? (before.get(t.index) ?? t) : t);
  function changes(t: TrackView): string[] {
    const cell = cells?.get(t.index);
    if (cell) return cell.notes;
    const b = mode === "diff" ? before.get(t.index) : undefined;
    return b ? changeLines(t.kind, computeDelta(b, t)) : [];
  }

  // ── Ordre de sortie ──
  let rootEl = $state<HTMLElement | null>(null);
  let announce = $state("");
  let drag = $state<{ from: number; over: number | null; side: "before" | "after" } | null>(null);
  const canMove = (t: TrackView) => reorderable && t.kind !== "video";
  const rowEl = (index: number) => rootEl?.querySelector<HTMLElement>(`[data-row="${index}"]`);

  /** Piste voisine à l'écran, du même type. */
  function neighbour(index: number, delta: -1 | 1): TrackView | undefined {
    const list = groups.find((g) => g.list.some((t) => t.index === index))?.list ?? [];
    return list[list.findIndex((t) => t.index === index) + delta];
  }
  export const canStep = (index: number, delta: -1 | 1): boolean => reorderable && neighbour(index, delta) !== undefined;

  /** Monte ou descend une piste d'un cran, puis rend le focus à sa ligne et annonce sa position. */
  export async function step(index: number, delta: -1 | 1) {
    const to = reorderable ? neighbour(index, delta) : undefined;
    if (!to) return;
    onMove?.(index, to.index, delta < 0 ? "before" : "after");
    await settle(index);
    rowEl(index)?.focus();
  }
  async function settle(index: number) {
    await tick();
    for (const g of groups) {
      const pos = g.list.findIndex((t) => t.index === index);
      if (pos >= 0) announce = `${lineLang(g.list[pos])} : position ${pos + 1} sur ${g.list.length} (${KIND_LABEL[g.kind]})`;
    }
  }

  function startDrag(e: PointerEvent, t: TrackView) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { from: t.index, over: null, side: "after" };
  }
  function moveDrag(e: PointerEvent) {
    if (!drag) return;
    const row = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-row]");
    const over = tracks.find((t) => t.index === Number(row?.dataset.row));
    const from = tracks.find((t) => t.index === drag?.from);
    if (!row || !over || over === from || over.kind !== from?.kind) {
      drag = { ...drag, over: null };
      return;
    }
    const r = row.getBoundingClientRect();
    drag = { from: drag.from, over: over.index, side: e.clientY < r.top + r.height / 2 ? "before" : "after" };
  }
  function endDrag(commit: boolean) {
    const d = drag;
    drag = null;
    if (!commit || !d || d.over === null) return;
    onMove?.(d.from, d.over, d.side);
    void settle(d.from);
  }

  /** `columns` : referme les réglages et rend le focus à la ligne de la piste. */
  async function closeDetail(index: number) {
    onToggle(index);
    await tick();
    rowEl(index)?.focus();
  }
  function onDetailKey(e: KeyboardEvent, index: number) {
    if (e.key !== "Escape" || e.defaultPrevented || (e.target as HTMLElement).matches("input:not([type=checkbox]), textarea") || document.querySelector('[role="listbox"]:not([data-file-list]), [role="menu"]')) return;
    e.preventDefault();
    void closeDetail(index);
  }

  function onKey(e: KeyboardEvent, t: TrackView) {
    if (e.target !== e.currentTarget) return; // la case et les boutons de la ligne gardent leurs touches
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const delta = e.key === "ArrowUp" ? -1 : 1;
      e.preventDefault();
      if (e.altKey) { void step(t.index, delta); return; }
      const rows = [...(rootEl?.querySelectorAll<HTMLElement>("[data-row], [data-sub-row]") ?? [])];
      const next = rows[rows.indexOf(e.currentTarget as HTMLElement) + delta];
      next?.focus();
      if (next?.dataset.row && !inline) onToggle(Number(next.dataset.row));
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onToggle(t.index);
    } else if (e.key === "F2" && canEdit) {
      e.preventDefault();
      onRename(t);
    }
  }
  /** Attributs communs d'une ligne ouvrable. Le 2ᵉ clic d'un double-clic ne referme pas : il renomme. */
  const rowProps = (t: TrackView) => ({
    role: "row",
    tabindex: 0,
    "data-row": t.index,
    "aria-selected": opened === t.index,
    "aria-expanded": inline ? opened === t.index : undefined,
    onclick: (e: MouseEvent) => { if (e.detail < 2) onToggle(t.index); },
    ondblclick: () => { if (canEdit) onRename(t); },
    onkeydown: (e: KeyboardEvent) => onKey(e, t),
    oncontextmenu: (e: MouseEvent) => { if (onContextMenu) { e.preventDefault(); onContextMenu(e, t); } },
  });
</script>

{#snippet line(t: TrackView)}
  {@const v = shown(t)}
  {@const off = isExcluded(v)}
  {@const fmt = lineFormat(v, mode)}
  {@const cell = cells?.get(t.index)}
  {@const note = [lineTitle(v), v.delayMs ? `décalé de ${shortDelay(v.delayMs)}` : ""].filter(Boolean).join(", ")}
  <div
    {...rowProps(t)}
    aria-label={`${lineLang(v)}, ${KIND_LABEL[t.kind]}`}
    class={["row", off && "row--off", opened === t.index && "row--open", drag?.from === t.index && "row--drag",
      drag?.over === t.index && (drag.side === "before" ? "row--before" : "row--after")]}
  >
    {#if canMove(t)}
      <!-- Au pointeur seulement (le glisser HTML5 est pris par le dépôt de fichiers) ; au clavier : Alt+↑ / Alt+↓ sur la ligne. -->
      <span class="grip" role="presentation" title="Glisser pour changer l'ordre (Alt+↑ / Alt+↓)"
        onpointerdown={(e) => startDrag(e, t)} onpointermove={moveDrag} onpointerup={() => endDrag(true)} onpointercancel={() => endDrag(false)}
        onclick={(e) => e.stopPropagation()}><GripVertical class="ico-sm" aria-hidden="true" /></span>
    {/if}
    <span role="gridcell" class="c-keep">
      <input type="checkbox" class="chk" checked={!off && !cell?.keptPartly} indeterminate={cell?.keptPartly ?? false} disabled={!canEdit} aria-label={`Garder ${lineLang(v)} (${KIND_LABEL[t.kind]})`}
        title={cell?.keptPartly ? "Gardée dans une partie des fichiers : cocher pour la garder partout" : off ? "Piste retirée : cocher pour la garder" : "Piste gardée : décocher pour la retirer"}
        onclick={(e) => e.stopPropagation()} ondblclick={(e) => e.stopPropagation()}
        onchange={(e) => onIncludedChange(t, e.currentTarget.checked)} />
    </span>
    <span role="gridcell" class="c-name">
      <span class="l1">
        <span class="lang">{lineLang(v)}</span>
        {#each lineRoles(v) as r (r.flag)}
          <span class={["role", r.main && "role--main"]}>{r.label}</span>
        {/each}
        {#if t.warned && mode !== "before"}
          <span class="warn" role="img" aria-label="Avertissement" title={warningTip(warningsOf(t))}><TriangleAlert class="ico-sm" aria-hidden="true" /></span>
        {/if}
      </span>
      {#if note}<span class="note" title={note}>{note}</span>{/if}
      {#each changes(t) as c (c)}<span class="change">{c}</span>{/each}
    </span>
    <span role="gridcell" class="c-fmt">{fmt.text}{#if fmt.from}<span class="note">{fmt.from}</span>{/if}</span>
    <span role="gridcell" class="c-flags">
      {#each ["default", "forced"] as const as flag (flag)}
        <TrackFlagToggle {flag} on={flagValue(v, flag)} partly={flag === "default" ? cell?.defaultPartly : cell?.forcedPartly} excluded={off} editable={canEdit} onToggle={(value) => onFlagChange(t, flag, value)} />
      {/each}
      {#if columns && onContextMenu}
        <Button size="sm" variant="ghost" class="tl-more" title="Autres actions" aria-label="Autres actions : {lineLang(v)}" aria-haspopup="menu"
          onclick={(e: MouseEvent) => { e.stopPropagation(); onContextMenu(e, t); }}><Ellipsis class="ico" aria-hidden="true" /></Button>
      {/if}
    </span>
  </div>
  {#if inline && !columns && opened === t.index}<div class="detail">{@render detail()}</div>{/if}
{/snippet}

{#snippet videoRows(unfold: boolean)}
  {#each videos as t (t.index)}
    {@const fmt = lineFormat(shown(t), mode, extras?.get(t.index)?.channels)}
    <div {...rowProps(t)} aria-label="Vidéo" class={["head", "head--row", opened === t.index && "row--open"]}>
      <span role="gridcell" class="head-t">Vidéo</span>
      <span role="gridcell" class="head-v">{cells?.get(t.index)?.formatDiffers ? "Format différent selon les fichiers" : [fmt.text, fmt.from].filter(Boolean).join(", ")}</span>
    </div>
    {#each changes(t) as c (c)}<p class="empty">{c}</p>{/each}
    {#if unfold && inline && opened === t.index}<div class="detail">{@render detail()}</div>{/if}
  {/each}
{/snippet}

<div class={["tl", columns && "tl--cols"]} role="grid" aria-label={label} bind:this={rootEl}>
  <span class="sr-only" role="status" aria-live="polite">{announce}</span>

  {#if columns}
    <!-- Fiche détaillée : la vidéo en haut, puis Audio et Sous-titres côte à côte, feuilletés ; les réglages d'une piste prennent la place de sa liste. -->
    <div class="tl-top">
      <div class="tl-video">{@render videoRows(false)}{#if videos.length === 0}<div class="head"><span class="head-v">{groups.length === 0 ? "Aucune piste ne correspond au filtre." : ""}</span></div>{/if}</div>
      {@render corner?.()}
    </div>
    <div class="tl-cols">
      {#each KINDS as kind (kind)}
        {@const g = groups.find((x) => x.kind === kind)}
        {@const open = tracks.find((t) => t.index === opened && (t.kind === kind || (t.kind === "video" && kind === "audio")))}
        <div class="tl-col">
          <div class="head" role="presentation" data-track-head={kind}>
            {#if open}
              <Button size="sm" variant="ghost" class="tl-back" title="Revenir à la liste (Échap)" onclick={() => void closeDetail(open.index)}><ArrowLeft class="ico" aria-hidden="true" />{KIND_LABEL[kind]}</Button>
              <span class="head-n">{open.kind === "video" ? "Réglages de la vidéo" : `Réglages : ${lineLang(shown(open))}`}</span>
            {:else}
              <span class="head-t">{KIND_LABEL[kind]}</span>
              {#if g && g.list.length > 0}<span class="head-n">{g.list.filter((t) => !isExcluded(shown(t))).length} {kind === "audio" ? "gardée" : "gardé"}{g.list.length > 1 ? "s" : ""} sur {g.list.length}</span>{/if}
              {#if kind === "subtitle" && subtitleActions}<span class="head-a">{@render subtitleActions()}</span>{/if}
            {/if}
          </div>
          {#if open}
            <div class="tl-set" role="presentation" onkeydown={(e) => onDetailKey(e, open.index)}><PagedBox label="réglages de la piste">{@render detail()}</PagedBox></div>
          {:else if g}
            <PagedBox items="[data-row], [data-sub-row]" label={KIND_LABEL[kind]}>
              {#each g.list as t (t.index)}{@render line(t)}{/each}
              {#if kind === "subtitle"}{@render externals?.()}{/if}
              {#if g.empty}<p class="empty">{kind === "audio" ? "Aucune piste audio." : "Aucun sous-titre."}</p>{/if}
            </PagedBox>
          {/if}
        </div>
      {/each}
    </div>
  {:else}
  {@render videoRows(true)}

  {#each groups as g (g.kind)}
    <div class="head" role="presentation" data-track-head={g.kind}>
      <span class="head-t">{KIND_LABEL[g.kind]}</span>
      {#if g.kind === "subtitle" && subtitleActions}<span class="head-a">{@render subtitleActions()}</span>{/if}
    </div>
    {#each g.list as t (t.index)}{@render line(t)}{/each}
    {#if g.kind === "subtitle"}{@render externals?.()}{/if}
    {#if g.empty}<p class="empty">{g.kind === "audio" ? "Aucune piste audio." : "Aucun sous-titre."}</p>{/if}
  {:else}
    {#if videos.length === 0}<p class="empty">Aucune piste ne correspond au filtre.</p>{/if}
  {/each}
  {/if}
</div>

<style>
  .tl { display: flex; flex-direction: column; min-width: 0; font-size: var(--fs-sm); }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  /* Titres : Vidéo (une ligne, ouvrable), Audio, Sous-titres. */
  .head { display: flex; align-items: center; gap: var(--sp-5); min-height: var(--head-h); padding: 0 var(--sp-6); background: var(--bar-bg); border-bottom: 1px solid var(--color-border); }
  .head-t { flex: none; font-weight: 600; color: var(--color-text); }
  .head-v { min-width: 0; margin-left: auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-subtext); font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
  .head-a { display: flex; margin-left: auto; margin-right: calc(-1 * var(--sp-4)); }
  .head-a :global(.btn) { font-weight: 400; }
  .head--row { outline: none; }
  .head--row:hover { background: linear-gradient(var(--row-hover), var(--row-hover)), var(--bar-bg); }
  .head--row.row--open { background: linear-gradient(var(--row-selected), var(--row-selected)), var(--bar-bg); }

  .row { position: relative; display: grid; grid-template-columns: var(--sp-6) minmax(0, 1fr) auto auto; column-gap: var(--sp-5); align-items: start; padding: var(--sp-4) var(--sp-6); border-bottom: 1px solid var(--row-line); outline: none; line-height: 20px; }
  .row:hover, .row--drag { background: var(--row-hover); }
  .row--open, .row--open:hover { background: var(--row-selected); }
  .row:focus-visible, .head--row:focus-visible { box-shadow: var(--sh-row-ring); }
  .row--before { box-shadow: var(--sh-drop-before); }
  .row--after { box-shadow: var(--sh-drop-after); }

  /* Poignée dans la marge, au survol ou au focus : elle ne prend pas de colonne. */
  .grip { position: absolute; left: 1px; top: var(--sp-4); display: flex; align-items: center; height: 20px; color: var(--color-subtext); cursor: grab; touch-action: none; opacity: 0; }
  .row:hover .grip, .row:focus-visible .grip, .row--drag .grip { opacity: 1; }
  .row--drag .grip { cursor: grabbing; }

  .c-keep { display: flex; align-items: center; height: 20px; }
  .chk { width: 16px; height: 16px; margin: 0; accent-color: var(--color-accent-fill); }
  .c-name { display: flex; flex-direction: column; min-width: 0; }
  .l1 { display: flex; align-items: center; flex-wrap: wrap; column-gap: var(--sp-4); min-width: 0; }
  .lang { min-width: 0; font-weight: 600; color: var(--color-text); }
  .role { display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-xs); color: var(--color-subtext); }
  .role--main { color: var(--color-text); }
  .warn { display: inline-flex; color: var(--color-warning); }
  .note { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); line-height: 16px; color: var(--color-subtext); }
  .change { font-size: var(--fs-xs); line-height: 16px; color: var(--color-text); overflow-wrap: anywhere; }
  .c-fmt { text-align: right; color: var(--color-text); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .row--off .lang { font-weight: 400; color: var(--color-subtext); }
  .row--off .c-fmt { color: var(--color-subtext); }

  /* Étoile et drapeau : deux colonnes fixes, alignées d'une piste à l'autre. */
  .c-flags { display: grid; grid-template-columns: repeat(2, var(--sp-6)); column-gap: var(--sp-4); align-items: center; justify-items: center; height: 20px; }

  .detail { background: var(--row-selected); border-bottom: 1px solid var(--color-border); }
  .row--open:has(+ .detail) { border-bottom-color: transparent; }
  .detail :global(.props) { padding-left: calc(var(--sp-6) * 2 + var(--sp-5)); padding-top: var(--sp-2); }
  .empty { margin: 0; padding: var(--sp-4) var(--sp-6); border-bottom: 1px solid var(--row-line); font-size: var(--fs-xs); color: var(--color-subtext); }

  /* Fiche détaillée : deux colonnes qui remplissent la hauteur ; le format passe sous la langue. */
  .tl--cols { flex: 1 1 0; min-height: 0; }
  .tl-top { flex: none; display: flex; align-items: center; padding-right: var(--sp-4); border-bottom: 1px solid var(--color-border); }
  .tl-video { flex: 1 1 0; min-width: 0; }
  .tl--cols .head { min-height: var(--bar-h); background: transparent; }
  .tl-top .head { border-bottom: 0; }
  .tl-top .head-v { margin-left: 0; }
  .tl-cols { flex: 1 1 0; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
  .tl-col { min-width: 0; min-height: 0; display: flex; flex-direction: column; container: inspector / inline-size; }
  .tl-col + .tl-col { border-left: 1px solid var(--color-border); }
  .tl-col .head { padding-right: var(--sp-4); gap: var(--sp-3); }
  .head-n { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .tl-col .head-a { flex: none; margin-right: 0; }
  .tl-col :global(.btn.tl-back) { margin-left: calc(-1 * var(--sp-4)); font-weight: 400; }
  .tl-set { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
  .tl-cols :global(.row) { grid-template-columns: var(--sp-6) minmax(0, 1fr) auto; align-items: center; padding-block: var(--sp-2); padding-right: var(--sp-4); }
  .tl-cols :global(.row .c-keep) { grid-row: 1 / span 2; }
  .tl-cols :global(.row .c-name) { grid-area: 1 / 2; }
  .tl-cols :global(.row .c-fmt) { grid-area: 2 / 2; overflow: hidden; text-overflow: ellipsis; text-align: left; font-size: var(--fs-xs); line-height: 16px; color: var(--color-subtext); }
  .tl-cols :global(.row .c-fmt .note) { display: inline; margin-left: var(--sp-3); }
  .tl-cols :global(.row .c-flags) { grid-area: 1 / 3 / span 2; }
  .tl-cols .c-flags { display: flex; gap: var(--sp-3); }
  .tl-cols :global(.btn.tl-more) { width: var(--ctl-h-sm); padding: 0; justify-content: center; color: var(--color-subtext); }
  .tl-cols .grip { top: 50%; translate: 0 -50%; }
</style>
