<!--
  SyncTimeline — frise temporelle du calage (direction Studio).
  Vue d'ensemble fine (tout le fichier : tête de lecture, boucle, extraits disponibles en aperçu converti), puis une
  piste zoomée centrée sur la tête de lecture (10 s · 30 s · 2 min · tout) : graduations, répliques d'ORIGINE en
  fantôme et répliques CALÉES en accent (sous-titres), repères (audio), zone de boucle.
  Clic ou glisser = se déplacer (la fenêtre reste figée pendant le glisser) ; clic sur une réplique = la sélectionner.
  Édition (`onretime`) : poignées aux bords de la réplique sélectionnée, à tirer pour régler son début ou sa fin
  (aperçu pendant le glisser, une seule modification au relâcher).
  Clavier (curseur) : ← / → ±1 s, Maj ±10 s, Début / Fin. Logique pure : #lib/sync/timelineModel.
  Clic droit (ou Maj+F10 / touche Menu, à la tête de lecture) : `oncontext` reçoit la cible (réplique, passage
  retiré, repère, frise vide) et l'instant pointé ; le lecteur ouvre le menu.
  Coupes (`oncutedit` / `oncutcreate`) : bords des passages à tirer ; Maj + glisser sur la frise crée un passage.
  Chapitres (`chapters`) : blocs titrés en alternance ; avec `onchapteredit`, le début de chaque chapitre se tire.
