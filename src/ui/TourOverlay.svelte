<!-- TourOverlay.svelte — visite guidée : met un élément en surbrillance et affiche une bulle
     d'explication. Les étapes sont dans `tourModel.ts`, l'état dans `tour.svelte.ts`.
     Une étape de menu met en évidence le bouton du menu (fermé), pas une fenêtre ni une entrée. -->
<script lang="ts">
  import { Button } from "$components/base";
  import { tick, untrack } from "svelte";
  import { tour } from "$lib/stores/app/tour.svelte";
  import { tourSelector, computePlacement, spotlightRect, type Placement, type Rect } from "$lib/stores/app/tourModel";
  import { ChevronLeft, ChevronRight, X } from "@lucide/svelte";

  /**
   * Ferme les fenêtres d'outil avant de commencer (la visite part de l'Accueil, où se trouvent les éléments visés) ;
   * `false` = une garde refuse (ex. modifications Discord non enregistrées) : la visite n'est pas lancée.
   */
  let { closeAllWindows }: { closeAllWindows: () => Promise<boolean> } = $props();

  let bubbleEl = $state<HTMLElement | null>(null);
  let nextBtn  = $state<HTMLButtonElement | null>(null);
  let rect     = $state<Rect | null>(null);
  let place    = $state<Placement | null>(null);
  let targetEl: HTMLElement | null = null;
  let token = 0;

  const hole = $derived(rect ? spotlightRect(rect) : null);

  function measure() {
    if (!targetEl) return;
    const r = targetEl.getBoundingClientRect();
    rect = { top: r.top, left: r.left, width: r.width, height: r.height };
    const w = bubbleEl?.offsetWidth ?? 320;
    const h = bubbleEl?.offsetHeight ?? 170;
    place = computePlacement(rect, { w, h }, { w: window.innerWidth, h: window.innerHeight });
  }

  async function locate(selector: string, mine: number): Promise<HTMLElement | null> {
    for (let i = 0; i < 24; i++) {
      if (mine !== token) return null;
      const el = document.querySelector<HTMLElement>(selector);
      if (el && el.getBoundingClientRect().width > 0) return el;
      await new Promise((r) => setTimeout(r, 50));
    }
    return null;
  }

  // Au démarrage : retour à l'Accueil. Les étapes `menu-*` visent le bouton du menu fermé : aucune fenêtre n'est ouverte.
  $effect(() => {
    if (!tour.visible) return;
    untrack(() => { void closeAllWindows().then((ok) => { if (!ok) tour.cancel(); }); });
  });

  // À chaque étape : trouve l'élément, le met en évidence, place la bulle.
  $effect(() => {
    if (!tour.visible) { targetEl = null; rect = null; place = null; return; }
    const selector = tourSelector(tour.step);
    const mine = ++token;
    void (async () => {
      const el = await locate(selector, mine);
      if (mine !== token) return;
      if (!el) { untrack(() => tour.next()); return; } // élément absent : on saute l'étape
      targetEl = el;
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
      measure();
      await tick();
      measure();
      nextBtn?.focus();
    })();
  });

  function onKeydown(e: KeyboardEvent) {
    if (!tour.visible) return;
    const handled = (fn: () => void) => { e.preventDefault(); e.stopPropagation(); fn(); };
    if (e.key === "Escape")                         return handled(() => tour.close());
    if (e.key === "ArrowRight" || e.key === "Enter") return handled(() => tour.next());
    if (e.key === "ArrowLeft")                      return handled(() => tour.back());
    // Pas de raccourcis globaux (Ctrl+O…) derrière la visite.
    if (e.ctrlKey || e.metaKey || e.altKey) { e.preventDefault(); e.stopPropagation(); }
  }
</script>

<svelte:window onkeydowncapture={onKeydown} onresize={measure} />

