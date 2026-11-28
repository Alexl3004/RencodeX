<!-- TourOverlay.svelte — visite guidée : met un élément en surbrillance et affiche une bulle
     d'explication. Les étapes sont dans `tourModel.ts`, l'état dans `tour.svelte.ts`. -->
<script lang="ts">
  import { Button } from "#components/base";
  import { tick, untrack } from "svelte";
  import { tour } from "#lib/stores/app/tour.svelte";
  import { tourSelector, computePlacement, spotlightRect, type Placement, type Rect } from "#lib/stores/app/tourModel";
  import { ChevronLeft, ChevronRight } from "@lucide/svelte";

  /** Ramène l'interface sur l'Accueil, où se trouvent les éléments des premières étapes. */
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

  // Au démarrage : retour à l'Accueil.
  $effect(() => {
    if (tour.visible) untrack(() => { void closeAllWindows().then((ok) => { if (!ok) tour.cancel(); }); });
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
    <div class="hole" style={`transform:translate(${hole.left}px, ${hole.top}px);width:${hole.width}px;height:${hole.height}px;`}></div>
  {/if}
  <div class="bubble" class:bubble--ready={!!place} bind:this={bubbleEl}
       role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text"
       data-side={place?.side}
       style={place ? `top:${place.top}px;left:${place.left}px;--arrow:${place.arrow}px;` : "top:-9999px;left:-9999px;"}>
    <span class="arrow" aria-hidden="true"></span>
    <!-- Maquette L5-16 : « Étape N sur M » et « Passer la visite » en tête ; points, Précédent, Suivant en pied. -->
    <div class="top">
      <div class="count">Étape {tour.index + 1} sur {tour.count}</div>
      <Button variant="ghost" size="sm" class="link" onclick={() => tour.close()}>Passer la visite</Button>
    </div>
    <h2 id="tour-title">{tour.step.title}</h2>
    <p id="tour-text">{tour.step.text}</p>
    <div class="foot">
      <div class="dots" aria-hidden="true">
        {#each Array(tour.count) as _, i}<span class="d" class:d--done={i < tour.index} class:d--on={i === tour.index}></span>{/each}
      </div>
      <span class="spacer"></span>
      {#if !tour.isFirst}
        <Button variant="ghost" onclick={() => tour.back()}><ChevronLeft class="ico" aria-hidden="true" /> Précédent</Button>
      {/if}
      <Button variant="primary" bind:el={nextBtn} onclick={() => tour.next()}>
        {tour.isLast ? "Terminer" : "Suivant"}{#if !tour.isLast}<ChevronRight class="ico" />{/if}
      </Button>
    </div>
  </div>
{/if}

<style>
  .shield { position: fixed; inset: 0; z-index: 9990; background: transparent; }
  .hole {
    position: fixed; top: 0; left: 0; z-index: 9991; pointer-events: none;
    border-radius: var(--r-ctl);
    box-shadow: var(--sh-spotlight);
  }
  /* Le cadre glisse d'un élément à l'autre au rythme des déplacements de l'app (--dur-move, × vitesse) ; Windows
     (animations coupées, sauf « Toujours animer ») est déjà géré globalement dans app.css. Position par `transform`
     seulement (composité) ; la taille change d'un coup : animer width/height recalculait la mise en page ET repeignait
     l'ombre plein écran (--sh-spotlight) à chaque image. */
  .hole { transition: transform var(--dur-move) var(--ease); }
  :global(html[data-motion="none"]) .hole { transition: none; }
  .bubble {
    position: fixed; z-index: 9992; width: 320px; max-width: calc(100vw - 24px); box-sizing: border-box;
    padding: 14px 16px 12px; display: flex; flex-direction: column; gap: 8px;
    background: var(--color-layer-2); color: var(--color-text);
    border: 1px solid var(--color-border); border-radius: var(--radius-md);
    box-shadow: var(--sh-modal);
    visibility: hidden;
  }
  .bubble--ready { visibility: visible; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); }
  .count { font-size: var(--fs-xs); color: var(--color-subtext); }
  .top :global(.btn.link) { min-height: 0; padding: 0; font-weight: 400; font-size: var(--fs-xs); color: var(--color-subtext); background: transparent; }
  .top :global(.btn.link:hover) { color: var(--color-text); }
  h2 { margin: 0; font-size: var(--fs-subtitle); font-weight: 600; }
  p { margin: 0; font-size: var(--fs-body-lg); color: var(--color-text); line-height: 1.5; }
  .dots { display: flex; align-items: center; gap: var(--sp-2); }
  .d { width: var(--sp-2); height: var(--sp-2); border-radius: var(--radius-full); background: var(--color-border2); }
  .d--done { background: var(--color-subtext); }
  .d--on { width: var(--sp-6); background: var(--color-accent-fill); }
  .foot { display: flex; align-items: center; gap: 8px; margin-top: 4px; }
  .spacer { flex: 1; }

  /* Flèche : petit carré tourné sur le bord de la bulle tourné vers l'élément visé. */
  .arrow {
    position: absolute; width: 10px; height: 10px; background: var(--color-layer-2);
    border: 1px solid var(--color-border); transform: rotate(45deg);
  }
  .bubble[data-side="bottom"] .arrow { top: -6px;    left: calc(var(--arrow) - 5px); border-right: none; border-bottom: none; }
  .bubble[data-side="top"]    .arrow { bottom: -6px; left: calc(var(--arrow) - 5px); border-left: none;  border-top: none; }
  .bubble[data-side="right"]  .arrow { left: -6px;   top: calc(var(--arrow) - 5px);  border-right: none; border-top: none; }
  .bubble[data-side="left"]   .arrow { right: -6px;  top: calc(var(--arrow) - 5px);  border-left: none;  border-bottom: none; }
</style>
