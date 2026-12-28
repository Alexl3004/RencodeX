<!-- TourOverlay.svelte — visite guidée : met un élément en lumière et affiche une bulle à côté. Les étapes sont dans
     `tourModel.ts`, l'état dans `tour.svelte.ts`. La visite se joue sur la file : ce qui la recouvre est fermé au départ, sauf
     un travail en attente (revue, Studio), qui la fait renoncer. Clavier : → / ← changent d'étape, Échap ferme, Tab reste
     dans la bulle, Entrée active le bouton qui a le focus. -->
<script lang="ts">
  import { Button } from "#components/base";
  import { tick, untrack } from "svelte";
  import { batchSummaryUi } from "#lib/stores/encoding/batchSummaryUi.svelte";
  import { renderView } from "#lib/stores/encoding/renderView.svelte";
  import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
  import { ficheView } from "#lib/stores/app/ficheView.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { tour } from "#lib/stores/app/tour.svelte";
  import { tourSelector, centered, computePlacement, spotlightRect, type Rect } from "#lib/stores/app/tourModel";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { shortcutLabel } from "#lib/stores/prefs/shortcuts.store.svelte";

  /** Ferme la page d'outil affichée : la visite se joue sur la file. `false` : l'utilisateur a voulu y rester. */
  let { closeAllWindows }: { closeAllWindows: () => Promise<boolean> } = $props();

  let bubbleEl = $state<HTMLElement | null>(null);
  let nextBtn  = $state<HTMLButtonElement | null>(null);
  let hole     = $state<Rect | null>(null);
  let pos      = $state<{ top: number; left: number } | null>(null);
  let targetEl: HTMLElement | null = null;
  let returnFocus: HTMLElement | null = null;
  let token = 0;

  /** Raccourci actuel (personnalisable) de la recherche ; vide s'il est retiré. */
  const searchKey = $derived(shortcutLabel("command-palette"));
  /** File vide au départ de la visite : elle se termine sur le choix des vidéos. */
  const canAdd = $derived(encoder.files.length === 0);

  function measure() {
    if (!bubbleEl || !tour.step) return;
    const view = { w: window.innerWidth, h: window.innerHeight };
    const bubble = { w: bubbleEl.offsetWidth, h: bubbleEl.offsetHeight };
    if (!targetEl) { hole = null; pos = centered(bubble, view); return; }
    const r = targetEl.getBoundingClientRect();
    const rect = { top: r.top, left: r.left, width: r.width, height: r.height };
    hole = spotlightRect(rect, view);
    pos = computePlacement(rect, bubble, view, tour.step.prefer);
  }

  function visibleTarget(targets: readonly string[]): HTMLElement | null {
    for (const t of targets) {
      const el = document.querySelector<HTMLElement>(tourSelector(t));
      if (el && el.getBoundingClientRect().width > 0) return el;
    }
    return null;
  }
  /** Laisse à l'écran le temps de revenir à la file ; `null` = rien à désigner, la bulle se pose au milieu. */
  async function locate(targets: readonly string[], mine: number): Promise<HTMLElement | null> {
    for (let i = 0; i < 12 && mine === token; i++) {
      const el = visibleTarget(targets);
      if (el) return el;
      await new Promise((r) => setTimeout(r, 50));
    }
    return null;
  }

  async function showQueue() {
    if (startRecapUi.current || syncView.current) {
      tour.close();
      notice.show(startRecapUi.current ? "Terminez la revue avant de lancer la visite guidée" : "Fermez le Studio avant de lancer la visite guidée");
      return;
    }
    if (!(await closeAllWindows())) { tour.close(); return; }
    ficheView.close();
    batchSummaryUi.close();
    renderView.show(false);
  }

  $effect(() => {
    if (!tour.visible) return;
    untrack(() => {
      returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      void showQueue();
    });
    return () => { if (returnFocus?.isConnected) returnFocus.focus(); returnFocus = null; };
  });

  // À chaque étape : trouve l'élément, le met en lumière, place la bulle.
  $effect(() => {
    const step = tour.visible ? tour.step : null;
    const mine = ++token;
    if (!step) { targetEl = null; hole = null; pos = null; return; }
    void (async () => {
      const el = await locate(step.targets, mine);
      if (mine !== token) return;
      targetEl = el;
      el?.scrollIntoView({ block: "nearest", inline: "nearest" });
      await tick();
      measure();
      await tick(); // la bulle doit être visible pour recevoir le focus
      nextBtn?.focus();
    })();
  });

  function addVideos() {
    tour.close();
    window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: "add-files" })); // même chemin que Ctrl+O
  }

  /** Tab tourne dans la bulle : l'app derrière est voilée. */
  function cycleFocus(back: boolean) {
    const items = [...(bubbleEl?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])];
    if (items.length === 0) return;
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[at < 0 ? items.length - 1 : (at + (back ? -1 : 1) + items.length) % items.length].focus();
  }

  function onKeydown(e: KeyboardEvent) {
    if (!tour.visible) return;
    const handled = (fn: () => void) => { e.preventDefault(); e.stopPropagation(); fn(); };
    if (e.key === "Escape")     return handled(() => tour.close());
    if (e.key === "ArrowRight") return handled(() => { if (!tour.isLast) tour.next(); });
    if (e.key === "ArrowLeft")  return handled(() => tour.back());
    if (e.key === "Tab")        return handled(() => cycleFocus(e.shiftKey));
    // Entrée et Espace restent aux boutons de la bulle ; rien n'atteint l'app derrière (Ctrl+O, Suppr…).
    if (!bubbleEl?.contains(e.target as Node)) return handled(() => nextBtn?.focus());
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) e.preventDefault();
  }
