<!--
  ChapterTimeline — frise du fichier entier : un repère par chapitre, la tête de lecture, et le clic / glissé pour se déplacer.
  · Frise : clic ou glissé = `onseek(ms)` (la position suit le pointeur). Elle expose un curseur (`role="slider"`) ; les flèches
    et Espace sont gérés par la fenêtre (`ChapterEditorModal`), pas ici.
  · Repères : clic = `onselect(i)` ; glissé (si `editable`) = aperçu en direct (`onseek`) puis `onmove(i, ms)` au relâchement,
    c'est la fenêtre qui valide (voisins, durée) via `shiftChapterStart`. Tant qu'on glisse, le repère suit le pointeur.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import type { ChapterInfo } from "#lib/stores/types";
  import { formatTimecode } from "#lib/stores/encoding/chapterEdits";
  import { markerPercent, msFromRatio } from "#lib/inspector/chapterEditorModel";

  type Props = {
    chapters: readonly ChapterInfo[];
    durationMs: number;
    timeMs: number;
    /** Chapitre mis en avant (le dernier cliqué ou déplacé), -1 = aucun. */
    selected?: number;
    editable?: boolean;
    onseek: (ms: number) => void;
    onselect: (index: number) => void;
    onmove: (index: number, ms: number) => void;
  };
  let { chapters, durationMs, timeMs, selected = -1, editable = true, onseek, onselect, onmove }: Props = $props();

  /** En dessous, un « glissé » reste un simple clic (tremblement de la main). */
  const DRAG_THRESHOLD_PX = 4;

  let track = $state<HTMLDivElement | null>(null);
  let scrubbing = false;
  let drag = $state<{ index: number; ms: number; moved: boolean; startX: number } | null>(null);

  const durationSecs = $derived(durationMs / 1000);
  const head = $derived(markerPercent(timeMs / 1000, durationSecs));

  function ratioAt(clientX: number): number {
    const r = track?.getBoundingClientRect();
    return r && r.width > 0 ? (clientX - r.left) / r.width : 0;
  }

  function trackDown(e: PointerEvent) {
    if (e.button !== 0 || !track || !(durationMs > 0)) return;
    scrubbing = true;
    track.setPointerCapture(e.pointerId);
    onseek(msFromRatio(ratioAt(e.clientX), durationMs));
  }
  function trackMove(e: PointerEvent) {
    if (scrubbing) onseek(msFromRatio(ratioAt(e.clientX), durationMs));
  }
  function trackUp(e: PointerEvent) {
    scrubbing = false;
    track?.releasePointerCapture?.(e.pointerId);
  }

  function markDown(e: PointerEvent, index: number) {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag = { index, ms: chapters[index].start_secs * 1000, moved: false, startX: e.clientX };
  }
  function markMove(e: PointerEvent) {
    if (!drag || !editable) return;
    if (!drag.moved && Math.abs(e.clientX - drag.startX) < DRAG_THRESHOLD_PX) return;
    const ms = msFromRatio(ratioAt(e.clientX), durationMs);
    drag = { ...drag, ms, moved: true };
    onseek(ms);
  }
  function markUp(e: PointerEvent) {
    const d = drag;
    drag = null;
    (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    if (!d) return;
    if (d.moved) onmove(d.index, d.ms);
    else onselect(d.index);
  }
  const markCancel = () => (drag = null);

  const labelOf = (c: ChapterInfo, i: number) => `Chapitre ${i + 1} à ${formatTimecode(c.start_secs)}${c.title.trim() ? ` — ${c.title.trim()}` : ""}`;
</script>

<div class="tl">
  <div
    bind:this={track}
    class="track"
    role="slider"
    tabindex="0"
    aria-label="Position dans le fichier"
    aria-valuemin={0}
    aria-valuemax={Math.round(durationSecs)}
    aria-valuenow={Math.round(timeMs / 1000)}
    aria-valuetext={formatTimecode(timeMs / 1000)}
    onpointerdown={trackDown}
    onpointermove={trackMove}
    onpointerup={trackUp}
    onpointercancel={trackUp}
  >
    <span class="head" style:left="{head}%"></span>
  </div>
  <div class="marks">
    {#each chapters as c, i (i)}
      <Button
        size="sm"
        variant="ghost"
        class="tl-mark"
        data-selected={selected === i}
        data-dragging={drag?.index === i && drag.moved}
        style="left: {markerPercent(drag?.index === i ? drag.ms / 1000 : c.start_secs, durationSecs)}%"
        title={labelOf(c, i)}
        aria-label={labelOf(c, i)}
        onpointerdown={(e: PointerEvent) => markDown(e, i)}
        onpointermove={markMove}
        onpointerup={markUp}
        onpointercancel={markCancel}
      ></Button>
    {/each}
  </div>
</div>

<style>
  .tl { position: relative; height: 28px; }
  .track { position: absolute; inset: 0; border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: var(--color-layer-2); touch-action: none; }
  .head { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: var(--color-accent); pointer-events: none; }
  /* Les repères flottent au-dessus de la frise ; seule leur poignée capte le pointeur. */
  .marks { position: absolute; inset: 0; pointer-events: none; }
  .tl :global(.btn.tl-mark) {
    position: absolute; top: 2px; bottom: 2px; width: 10px; min-width: 0; min-height: 0; padding: 0; margin-left: -5px;
    border-radius: 2px; background: var(--color-subtext2); pointer-events: auto; touch-action: none;
  }
  .tl :global(.btn.tl-mark[data-selected="true"]),
  .tl :global(.btn.tl-mark[data-dragging="true"]) { background: var(--color-accent); }
</style>