-->
<script lang="ts">
  import { Segmented } from "#components/base";
  import { ZOOMS, blocksIn, msAt, pctOf, pxToMs, targetAt, ticksFor, windowFor, type TimelineTarget, type TimeWindow, type ZoomId } from "#lib/sync/timelineModel";
  import { menuPoint } from "#components/menus/menuPoint";
  import { formatTimestamp } from "#lib/subtitles/syncModel";
  import { waveBins, wavePath, waveRef, type WaveView } from "#lib/sync/waveform";
  import type { Lane, LaneId } from "#lib/sync/studioStage.svelte";
  import { Button } from "#components/base";

  type Cue = { startMs: number; endMs: number };
  let {
    durationMs, posMs, onseek, before = null, after = null, selected = null, onpick,
    markers = [], loop = null, ranges = null, onretime, cuts = null,
    oncontext, oncutedit, oncutcreate, oncutpick, selectedCut = null,
    chapters = null, selectedChapter = null, onchapterpick, onchapteredit, wave = null, lanes = null, onlane,
  }: {
    durationMs: number;
    posMs: number;
    onseek: (ms: number) => void;
    /** Répliques d'origine (fantôme) ; `null` = pas de rangée. */
    before?: readonly Cue[] | null;
    /** Répliques calées (accent) ; `null` = pas de rangée. */
    after?: readonly Cue[] | null;
    selected?: number | null;
    onpick?: (index: number) => void;
    markers?: readonly { ms: number; label: string }[];
    loop?: { startMs: number; endMs: number } | null;
    /** Plages lisibles (aperçu converti par extraits) ; `null` = tout le fichier. */
    ranges?: readonly { startMs: number; endMs: number }[] | null;
    /** Bords de la réplique sélectionnée modifiables (temps calés, ms). Absent = frise en lecture seule. */
    onretime?: (index: number, startMs: number, endMs: number) => void;
    /** Passages retirés (Studio › Couper) : hachurés sur la vue d'ensemble et la piste ; `null` = aucun. */
    cuts?: readonly { startMs: number; endMs: number }[] | null;
    /** Clic droit / touche Menu : point d'ouverture du menu et élément visé. */
    oncontext?: (at: { x: number; y: number }, target: TimelineTarget) => void;
    /** Bords d'un passage retiré tirés à la souris (une seule modification au relâcher). */
    oncutedit?: (index: number, startMs: number, endMs: number) => void;
    /** Maj + glisser sur la frise : nouveau passage à retirer. */
    oncutcreate?: (startMs: number, endMs: number) => void;
    /** Clic sur un passage retiré. */
    oncutpick?: (index: number) => void;
    selectedCut?: number | null;
    /** Chapitres (ms) avec leur libellé ; `null` = pas de rangée. */
    chapters?: readonly { startMs: number; endMs: number; title: string }[] | null;
    selectedChapter?: number | null;
    onchapterpick?: (index: number) => void;
    /** Début du chapitre `index` tiré à la souris (une seule modification au relâcher). */
    onchapteredit?: (index: number, startMs: number) => void;
    /** Forme d'onde de la piste audio écoutée (rangée sous les répliques) ; `null` = pas de rangée. */
    wave?: WaveView | null;
    /** Rangées empilées (ordre, nom, rangée active) ; absent = déduites des données fournies. */
    lanes?: readonly Lane[] | null;
    /** Clic sur le nom d'une rangée (Studio : ouvre l'outil de cette rangée). */
    onlane?: (id: LaneId) => void;
  } = $props();

  /** Plus courte réplique qu'on peut obtenir en tirant un bord. */
  const MIN_EDGE_MS = 100;
  let drag = $state<{ index: number; edge: "start" | "end"; startMs: number; endMs: number; moved: boolean } | null>(null);
  const afterView = $derived(
    drag && after ? after.map((c, k) => (k === drag!.index ? { ...c, startMs: drag!.startMs, endMs: drag!.endMs } : c)) : after,
  );

  let cutDrag = $state<{ index: number; edge: "start" | "end"; startMs: number; endMs: number; moved: boolean } | null>(null);
  let newCut = $state<{ a: number; b: number } | null>(null);
  const cutsView = $derived(
    cutDrag && cuts ? cuts.map((c, k) => (k === cutDrag!.index ? { startMs: cutDrag!.startMs, endMs: cutDrag!.endMs } : c)) : cuts,
  );

  let chapDrag = $state<{ index: number; ms: number; moved: boolean } | null>(null);
  /** Chapitres affichés : début tiré en cours d'aperçu (la fin du précédent suit). */
  const chaptersView = $derived.by(() => {
    if (!chapters || !chapDrag) return chapters;
    const d = chapDrag;
    return chapters.map((c, k) => (k === d.index ? { ...c, startMs: d.ms } : k === d.index - 1 ? { ...c, endMs: d.ms } : c));
  });
  const chapterBlocks = $derived(
    (chaptersView ?? [])
      .map((c, i) => ({ ...c, i }))
      .filter((c) => c.endMs > win.startMs && c.startMs < win.endMs),
  );

  let zoom = $state<ZoomId>("30");
  const spanMs = $derived(ZOOMS.find((z) => z.id === zoom)?.spanMs ?? 30_000);
  const dur = $derived(Math.max(1, durationMs));

  let frozen = $state<TimeWindow | null>(null);
  const win = $derived(frozen ?? windowFor(posMs, spanMs, dur));
  const full = $derived<TimeWindow>({ startMs: 0, endMs: dur });
  const ticks = $derived(ticksFor(win));
  const beforeBlocks = $derived(before ? blocksIn(before, win) : []);
  const afterBlocks = $derived(afterView ? blocksIn(afterView, win) : []);
  const head = $derived(pctOf(posMs, win));
  /** Colonnes de l'onde : fixes (la largeur réelle étire le dessin), recalculées quand la fenêtre bouge. */
  const WAVE_COLS = 480;
  // ── Rangées empilées sous la règle : Audio, Sous-titres, Chapitres, Coupes (nom à gauche, dans la gouttière) ──
  const RULER_H = 22;
  const ROW_GAP = 4;
  const autoLanes = $derived<Lane[]>([
    ...(wave ? [{ id: "audio" as const, label: "Audio", active: false }] : []),
    ...(before || after ? [{ id: "subtitle" as const, label: "Sous-titres", active: !!onretime }] : []),
    ...(chapters ? [{ id: "chapters" as const, label: "Chapitres", active: !!onchapteredit }] : []),
    ...(cuts ? [{ id: "cut" as const, label: "Coupes", active: !!oncutedit }] : []),
  ]);
  const laneHeight = (id: LaneId) => (id === "audio" ? 28 : id === "subtitle" ? (before && after ? 36 : 18) : id === "chapters" ? 24 : 18);
  const rows = $derived.by(() => {
    let y = RULER_H;
    return (lanes ?? autoLanes).map((l) => {
      const r = { ...l, top: y, h: laneHeight(l.id) };
      y += r.h + ROW_GAP;
      return r;
    });
  });
  const laneH = $derived(rows.length ? rows[rows.length - 1].top + rows[rows.length - 1].h + ROW_GAP : 56);
  const waveLevel = $derived(wave?.peaks ? (wave.level ?? waveRef(wave.peaks)) : 255);
  const waveD = $derived.by(() => {
    if (!wave?.peaks) return "";
    const { heights, shift } = waveBins(wave.peaks, win.startMs, win.endMs, WAVE_COLS, wave.offsetMs, waveLevel);
    return wavePath(heights, shift);
  });
  const ts = (ms: number) => formatTimestamp(ms).replace(",", ".");

  let laneEl = $state<HTMLElement | null>(null);
  let overEl = $state<HTMLElement | null>(null);

  function seekFrom(e: PointerEvent, el: HTMLElement | null, w: TimeWindow) {
    if (!el) return;
    const r = el.getBoundingClientRect();
    onseek(msAt(e.clientX - r.left, r.width, w));
  }

  function laneDown(e: PointerEvent) {
    if (e.button !== 0) return;
    const hit = e.target as HTMLElement;
    const cutEdge = hit.closest<HTMLElement>("[data-cut-edge]");
    if (cutEdge && oncutedit && cuts) {
      const i = Number(cutEdge.dataset.cut);
      const c = cuts[i];
      if (c) {
        cutDrag = { index: i, edge: cutEdge.dataset.cutEdge === "end" ? "end" : "start", startMs: c.startMs, endMs: c.endMs, moved: false };
        frozen = win;
        laneEl?.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (e.shiftKey && oncutcreate && laneEl) {
      frozen = win;
      const r = laneEl.getBoundingClientRect();
      const ms = Math.round(msAt(e.clientX - r.left, r.width, frozen));
      newCut = { a: ms, b: ms };
      laneEl.setPointerCapture(e.pointerId);
      return;
    }
    const chapEdge = hit.closest<HTMLElement>("[data-chap-edge]");
    if (chapEdge && onchapteredit && chapters) {
      const i = Number(chapEdge.dataset.chapEdge);
      if (chapters[i]) {
        chapDrag = { index: i, ms: chapters[i].startMs, moved: false };
        frozen = win;
        laneEl?.setPointerCapture(e.pointerId);
        return;
      }
    }
    const chapEl = hit.closest<HTMLElement>("[data-chap]");
    if (chapEl && onchapterpick) onchapterpick(Number(chapEl.dataset.chap));
    const cutEl = hit.closest<HTMLElement>("[data-cut]");
    if (cutEl && oncutpick) oncutpick(Number(cutEl.dataset.cut));
    const edge = (e.target as HTMLElement).closest<HTMLElement>("[data-edge]");
    if (edge && onretime && after && selected !== null && after[selected]) {
      const c = after[selected];
      drag = { index: selected, edge: edge.dataset.edge === "end" ? "end" : "start", startMs: c.startMs, endMs: c.endMs, moved: false };
      frozen = win;
      laneEl?.setPointerCapture(e.pointerId);
      return;
    }
    const cue = (e.target as HTMLElement).closest<HTMLElement>("[data-cue]");
    if (cue && onpick) {
      const i = Number(cue.dataset.cue);
      onpick(i);
      return;
    }
    frozen = win;
    laneEl?.setPointerCapture(e.pointerId);
    seekFrom(e, laneEl, frozen);
  }
  function laneMove(e: PointerEvent) {
    if (!frozen) return;
    if (chapDrag && laneEl && chapters) {
      const r = laneEl.getBoundingClientRect();
      const ms = Math.round(msAt(e.clientX - r.left, r.width, frozen));
      const lo = chapDrag.index > 0 ? chapters[chapDrag.index - 1].startMs + MIN_EDGE_MS : 0;
      const hi = chapDrag.index + 1 < chapters.length ? chapters[chapDrag.index + 1].startMs - MIN_EDGE_MS : dur - MIN_EDGE_MS;
      chapDrag = { ...chapDrag, ms: Math.max(lo, Math.min(hi, ms)), moved: true };
      return;
    }
    if ((cutDrag || newCut) && laneEl) {
      const r = laneEl.getBoundingClientRect();
      const ms = Math.max(0, Math.min(dur, Math.round(msAt(e.clientX - r.left, r.width, frozen))));
      if (newCut) newCut = { ...newCut, b: ms };
      else if (cutDrag) {
        cutDrag = cutDrag.edge === "start"
          ? { ...cutDrag, startMs: Math.min(ms, cutDrag.endMs - MIN_EDGE_MS), moved: true }
          : { ...cutDrag, endMs: Math.max(ms, cutDrag.startMs + MIN_EDGE_MS), moved: true };
      }
      return;
    }
    if (drag && laneEl) {
      const r = laneEl.getBoundingClientRect();
      const ms = Math.round(msAt(e.clientX - r.left, r.width, frozen));
      drag = drag.edge === "start"
        ? { ...drag, startMs: Math.max(0, Math.min(ms, drag.endMs - MIN_EDGE_MS)), moved: true }
        : { ...drag, endMs: Math.max(ms, drag.startMs + MIN_EDGE_MS), moved: true };
      return;
    }
    seekFrom(e, laneEl, frozen);
  }
  function laneUp(e: PointerEvent) {
    if (!frozen) return;
    laneEl?.releasePointerCapture(e.pointerId);
    frozen = null;
    const chd = chapDrag;
    chapDrag = null;
    if (chd) {
      if (chd.moved && e.type === "pointerup") onchapteredit?.(chd.index, chd.ms);
      return;
    }
    const cd = cutDrag;
    const nc = newCut;
    cutDrag = null;
    newCut = null;
    if (cd) {
      if (cd.moved && e.type === "pointerup") oncutedit?.(cd.index, cd.startMs, cd.endMs);
      return;
    }
    if (nc) {
      if (Math.abs(nc.b - nc.a) >= MIN_EDGE_MS && e.type === "pointerup") oncutcreate?.(Math.min(nc.a, nc.b), Math.max(nc.a, nc.b));
      return;
    }
    const d = drag;
    drag = null;
    if (d && d.moved && e.type === "pointerup") onretime?.(d.index, d.startMs, d.endMs);
  }

  /** Clic droit sur la piste ; touche Menu / Maj+F10 (évènement sans coordonnées) : cible à la tête de lecture. */
  function laneContext(e: MouseEvent) {
    if (!oncontext || !laneEl) return;
    e.preventDefault();
    const r = laneEl.getBoundingClientRect();
    const tol = pxToMs(6, r.width, win);
    if (e.clientX === 0 && e.clientY === 0) {
      oncontext(
        { x: r.left + (r.width * head) / 100, y: r.top + r.height / 2 },
        targetAt(posMs, { cues: after, cuts, chapters, markers }, tol),
      );
      return;
    }
    const ms = msAt(e.clientX - r.left, r.width, win);
    // Rangée sous le pointeur : seuls ses éléments comptent (les chapitres couvrent toute la durée, ils ne doivent pas
    // masquer une réplique ou un passage d'une autre rangée).
    const lane = (e.target as HTMLElement).closest<HTMLElement>("[data-lane]")?.dataset.lane as LaneId | undefined;
    const sets = lane === "chapters" ? { chapters } : lane === "cut" ? { cuts } : lane ? { markers } : { cuts, chapters, markers };
    const near = targetAt(ms, sets, tol);
    const cueEl = (e.target as HTMLElement).closest<HTMLElement>("[data-cue]");
    const hit: TimelineTarget = near.kind === "marker" || !cueEl ? near : { kind: "cue", index: Number(cueEl.dataset.cue), ms };
    const target: TimelineTarget = hit.kind === "empty" && lane ? { ...hit, lane } : hit;
    oncontext(menuPoint(e), target);
  }

  let overDrag = false;
  function overDown(e: PointerEvent) {
    if (e.button !== 0) return;
    overDrag = true;
    overEl?.setPointerCapture(e.pointerId);
    seekFrom(e, overEl, full);
  }
  function overMove(e: PointerEvent) { if (overDrag) seekFrom(e, overEl, full); }
  function overUp(e: PointerEvent) { overDrag = false; overEl?.releasePointerCapture(e.pointerId); }

  function onKey(e: KeyboardEvent) {
    const step = e.shiftKey ? 10_000 : 1_000;
    let next: number | null = null;
    if (e.key === "ArrowLeft") next = posMs - step;
    else if (e.key === "ArrowRight") next = posMs + step;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = dur;
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    onseek(Math.min(dur, Math.max(0, next)));
  }
</script>

<section class="tl" aria-label="Frise temporelle">
  <div class="tl-head">
    <span class="tl-title">Frise</span>
    {#if before && after}
      <span class="tl-key"><span class="key key--before" aria-hidden="true"></span>Origine</span>
      <span class="tl-key"><span class="key key--after" aria-hidden="true"></span>Calé</span>
    {/if}
    <span class="tl-zoom"><Segmented compact label="Zoom de la frise" options={ZOOMS.map((z) => ({ id: z.id, label: z.label }))} value={zoom} onchange={(v) => (zoom = v)} /></span>
  </div>

  <!-- Vue d'ensemble : tout le fichier. -->
  <div class="over" bind:this={overEl} onpointerdown={overDown} onpointermove={overMove} onpointerup={overUp} aria-hidden="true">
    {#if ranges}
      {#each ranges as r (r.startMs)}<span class="over-range" style:left="{pctOf(r.startMs, full)}%" style:width="{pctOf(r.endMs, full) - pctOf(r.startMs, full)}%"></span>{/each}
    {/if}
    {#if cutsView}
      {#each cutsView as c, i (i)}<span class="over-cut" style:left="{pctOf(c.startMs, full)}%" style:width="{pctOf(c.endMs, full) - pctOf(c.startMs, full)}%"></span>{/each}
    {/if}
    {#if chaptersView}
      {#each chaptersView as c, i (i)}{#if i > 0}<span class="over-chap" style:left="{pctOf(c.startMs, full)}%"></span>{/if}{/each}
    {/if}
    {#if !frozen && spanMs > 0 && spanMs < dur}
      <span class="over-win" style:left="{pctOf(win.startMs, full)}%" style:width="{pctOf(win.endMs, full) - pctOf(win.startMs, full)}%"></span>
    {/if}
    <span class="over-head" style:left="{pctOf(posMs, full)}%"></span>
  </div>

  <div class="tl-body">
  {#if rows.length > 0}
    <div class="gutter" style:height="{laneH}px" aria-hidden={onlane ? undefined : "true"}>
      {#each rows as r (r.id)}
        {#if onlane}
          <Button variant="ghost" size="sm" class={r.active ? "lane-lbl lane-lbl--on" : "lane-lbl"} style="top: {r.top + 1}px; height: {r.h}px;"
            aria-pressed={r.active} disabled={r.disabled} title="Ouvrir {r.label}" onclick={() => onlane?.(r.id)}>{r.label}</Button>
        {:else}
          <span class="lane-name" class:lane-name--on={r.active} style:top="{r.top + 1}px" style:height="{r.h}px">{r.label}</span>
        {/if}
      {/each}
    </div>
  {/if}
  <div
    class="lane"
    style:height="{laneH}px"
    bind:this={laneEl}
    role="slider"
    tabindex="0"
    aria-label="Position de lecture"
    aria-valuemin={0}
    aria-valuemax={Math.round(dur)}
    aria-valuenow={Math.round(posMs)}
    aria-valuetext={ts(posMs)}
    onpointerdown={laneDown}
    onpointermove={laneMove}
    onpointerup={laneUp}
    onpointercancel={laneUp}
    onkeydown={onKey}
    oncontextmenu={laneContext}
  >
    <div class="ruler" aria-hidden="true">
      {#each ticks as t (t.ms)}<span class="tick" style:left="{t.pct}%"><span class="tick-label">{t.label}</span></span>{/each}
    </div>
    {#each rows as r (r.id)}
      <div class="row" class:row--on={r.active} data-lane={r.id} style:top="{r.top}px" style:height="{r.h}px">
        {#if r.id === "audio"}
          {#if wave?.peaks}
            <svg class="wave" viewBox="0 0 {WAVE_COLS} 100" preserveAspectRatio="none" aria-hidden="true"><path d={waveD} /></svg>
          {/if}
          {#if wave?.loading}
            <span class="wave-progress" title="La forme d'onde se remplit pendant la lecture du fichier (toutes les pistes audio en une fois)">
              Forme d'onde{wave.progress != null ? ` · ${Math.round(wave.progress * 100)} %` : "…"}
            </span>
          {:else if !wave?.peaks && wave?.error}
            <span class="lane-empty" title={wave.error}>Forme d'onde indisponible</span>
          {:else if !wave?.peaks && r.empty}
            <span class="lane-empty">{r.empty}</span>
          {/if}
        {:else if r.id === "subtitle"}
          {#if before}
            <div class="sub sub--before" aria-hidden="true">
              {#each beforeBlocks as bl (bl.index)}<span class="cue cue--before" style:left="{bl.left}%" style:width="{bl.width}%"></span>{/each}
            </div>
          {/if}
          {#if afterView}
            <div class="sub" class:sub--after={!!before}>
              {#each afterBlocks as bl (bl.index)}
                <span class="cue cue--after" class:cue--sel={bl.index === selected} data-cue={bl.index} style:left="{bl.left}%" style:width="{bl.width}%" aria-hidden="true">
                  {#if onretime && bl.index === selected}
                    <span class="edge edge--start" data-edge="start" title="Tirer pour régler le début"></span>
                    <span class="edge edge--end" data-edge="end" title="Tirer pour régler la fin"></span>
                  {/if}
                </span>
              {/each}
            </div>
          {:else if r.empty}
            <span class="lane-empty">{r.empty}</span>
          {/if}
        {:else if r.id === "chapters"}
          {#each chapterBlocks as c (c.i)}
            <span class="chap" class:chap--alt={c.i % 2 === 1} class:chap--sel={c.i === selectedChapter} data-chap={c.i}
              style:left="{pctOf(c.startMs, win)}%" style:width="{pctOf(c.endMs, win) - pctOf(c.startMs, win)}%" aria-hidden="true">
              <span class="chap-t">{c.title}</span>
              {#if onchapteredit && c.startMs >= win.startMs}
                <span class="edge edge--start edge--chap" data-chap-edge={c.i} title="Tirer pour déplacer le début du chapitre"></span>
              {/if}
            </span>
          {/each}
          {#if chapterBlocks.length === 0 && r.empty}<span class="lane-empty">{r.empty}</span>{/if}
        {:else if r.id === "cut"}
          {#each cutsView ?? [] as c, i (i)}
            {#if c.endMs > win.startMs && c.startMs < win.endMs}
              <span class="cut" class:cut--sel={i === selectedCut} data-cut={i} style:left="{pctOf(c.startMs, win)}%" style:width="{pctOf(c.endMs, win) - pctOf(c.startMs, win)}%" aria-hidden="true">
                {#if oncutedit}
                  {#if c.startMs >= win.startMs}<span class="edge edge--start edge--cut" data-cut-edge="start" data-cut={i} title="Tirer pour régler le début du passage"></span>{/if}
                  {#if c.endMs <= win.endMs}<span class="edge edge--end edge--cut" data-cut-edge="end" data-cut={i} title="Tirer pour régler la fin du passage"></span>{/if}
                {/if}
              </span>
            {/if}
          {/each}
          {#if (cutsView?.length ?? 0) === 0 && r.empty}<span class="lane-empty">{r.empty}</span>{/if}
        {/if}
      </div>
    {/each}
    {#if newCut}
      <span class="cut cut--new" style:left="{pctOf(Math.min(newCut.a, newCut.b), win)}%" style:width="{pctOf(Math.max(newCut.a, newCut.b), win) - pctOf(Math.min(newCut.a, newCut.b), win)}%" aria-hidden="true"></span>
    {/if}
    {#if loop}<span class="loop" style:left="{pctOf(loop.startMs, win)}%" style:width="{pctOf(loop.endMs, win) - pctOf(loop.startMs, win)}%" aria-hidden="true"></span>{/if}
    {#each markers as m (m.label)}
      <span class="mark" style:left="{pctOf(m.ms, win)}%" aria-hidden="true"><span class="mark-label">{m.label}</span></span>
    {/each}
    <span class="head" style:left="{head}%" aria-hidden="true"></span>
  </div>
  </div>
</section>

<style>
  .tl { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-3) var(--sp-6) var(--sp-5); border-top: 1px solid var(--color-border); background: var(--color-layer-1); }
  .tl-head { display: flex; align-items: center; gap: var(--sp-5); min-height: var(--ctl-h-sm); }
  .tl-title { font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .tl-key { display: inline-flex; align-items: center; gap: var(--sp-2); font-size: var(--fs-xs); color: var(--color-subtext); }
  .key { width: 12px; height: 6px; border-radius: 2px; }
  .key--before { background: var(--color-border2); }
  .key--after { background: var(--color-accent); }
  .tl-zoom { margin-left: auto; }

  .over { position: relative; height: 6px; border-radius: 3px; background: var(--color-track); touch-action: none; }
  .over-range { position: absolute; top: 0; bottom: 0; border-radius: 3px; background: var(--color-border2); }
  .over-win { position: absolute; top: -2px; bottom: -2px; border: 1px solid var(--color-subtext2); border-radius: 3px; }
  .over-head { position: absolute; top: -3px; bottom: -3px; width: 2px; margin-left: -1px; background: var(--color-accent); }

  .lane {
    position: relative; height: 56px; overflow: hidden; border-radius: var(--r-ctl);
    /* Fond de contenu du thème (pas celui des visionneuses, noir dans les deux modes) : graduations, répliques et
       tête de lecture utilisent les tokens de texte et de bordure, qui suivent le mode. */
    background: var(--color-layer-0); border: 1px solid var(--color-border); touch-action: none;
  }
  .wave { display: block; width: 100%; height: 100%; }
  .wave path { fill: var(--color-accent-fill); opacity: 0.5; }
  /* Calcul en cours : pastille à droite de la rangée, par-dessus les pics déjà arrivés. */
  .wave-progress {
    position: absolute; right: var(--sp-3); top: 50%; transform: translateY(-50%); padding: 0 var(--sp-3);
    border-radius: var(--r-ctl); background: var(--color-layer-1); font-size: var(--fs-2xs); color: var(--color-subtext);
    font-variant-numeric: tabular-nums; white-space: nowrap; pointer-events: none;
  }
  .lane:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
  .ruler { position: absolute; inset: 0 0 auto 0; height: 18px; border-bottom: 1px solid var(--color-border); }
  .tick { position: absolute; top: 0; bottom: 0; border-left: 1px solid var(--color-border2); }
  .tick-label { position: absolute; top: 2px; left: var(--sp-2); font-family: var(--font-mono); font-size: var(--fs-2xs); color: var(--color-subtext); white-space: nowrap; font-variant-numeric: tabular-nums; }
  /* Rangées : position et hauteur calculées (voir `rows`) ; la rangée active est légèrement éclairée. */
  .row { position: absolute; left: 0; right: 0; }
  .row--on { background: var(--hover-veil); }
  .sub { position: absolute; left: 0; right: 0; top: 1px; height: 16px; }
  .sub--after { top: 19px; }
  .lane-empty { position: absolute; left: var(--sp-3); top: 50%; transform: translateY(-50%); font-size: var(--fs-2xs); color: var(--color-subtext); white-space: nowrap; pointer-events: none; }
  .tl-body { display: flex; gap: var(--sp-3); min-width: 0; }
  .tl-body .lane { flex: 1 1 0; min-width: 0; }
  /* Gouttière : nom de chaque rangée, aligné sur elle ; cliquer ouvre l'outil de la rangée. */
  .gutter { position: relative; flex: none; width: 104px; }
  .gutter :global(.btn.lane-lbl) {
    position: absolute; left: 0; right: 0; min-height: 0; padding: 0 var(--sp-3); justify-content: flex-start;
    font-size: var(--fs-2xs); font-weight: 400; color: var(--color-subtext); border-radius: var(--r-ctl);
  }
  .gutter :global(.btn.lane-lbl:disabled) { opacity: 1; color: var(--color-subtext2); }
  .gutter :global(.btn.lane-lbl--on) { color: var(--color-text); font-weight: 600; box-shadow: var(--sh-row-bar); }
  /* Nom simple (Studio sans onglets : la rangée se modifie directement, son nom n'est pas un bouton). */
  .lane-name { position: absolute; left: 0; right: 0; display: flex; align-items: center; padding: 0 var(--sp-3); font-size: var(--fs-2xs); color: var(--color-subtext); border-radius: var(--r-ctl); }
  .lane-name--on { color: var(--color-text); font-weight: 600; box-shadow: var(--sh-row-bar); }
  .tl:has(.gutter) .over { margin-left: calc(104px + var(--sp-3)); }
  .cue { position: absolute; top: 0; bottom: 0; min-width: 2px; border-radius: 2px; }
  .cue--before { background: var(--color-border2); }
  .cue--after { background: var(--color-accent-fill); opacity: 0.85; }
  .cue--sel { opacity: 1; outline: 1px solid var(--color-text); outline-offset: 0; }
  /* Poignées de bord (édition) : zone de prise de 8 px, trait visible au centre. */
  .edge { position: absolute; top: -4px; bottom: -4px; width: 8px; cursor: ew-resize; }
  .edge::after { content: ""; position: absolute; top: 0; bottom: 0; left: 3px; width: 2px; border-radius: 1px; background: var(--color-text); }
  .edge--start { left: -4px; }
  .edge--end { right: -4px; }
  /* Passages retirés : hachures sur la couleur « danger » (tokens : correct en sombre comme en clair). */
  .over-cut { position: absolute; top: 0; bottom: 0; border-radius: 3px; background: var(--color-danger); opacity: 0.7; }
  .cut {
    position: absolute; top: 0; bottom: 0; border-inline: 1px solid var(--color-danger);
    background: repeating-linear-gradient(135deg, color-mix(in srgb, var(--color-danger) 34%, transparent) 0 4px, color-mix(in srgb, var(--color-danger) 10%, transparent) 4px 8px);
  }
  .over-chap { position: absolute; top: -2px; bottom: -2px; width: 1px; background: var(--color-subtext); }
  .chap {
    position: absolute; top: 0; bottom: 0; display: flex; align-items: center; min-width: 2px; padding: 0 var(--sp-2);
    border-left: 1px solid var(--color-border2); background: var(--color-layer-2); overflow: visible;
  }
  .chap--alt { background: color-mix(in srgb, var(--color-accent-fill) 16%, var(--color-layer-1)); }
  .chap--sel { outline: 1px solid var(--color-accent); outline-offset: -1px; z-index: 1; }
  .chap-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-2xs); color: var(--color-text); pointer-events: none; }
  .edge--chap::after { background: var(--color-accent); }
  .cut--sel { outline: 1px solid var(--color-text); outline-offset: -1px; }
  .cut--new { top: 18px; border: 1px dashed var(--color-text); background: var(--pressed-veil); }
  .edge--cut::after { background: var(--color-danger); }
  .loop { position: absolute; top: 18px; bottom: 0; background: var(--pressed-veil); border-inline: 1px solid var(--color-warning); }
  .mark { position: absolute; top: 18px; bottom: 0; width: 0; border-left: 2px solid var(--color-warning); }
  .mark-label { position: absolute; bottom: 2px; left: var(--sp-2); font-size: var(--fs-2xs); color: var(--color-warning); white-space: nowrap; }
  .head { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--color-text); pointer-events: none; }
</style>
