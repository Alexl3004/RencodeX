<!--
  StudioList — la liste unique du Studio : chapitres (titres), répliques et passages retirés, dans l'ordre de la vidéo
  (#lib/sync/studioRows). Clic = choisir la ligne et y aller ; Maj + clic = la choisir sans bouger l'image ; clic droit =
  ses actions ; ↑ / ↓ passent à la voisine (StudioFrame). Seules les lignes visibles sont dans la page.
  La liste suit la ligne choisie, et la lecture quand la vidéo tourne.
-->
<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import { Button } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import { cueLine } from "#lib/subtitles/syncModel";
  import { describeLength } from "#lib/sync/cutModel";
  import { cueWindow, scrollToRow } from "#lib/sync/cueListWindow";
  import { clock, type StudioRow } from "#lib/sync/studioRows";

  let { rows, selected, now, onpick, oncontext, empty }: {
    rows: readonly StudioRow[];
    /** Rang de la ligne choisie ; −1 = aucune. */
    selected: number;
    /** Rang de la réplique en cours de lecture ; −1 = aucune. */
    now: number;
    onpick: (row: StudioRow, go: boolean) => void;
    oncontext: (at: { x: number; y: number }, row: StudioRow) => void;
    empty: Snippet;
  } = $props();

  const ROW_H = 28;
  let el = $state<HTMLDivElement | null>(null);
  let scrollTop = $state(0);
  let viewH = $state(400);
  const win = $derived(cueWindow({ total: rows.length, scrollTop, viewH, rowH: ROW_H }));
  const visible = $derived(rows.slice(win.start, win.end));

  function reveal(i: number) {
    if (!el || i < 0) return;
    const top = scrollToRow({ total: rows.length, scrollTop: el.scrollTop, viewH, rowH: ROW_H }, i);
    if (top !== null) el.scrollTop = top;
  }
  const key = (r: StudioRow | undefined) => (r ? `${r.kind}${r.index}` : "");
  const selectedKey = $derived(key(rows[selected]));
  $effect(() => { void selectedKey; void viewH; untrack(() => reveal(selected)); });
  $effect(() => {
    const i = now;
    untrack(() => { if (document.querySelector<HTMLVideoElement>(".studio-frame video")?.paused === false) reveal(i); });
  });

  const text = (r: StudioRow) => (r.kind === "cut" ? `Passage retiré jusqu'à ${clock(r.endMs)}` : (r.kind === "cue" ? cueLine(r.text) : r.text) || "(vide)");
  const length = (r: StudioRow) => (r.kind === "cue" ? "" : `${r.kind === "cut" ? "−" : ""}${describeLength(r.endMs - r.startMs)}`);
</script>

<div class="sl" role="group" aria-label="Répliques, chapitres et coupes" bind:this={el} bind:clientHeight={viewH} onscroll={(e) => (scrollTop = e.currentTarget.scrollTop)}>
  {#if rows.length === 0}
    <div class="sl-empty">{@render empty()}</div>
  {:else}
    <div style:height="{win.padTop}px" aria-hidden="true"></div>
    {#each visible as r, k (key(r))}
      {@const i = win.start + k}
      <Button variant="bare" class={["sl-row", `sl-row--${r.kind}`, r.removed && "sl-row--gone", i === now && "sl-row--now", i === selected && "sl-row--on"].filter(Boolean).join(" ")}
        aria-current={i === selected ? "true" : undefined} tabindex={i === (selected >= 0 ? selected : win.start) ? 0 : -1}
        title={r.kind === "cue" && r.removed ? `${text(r)} (dans un passage retiré)` : text(r)}
        onclick={(e) => onpick(r, !e.shiftKey)} oncontextmenu={(e) => { e.preventDefault(); oncontext(menuPoint(e), r); }}>
        <span class="sl-time">{clock(r.startMs)}</span>
        <span class="sl-text">{text(r)}</span>
        <span class="sl-len">{length(r)}</span>
      </Button>
    {/each}
    <div style:height="{win.padBottom}px" aria-hidden="true"></div>
  {/if}
</div>

<style>
  .sl { flex: 1 1 0; min-height: 0; overflow-y: scroll; }
  .sl-empty { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-4); padding: var(--sp-6); font-size: var(--fs-sm); color: var(--color-subtext); }
  .sl :global(.btn-bare.sl-row) {
    display: grid; grid-template-columns: 4rem minmax(0, 1fr) auto; align-items: center; gap: var(--sp-4); box-sizing: border-box;
    width: 100%; height: 28px; padding: 0 var(--sp-5); border-bottom: 1px solid var(--row-line); font-size: var(--fs-sm); color: var(--color-text);
  }
  .sl :global(.btn-bare.sl-row:hover) { background: var(--row-hover); }
  .sl :global(.btn-bare.sl-row:focus-visible) { outline: 2px solid var(--color-accent); outline-offset: -2px; }
  .sl-time { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .sl-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .sl-len { font-size: var(--fs-xs); color: var(--color-subtext); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .sl :global(.sl-row--chapter) { background: var(--color-layer-2); }
  .sl :global(.sl-row--chapter .sl-text) { font-weight: 600; }
  .sl :global(.sl-row--chapter .sl-time) { color: var(--color-warning); }
  .sl :global(.sl-row--cut :is(.sl-time, .sl-text)) { color: var(--color-danger); }
  .sl :global(.sl-row--gone .sl-text) { text-decoration: line-through; color: var(--color-subtext); }
  .sl :global(.sl-row--now .sl-time) { color: var(--color-text); font-weight: 700; }
  .sl :global(.btn-bare.sl-row--on) { background: var(--row-selected); box-shadow: var(--sh-row-bar-strong); }
  .sl :global(.sl-row--on .sl-text) { font-weight: 600; }
</style>
