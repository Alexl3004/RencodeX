<!--
  CompareCurtain — rideau de comparaison du lecteur agrandi : source à gauche, sortie à droite, limite à glisser (ou
  ← → quand elle a le focus). Les deux images sont des images fixes pleine définition prises au même instant ; tant
  qu'elles se préparent, la vidéo reste visible dessous et la limite ne bouge pas.
-->
<script lang="ts">
  import { ChevronsLeftRight } from "@lucide/svelte";
  import Loader from "#components/Loader.svelte";

  let { source, output, sourceLabel, outputLabel, preparing = false, failed = false, split = $bindable(50), sourceEl = $bindable(null), outputEl = $bindable(null) }: {
    /** Images des deux versions, `null` tant qu'elles ne sont pas prêtes. */
    source: string | null;
    output: string | null;
    sourceLabel: string;
    outputLabel: string;
    preparing?: boolean;
    failed?: boolean;
    /** Limite, en % de la largeur de l'image affichée dans le cadre. */
    split?: number;
    /** Images affichées, pour la loupe. */
    sourceEl?: HTMLImageElement | null;
    outputEl?: HTMLImageElement | null;
  } = $props();

  let root = $state<HTMLElement | null>(null);
  let dragging = false;
  const set = (v: number) => (split = Math.max(2, Math.min(98, v)));

  function onDown(e: PointerEvent) {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragging = true;
  }
  function onMove(e: PointerEvent) {
    const r = root?.getBoundingClientRect();
    if (dragging && r && r.width > 0) set(((e.clientX - r.left) / r.width) * 100);
  }
  const onUp = () => (dragging = false);
  function onKey(e: KeyboardEvent) {
    const step = e.key === "ArrowLeft" ? -2 : e.key === "ArrowRight" ? 2 : 0;
    if (!step || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    set(split + step * (e.shiftKey ? 5 : 1));
  }
</script>

<div class="cc" bind:this={root}>
  {#if source && output}
    <img bind:this={sourceEl} class="cc-img" src={source} alt="Source" draggable="false" />
    <img bind:this={outputEl} class="cc-img" style:clip-path="inset(0 0 0 {split}%)" src={output} alt="Sortie" draggable="false" />
  {/if}
  <!-- `data-own-keys` : le lecteur laisse ← → à cette poignée. -->
  <div
    class="cc-grip" data-own-keys style:left="{split}%" role="slider" tabindex="0" aria-label="Limite entre la source et la sortie"
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(split)} title="Glisser pour comparer (← →)"
    onpointerdown={onDown} onpointermove={onMove} onpointerup={onUp} onpointercancel={onUp} onkeydown={onKey}
  ><span class="cc-knob"><ChevronsLeftRight class="ico" aria-hidden="true" /></span></div>
  <span class="cc-tag cc-tag--l">{sourceLabel}</span>
  <span class="cc-tag cc-tag--r">{outputLabel}</span>
  {#if preparing || failed}
    <span class="cc-tag cc-wait" role="status">
      {#if failed}Comparaison impossible à cet endroit{:else}<Loader size={12} stroke={2} color="var(--player-fg)" speed={0.8} />Préparation des images…{/if}
    </span>
  {/if}
</div>

<style>
  .cc { position: absolute; inset: 0; z-index: 1; overflow: hidden; }
  .cc-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: var(--color-viewer); pointer-events: none; }
  .cc-grip { position: absolute; top: 0; bottom: 0; width: 32px; margin-left: -16px; outline: none; touch-action: none; }
  .cc-grip::before { content: ""; position: absolute; top: 0; bottom: 0; left: 15px; width: 2px; background: var(--player-fg); outline: 1px solid var(--player-chip); }
  .cc-knob {
    position: absolute; top: 50%; left: 0; display: grid; place-items: center; width: 32px; height: 32px; margin-top: -16px;
    border-radius: 50%; background: var(--player-fg); color: var(--color-viewer); outline: 1px solid var(--player-chip);
  }
  .cc-grip:focus-visible .cc-knob { outline: 2px solid var(--player-fg); outline-offset: 3px; }
  .cc-tag {
    position: absolute; top: calc(var(--bar-h) + var(--sp-5)); padding: var(--sp-2) var(--sp-4); border-radius: var(--r-ctl); background: var(--player-chip);
    font-size: var(--fs-xs); color: var(--player-fg); font-variant-numeric: tabular-nums; white-space: nowrap; pointer-events: none;
  }
  .cc-tag--l { left: var(--sp-6); }
  .cc-tag--r { right: var(--sp-6); }
  .cc-wait { left: 50%; display: inline-flex; align-items: center; gap: var(--sp-3); transform: translateX(-50%); }
</style>
