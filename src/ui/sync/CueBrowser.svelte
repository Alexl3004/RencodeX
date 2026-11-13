<!--
  CueBrowser — répliques de la piste CALÉE (panneau du calage, direction Studio) : recherche, liste virtualisée, réplique
  active en accent, réplique sélectionnée encadrée. Clic : sélectionne et place la vidéo au début de la réplique ;
  Maj + clic : sélectionne sans bouger l'image (pour aller ensuite à l'image voulue et caler). ↑ / ↓ / Début / Fin.
  Même comportement que l'ancienne liste (fenêtrage `computeWindow`).
-->
<script lang="ts">
  import { Button, Field } from "#components/base";
  import { X } from "@lucide/svelte";
  import { computeWindow, scrollTargetForRow } from "#lib/fileTable/virtualWindow";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { cueLine, filterCues, formatTimestamp } from "#lib/subtitles/syncModel";

  const ROW_H = 28;
  let { sync }: { sync: SyncStore } = $props();

  let query = $state("");
  let scrollTop = $state(0);
  let viewH = $state(280);
  let el = $state<HTMLDivElement | null>(null);

  const rows = $derived(filterCues(sync.currentTrack.cues, query));
  const win = $derived(computeWindow({ total: rows.length, scrollTop, viewH, rowH: ROW_H }));
  const visible = $derived(rows.slice(win.start, win.end));
  const ts = (ms: number) => formatTimestamp(ms).replace(",", ".");

  $effect(() => {
    const idx = rows.findIndex((r) => r.index === sync.activeIndex);
    if (idx < 0 || !el) return;
    const t = scrollTargetForRow(idx, { scrollTop: el.scrollTop, clientHeight: el.clientHeight, rowH: ROW_H });
    if (t !== null) el.scrollTop = t;
  });

  function pick(index: number, shift: boolean) {
    sync.selectCue(index);
    if (!shift) sync.setTimeMs(sync.currentTrack.cues[index].startMs);
  }

  function onKey(e: KeyboardEvent) {
    if (rows.length === 0) return;
    const pos = rows.findIndex((r) => r.index === (sync.selectedCueIndex ?? sync.activeIndex));
    let next = -1;
    if (e.key === "ArrowDown") next = Math.min(rows.length - 1, pos + 1);
    else if (e.key === "ArrowUp") next = Math.max(0, pos < 0 ? 0 : pos - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = rows.length - 1;
    else return;
    e.preventDefault();
    e.stopPropagation();
    pick(rows[next].index, e.shiftKey);
    if (el) {
      const t = scrollTargetForRow(next, { scrollTop: el.scrollTop, clientHeight: el.clientHeight, rowH: ROW_H });
      if (t !== null) el.scrollTop = t;
    }
  }
</script>

<div class="cb">
  <div class="cb-search">
    <Field size="sm" placeholder="Rechercher une réplique" aria-label="Rechercher dans les répliques" bind:value={query} />
    {#if query}<Button size="sm" variant="ghost" aria-label="Effacer la recherche" onclick={() => (query = "")}><X class="ico" aria-hidden="true" /></Button>{/if}
  </div>
  <div
    class="cb-list"
    bind:this={el}
    bind:clientHeight={viewH}
    onscroll={(e) => (scrollTop = e.currentTarget.scrollTop)}
    onkeydown={onKey}
    role="listbox"
    tabindex="0"
    aria-label="Liste des répliques"
  >
    {#if rows.length === 0}
      <p class="cb-empty">Aucune réplique ne correspond.</p>
    {:else}
      <div style:height="{win.padTop}px" aria-hidden="true"></div>
      {#each visible as r (r.index)}
        {@const active = r.index === sync.activeIndex}
        {@const selected = r.index === sync.selectedCueIndex}
        <div
          class="cb-row"
          class:cb-row--active={active}
          class:cb-row--sel={selected}
          role="option"
          tabindex="-1"
          aria-selected={selected}
          title={cueLine(r.cue.text)}
          onclick={(e) => pick(r.index, e.shiftKey)}
          onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(r.index, e.shiftKey); } }}
        >
          <span class="cb-ts">{ts(r.cue.startMs)}</span>
          <span class="cb-txt">{cueLine(r.cue.text)}</span>
        </div>
      {/each}
      <div style:height="{win.padBottom}px" aria-hidden="true"></div>
    {/if}
  </div>
  <p class="cb-help">Clic : aller à la réplique · Maj + clic : la sélectionner sans bouger l'image.</p>
</div>

<style>
  .cb { display: flex; flex-direction: column; gap: var(--sp-3); }
  .cb-search { display: flex; align-items: center; gap: var(--sp-2); }
  .cb-search :global(input.ctl-input) { flex: 1 1 0; min-width: 0; }
  .cb-list { height: 280px; overflow-y: auto; border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: var(--color-layer-0); }
  .cb-list:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
  .cb-row {
    display: grid; grid-template-columns: 6.5rem minmax(0, 1fr); align-items: center; gap: var(--sp-3);
    height: 28px; padding: 0 var(--sp-4); border-bottom: 1px solid var(--row-line); font-size: var(--fs-sm);
  }
  .cb-row:hover { background: var(--row-hover); }
  .cb-row--active { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .cb-row--sel { outline: 1px solid var(--color-accent); outline-offset: -1px; }
  .cb-ts { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .cb-txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .cb-empty { margin: 0; padding: var(--sp-5); font-size: var(--fs-sm); color: var(--color-subtext); }
  .cb-help { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>