</script>

<svelte:window onkeydowncapture={onKeydown} onresize={measure} />

{#if tour.visible && tour.step}
  {@const step = tour.step}
  <div class="shield" class:shield--veil={!hole} role="presentation"></div>
  {#if hole}
    <div class="hole" style={`transform:translate(${hole.left}px, ${hole.top}px);width:${hole.width}px;height:${hole.height}px;`}></div>
  {/if}
  <div class="bubble" class:bubble--ready={!!pos} class:bubble--wide={!!step.places} bind:this={bubbleEl}
       role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text"
       style={pos ? `top:${pos.top}px;left:${pos.left}px;` : "top:0;left:0;"}>
    <div class="top">
      <span>{tour.index + 1} sur {tour.count}</span>
      {#if !tour.isLast}<Button variant="ghost" size="sm" class="link" onclick={() => tour.close()}>Passer la visite</Button>{/if}
    </div>
    <h2 id="tour-title">{step.title}</h2>
    <div id="tour-text" class="text">
      {#if step.text}<p>{step.text}</p>{/if}
      {#if step.places}
        <dl>{#each step.places as [name, use] (name)}<dt>{name}</dt><dd>{use}</dd>{/each}</dl>
        <p>Vous cherchez un réglage ? {#if searchKey}<kbd>{searchKey}</kbd>{:else}La barre de recherche, en haut,{/if} le trouve par son nom.</p>
      {/if}
    </div>
    <div class="foot">
      {#if !tour.isFirst}<Button variant="ghost" onclick={() => tour.back()}>Précédent</Button>{/if}
      {#if tour.isLast && canAdd}
        <Button variant="ghost" onclick={() => tour.close()}>Terminer</Button>
        <Button variant="primary" bind:el={nextBtn} onclick={addVideos}>Ajouter mes vidéos</Button>
      {:else}
        <Button variant="primary" bind:el={nextBtn} onclick={() => tour.next()}>{tour.isLast ? "Terminer" : "Suivant"}</Button>
      {/if}
    </div>
  </div>
{/if}

<style>
  .shield { position: fixed; inset: 0; z-index: 9990; background: transparent; }
  .shield--veil { background: var(--scrim); }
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
    position: fixed; z-index: 9992; width: 360px; max-width: calc(100vw - 24px); box-sizing: border-box;
    padding: var(--sp-6); display: flex; flex-direction: column; gap: var(--sp-4);
    background: var(--color-layer-3); color: var(--color-text);
    border: 1px solid var(--color-border2); border-radius: var(--r-card);
    box-shadow: var(--sh-modal);
    visibility: hidden;
  }
  .bubble--wide { width: 400px; }
  .bubble--ready { visibility: visible; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .top :global(.btn.link) { min-height: 0; padding: 0; font-weight: 400; font-size: var(--fs-xs); color: var(--color-subtext); background: transparent; }
  .top :global(.btn.link:hover) { color: var(--color-text); }
  h2 { margin: 0; font-size: var(--fs-subtitle); font-weight: 600; }
  .text { display: flex; flex-direction: column; gap: var(--sp-4); font-size: var(--fs-body-lg); line-height: 1.5; }
  p { margin: 0; }
  dl { margin: 0; display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--sp-2) var(--sp-5); font-size: var(--fs-sm); }
  dt { font-weight: 600; }
  dd { margin: 0; color: var(--color-subtext); }
  kbd { padding: 0 var(--sp-3); font-family: var(--font-mono); font-size: var(--fs-xs); border: 1px solid var(--color-border2); border-radius: var(--r-ctl); }
  .foot { display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-4); margin-top: var(--sp-2); }
</style>