{#if tour.visible}
  <div class="shield" role="presentation"></div>
  {#if hole}
    <div class="hole" style={`top:${hole.top}px;left:${hole.left}px;width:${hole.width}px;height:${hole.height}px;`}></div>
  {/if}
  <div class="bubble" class:bubble--ready={!!place} bind:this={bubbleEl}
       role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text"
       data-side={place?.side}
       style={place ? `top:${place.top}px;left:${place.left}px;--arrow:${place.arrow}px;` : "top:-9999px;left:-9999px;"}>
    <span class="arrow" aria-hidden="true"></span>
    <button type="button" class="close" aria-label="Passer la visite" onclick={() => tour.close()}><X class="w-3.5 h-3.5" /></button>
    <div class="count">Visite guidée · {tour.index + 1} sur {tour.count}</div>
    <h2 id="tour-title">{tour.step.title}</h2>
    <p id="tour-text">{tour.step.text}</p>
    <div class="dots" aria-hidden="true">
      {#each Array(tour.count) as _, i}<span class="d" class:d--on={i === tour.index}></span>{/each}
    </div>
    <div class="foot">
      <button type="button" class="link" onclick={() => tour.close()}>Passer la visite</button>
      <span class="spacer"></span>
      {#if !tour.isFirst}
        <Button variant="secondary" onclick={() => tour.back()}><ChevronLeft class="w-3.5 h-3.5" /> Précédent</Button>
      {/if}
      <Button variant="primary" bind:el={nextBtn} onclick={() => tour.next()}>
        {tour.isLast ? "Terminer" : "Suivant"}{#if !tour.isLast}<ChevronRight class="w-3.5 h-3.5" />{/if}
      </Button>
    </div>
  </div>
{/if}

<style>
  .shield { position: fixed; inset: 0; z-index: 9990; background: transparent; }
  .hole {
    position: fixed; z-index: 9991; pointer-events: none;
    border-radius: var(--radius-sm, 6px);
    box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.6), 0 0 0 2px var(--color-accent);
  }
  @media (prefers-reduced-motion: no-preference) {
    .hole { transition: top 0.2s ease, left 0.2s ease, width 0.2s ease, height 0.2s ease; }
  }
  .bubble {
    position: fixed; z-index: 9992; width: 320px; max-width: calc(100vw - 24px); box-sizing: border-box;
    padding: 14px 16px 12px; display: flex; flex-direction: column; gap: 8px;
    background: var(--color-panel); color: var(--color-text);
    border: 1px solid var(--color-border); border-radius: var(--radius-md);
    box-shadow: 0 16px 48px rgba(0, 0, 0, 0.55);
    visibility: hidden;
  }
  .bubble--ready { visibility: visible; }
  .count { font-size: var(--fs-xs); color: var(--color-subtext); padding-right: 24px; }
  h2 { margin: 0; font-size: var(--fs-md, 14px); font-weight: 600; }
  p { margin: 0; font-size: var(--fs-sm); color: var(--color-subtext); line-height: 1.5; }
  .close {
    position: absolute; top: 8px; right: 8px; width: 24px; height: 24px; display: flex; align-items: center; justify-content: center;
    background: transparent; border: none; border-radius: var(--radius-xs); color: var(--color-subtext); cursor: pointer;
  }
  .close:hover { background: var(--color-surface-hover, rgba(255,255,255,0.06)); color: var(--color-text); }
  .dots { display: flex; gap: 5px; }
  .d { width: 6px; height: 6px; border-radius: 50%; background: var(--color-border); }
  .d--on { background: var(--color-accent); }
  .foot { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
  .spacer { flex: 1; }
  .link { background: none; border: none; padding: 0; font-size: var(--fs-xs); color: var(--color-subtext); cursor: pointer; text-decoration: underline; }
  .link:hover { color: var(--color-text); }

  /* Flèche : petit carré tourné sur le bord de la bulle tourné vers l'élément visé. */
  .arrow {
    position: absolute; width: 10px; height: 10px; background: var(--color-panel);
    border: 1px solid var(--color-border); transform: rotate(45deg);
  }
  .bubble[data-side="bottom"] .arrow { top: -6px;    left: calc(var(--arrow) - 5px); border-right: none; border-bottom: none; }
  .bubble[data-side="top"]    .arrow { bottom: -6px; left: calc(var(--arrow) - 5px); border-left: none;  border-top: none; }
  .bubble[data-side="right"]  .arrow { left: -6px;   top: calc(var(--arrow) - 5px);  border-right: none; border-top: none; }
  .bubble[data-side="left"]   .arrow { right: -6px;  top: calc(var(--arrow) - 5px);  border-left: none;  border-bottom: none; }
</style>
