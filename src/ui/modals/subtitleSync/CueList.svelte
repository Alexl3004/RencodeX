<!--
  CueList — liste virtualisée des répliques (piste CALÉE) : recherche, sélection, réplique active en surbrillance.
  Clic : sélectionne et place l'aperçu au début de la réplique. Maj + clic : sélectionne seulement (la position de
  l'aperçu ne bouge pas), pour ensuite aller à l'image voulue et caler. Fenêtrage : `computeWindow` (virtualWindow).
-->
<script lang="ts">
  import { Button, Field } from "#components/base";
  import { X } from "@lucide/svelte";
  import { computeWindow, scrollTargetForRow } from "#lib/fileTable/virtualWindow";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { cueLine, filterCues, formatTimestamp } from "#lib/subtitles/syncModel";

  /** Hauteur d'une ligne (px) : fixe, c'est ce qui permet le fenêtrage. */
  const ROW_H = 28;

  let { sync }: { sync: SyncStore } = $props();

  let query = $state("");
  let scrollTop = $state(0);
  let viewH = $state(224);
  let el = $state<HTMLDivElement | null>(null);

  let rows = $derived(filterCues(sync.currentTrack.cues, query));
  let win = $derived(computeWindow({ total: rows.length, scrollTop, viewH, rowH: ROW_H }));
  let visible = $derived(rows.slice(win.start, win.end));

  // Défilement automatique vers la réplique active. Lit `el.scrollTop` (DOM, non réactif) pour ne pas se
  // relancer à chaque défilement manuel.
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
    pick(rows[next].index, false);
    if (el) {
      const t = scrollTargetForRow(next, { scrollTop: el.scrollTop, clientHeight: el.clientHeight, rowH: ROW_H });
      if (t !== null) el.scrollTop = t;
    }
  }
</script>

<section class="list" aria-label="Répliques">
  <div class="search">
    <Field size="sm" placeholder="Rechercher dans les répliques" aria-label="Rechercher dans les répliques" bind:value={query} />
    {#if query}
      <Button size="sm" variant="ghost" aria-label="Effacer la recherche" onclick={() => (query = "")}><X class="ico" /></Button>
    {/if}
    <span class="count">{rows.length === sync.currentTrack.cues.length ? `${rows.length} répliques` : `${rows.length} / ${sync.currentTrack.cues.length}`}</span>
  </div>

  <div
    class="viewport"
    bind:this={el}
    bind:clientHeight={viewH}
    onscroll={(e) => (scrollTop = e.currentTarget.scrollTop)}
    onkeydown={onKey}
    role="listbox"
    tabindex="0"
    aria-label="Liste des répliques"
  >
    {#if rows.length === 0}
      <p class="empty">Aucune réplique ne correspond.</p>
    {:else}
      <div style:height="{win.padTop}px" aria-hidden="true"></div>
      {#each visible as r (r.index)}
        {@const active = r.index === sync.activeIndex}
        {@const selected = r.index === sync.selectedCueIndex}
        <div
          class="row"
          class:row--active={active}
          class:row--selected={selected}
          role="option"
          tabindex="-1"
          aria-selected={selected}
          title={cueLine(r.cue.text)}
          onclick={(e) => pick(r.index, e.shiftKey)}
          onkeydown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(r.index, e.shiftKey); } }}
        >
          <span class="num">{r.cue.index}</span>
          <span class="ts">{formatTimestamp(r.cue.startMs)}</span>
          <span class="txt">{cueLine(r.cue.text)}</span>
        </div>
      {/each}
      <div style:height="{win.padBottom}px" aria-hidden="true"></div>
    {/if}
  </div>
  <p class="help">Clic : aller à la réplique · Maj + clic : la sélectionner sans bouger l'image.</p>
</section>

<style>
  /* Jetons --sp-N : sp-4 = 8 px (les anciens repli « var(--sp-2, 8px) » ne s'appliquaient jamais : sp-2 vaut 4 px). */
  .list { display: flex; flex-direction: column; gap: var(--sp-4); }
  .search { display: flex; align-items: center; gap: var(--sp-4); }
  /* Le champ occupe la largeur restante (sinon il garde sa largeur native et tronque le placeholder). */
  .search :global(input.ctl-input) { flex: 1 1 0; min-width: 0; }
  .count { margin-left: auto; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .viewport { height: 224px; overflow-y: auto; border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: var(--color-layer-2); }
  .row { display: grid; grid-template-columns: 48px 100px 1fr; align-items: center; gap: var(--sp-2, 8px); height: 28px; padding: 0 var(--sp-2, 8px); border-left: 2px solid transparent; font-size: var(--fs-sm); }
  .row:hover { background: var(--row-hover, var(--row-selected)); }
  .row--active { background: var(--row-selected); border-left-color: var(--color-accent); }
  .row--selected { outline: 1px solid var(--color-accent); outline-offset: -1px; }
  .num { color: var(--color-subtext2); font-variant-numeric: tabular-nums; text-align: right; }
  .ts { color: var(--color-subtext); font-family: var(--font-mono), monospace; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
  .txt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .empty { margin: 0; padding: var(--sp-3, 12px); font-size: var(--fs-sm); color: var(--color-subtext); }
  .help { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>
