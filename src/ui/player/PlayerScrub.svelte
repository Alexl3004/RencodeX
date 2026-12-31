<!--
  PlayerScrub — barre de lecture du lecteur agrandi : un segment par chapitre, position exacte sous la poignée ; au
  survol ou pendant le glissement, vignette, chapitre et temps de l'endroit visé. Les touches (← → Début Fin) sont celles
  du lecteur. `thumb` rend une image (en cache) ; une seule extraction à la fois, la dernière demandée.
-->
<script lang="ts">
  import { onDestroy } from "svelte";
  import { previewCenter, previewMs, segmentAt, segmentFill, timeAtPointer, type ScrubSegment } from "#lib/inspector/playerScrub";
  import { playerTimecode } from "#lib/inspector/playerTracks";

  let { segments, currentMs, totalMs, blur = false, onseek, thumb }: {
    segments: ScrubSegment[];
    currentMs: number;
    totalMs: number;
    /** Anti-spoil : vignettes floutées. */
    blur?: boolean;
    onseek: (ms: number) => void;
    thumb: (ms: number) => Promise<string | null>;
  } = $props();

  const CARD_W = 200;
  let bar = $state<HTMLElement | null>(null);
  let dragging = $state(false);
  let hover = $state<{ ms: number; width: number } | null>(null);
  let shot = $state<string | null>(null);

  const pct = $derived(totalMs > 0 ? Math.max(0, Math.min(100, (currentMs / totalMs) * 100)) : 0);
  const at = (ms: number) => (totalMs > 0 ? (ms / totalMs) * 100 : 0);
  const now = $derived(segmentAt(segments, currentMs));

  let wanted: number | null = null;
  let running = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  async function pump() {
    if (running) return;
    running = true;
    while (wanted !== null) {
      const ms = wanted;
      wanted = null;
      const src = await thumb(ms);
      if (hover) shot = src;
    }
    running = false;
  }
  onDestroy(() => { clearTimeout(timer); wanted = null; });

  function msOf(e: PointerEvent): number {
    const r = bar!.getBoundingClientRect();
    const ms = timeAtPointer(e.clientX, r.left, r.width, totalMs);
    hover = { ms, width: r.width };
    clearTimeout(timer);
    timer = setTimeout(() => { wanted = previewMs(ms, totalMs); void pump(); }, 90);
    return ms;
  }
  function onDown(e: PointerEvent) {
    if (e.button !== 0) return;
    bar!.setPointerCapture(e.pointerId);
    dragging = true;
    onseek(msOf(e));
  }
  function onMove(e: PointerEvent) {
    const ms = msOf(e);
    if (dragging) onseek(ms);
  }
  function onUp(e: PointerEvent) {
    dragging = false;
    const r = bar!.getBoundingClientRect();
    if (e.type === "pointercancel" || e.clientY < r.top || e.clientY > r.bottom) leave();
  }
  function leave() {
    if (dragging) return;
    clearTimeout(timer);
    wanted = null;
    hover = null;
    shot = null;
  }
</script>

<div
  class="ps" class:ps--drag={dragging} bind:this={bar} role="slider" tabindex="0" aria-label="Position"
  aria-valuemin={0} aria-valuemax={Math.round(totalMs / 1000)} aria-valuenow={Math.round(currentMs / 1000)}
  aria-valuetext="{playerTimecode(currentMs)}{now.title ? `, ${now.title}` : ''}"
  onpointerdown={onDown} onpointermove={onMove} onpointerup={onUp} onpointercancel={onUp} onpointerleave={leave}
>
  {#each segments as s, i (s.startMs)}
    <span class="ps-seg" class:ps-seg--last={i === segments.length - 1} style:left="{at(s.startMs)}%" style:width="{at(s.endMs - s.startMs)}%">
      <span class="ps-track"><span class="ps-fill" style:width="{segmentFill(s, currentMs)}%"></span></span>
    </span>
  {/each}
  <span class="ps-knob" style:left="{pct}%"></span>
  {#if hover && totalMs > 0}
    {@const seg = segmentAt(segments, hover.ms)}
    <div class="ps-card" style:width="{CARD_W}px" style:left="{previewCenter(hover.ms, totalMs, hover.width, CARD_W)}px">
      <div class="ps-shot">{#if shot}<img src={shot} alt="" class:ps-blur={blur} draggable="false" />{/if}</div>
      <p class="ps-cap"><span class="truncate">{seg.title}</span><b>{playerTimecode(hover.ms)}</b></p>
    </div>
  {/if}
</div>

<style>
  .ps { position: relative; height: 20px; outline: none; touch-action: none; }
  .ps-seg { position: absolute; top: 0; bottom: 0; display: flex; align-items: center; padding-right: 3px; }
  .ps-seg--last { padding-right: 0; }
  .ps-track { flex: 1 1 0; min-width: 0; height: 4px; overflow: hidden; border-radius: var(--radius-full); background: var(--player-track); transition: height calc(0.12s * var(--motion-scale, 1)) var(--ease); }
  .ps:hover .ps-track, .ps--drag .ps-track, .ps:focus-visible .ps-track { height: 6px; }
  .ps-fill { display: block; height: 100%; background: var(--player-fg); }
  .ps-knob { position: absolute; top: 50%; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 50%; background: var(--player-fg); pointer-events: none; }
  .ps:focus-visible .ps-knob { outline: 2px solid var(--player-fg); outline-offset: 2px; }
  .ps-card {
    position: absolute; bottom: calc(100% + var(--sp-3)); z-index: 4; transform: translateX(-50%); overflow: hidden; pointer-events: none;
    border: 1px solid var(--player-track); border-radius: var(--r-ctl); background: var(--color-viewer); box-shadow: var(--sh-popover);
  }
  .ps-shot { aspect-ratio: 16 / 9; overflow: hidden; background: var(--color-viewer); }
  .ps-shot img { display: block; width: 100%; height: 100%; object-fit: contain; }
  .ps-shot .ps-blur { filter: blur(calc(var(--spoiler-blur) / 2)); transform: scale(var(--spoiler-scale)); }
  .ps-cap { display: flex; justify-content: space-between; gap: var(--sp-4); min-width: 0; margin: 0; padding: var(--sp-2) var(--sp-4); font-size: var(--fs-xs); color: var(--player-fg); }
  .ps-cap b { flex: none; font-weight: 600; font-variant-numeric: tabular-nums; }
  @media (forced-colors: active) { .ps-track { background: CanvasText; } .ps-fill, .ps-knob { background: Highlight; } }
</style>
