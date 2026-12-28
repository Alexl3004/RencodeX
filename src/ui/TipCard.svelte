<!-- TipCard.svelte — conseil affiché la première fois qu'un écran s'ouvre (règles et textes : `tipsModel.ts`).
     Posé en bas à gauche de la zone centrale, au-dessus de la barre du bas : là où se trouvent Lancer, Pause et Annuler.
     Il ne bloque rien et ne prend pas le focus ; une région `status` toujours présente l'annonce aux lecteurs d'écran.
     Il part avec « Compris », ou au premier clic ailleurs une fois resté le temps d'être lu. Écran quitté avant : il reviendra. -->
<script lang="ts">
  import { untrack } from "svelte";
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { outputFolder } from "#lib/encoding/renderModel";
  import { revealPath } from "#lib/revealPath";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { onboarding } from "#lib/stores/app/onboarding.svelte";
  import { queueViews } from "#lib/stores/app/queueViews.svelte";
  import { tips } from "#lib/stores/app/tips.svelte";
  import { pickTip, tipFor, type TipContext, type TipView } from "#lib/stores/app/tipsModel";
  import { tour } from "#lib/stores/app/tour.svelte";

  let { view }: { view: TipView } = $props();

  /** Temps laissé à la lecture avant qu'un clic ailleurs ne ferme le conseil. */
  const READ_MS = 4000;

  // Un bilan relu au démarrage vient d'une session passée : seul un lot fini sous les yeux de l'utilisateur compte.
  let ranHere = $state(false);
  $effect(() => { if (encoder.encoding) ranHere = true; });

  const finished = $derived.by((): TipContext["finished"] => {
    const files = !encoder.encoding && ranHere ? (encoder.summary?.files ?? []) : [];
    if (files.length === 0 || files.some((f) => f.status !== "ok")) return null;
    const outcomes = files.map((f) => f.source_action?.outcome);
    return { files: files.length, originals: outcomes.includes("trashed") ? "trashed" : outcomes.includes("moved") ? "moved" : "kept" };
  });
  const ctx = $derived<TipContext>({
    view, finished,
    ready: encoder.files.filter((f) => f.status === "ready").length,
    inspector: inspectorPanel.shown,
    encoding: encoder.encoding,
  });
  const id = $derived(tips.on && !tour.visible && !onboarding.visible ? pickTip(ctx, tips.seen) : null);
  const tip = $derived(id ? tipFor(id, ctx) : null);
  const folder = $derived(tip?.openFolder ? outputFolder((encoder.summary?.files ?? []).map((f) => f.output_path ?? "")) : null);

  let cardEl = $state<HTMLElement | null>(null);
  let readable = false;
  $effect(() => {
    const shown = id;
    if (!shown) return;
    readable = false;
    const timer = setTimeout(() => { readable = true; }, READ_MS);
    return () => {
      clearTimeout(timer);
      if (readable) untrack(() => tips.markSeen(shown)); // écran quitté après lecture
    };
  });

  function dismiss() { if (id) tips.markSeen(id); }
  function onPointerDown(e: PointerEvent) {
    if (id && readable && !cardEl?.contains(e.target as Node)) dismiss();
  }
</script>

<svelte:window onpointerdowncapture={onPointerDown} />

{#if id === "file"}<div class="ring" style:width="{inspector.width}px" aria-hidden="true"></div>{/if}
<div class="tip-region" class:tip-region--views={view === "queue" && queueViews.shown} class:tip-region--up={!!notice.current} role="status">
  {#if tip}
    <div class="tip" bind:this={cardEl} role="group" aria-label="Conseil">
      <h2>{tip.title}</h2>
      <p>{tip.text}</p>
      <div class="foot">
        <Button variant="ghost" class="tip-off" onclick={() => tips.turnOff()}>Ne plus montrer de conseils</Button>
        {#if folder}
          <Button variant="secondary" onclick={() => { void revealPath(folder.dir); dismiss(); }}>Ouvrir le dossier</Button>
        {/if}
        <Button variant="primary" onclick={dismiss}>Compris</Button>
      </div>
    </div>
  {/if}
</div>

<style>
  .tip-region { position: absolute; left: var(--sp-6); bottom: var(--sp-6); z-index: calc(var(--z-quicklook) - 1); max-width: calc(100% - 2 * var(--sp-6)); }
  .tip-region--views { left: calc(var(--views-w) + var(--sp-6)); max-width: calc(100% - var(--views-w) - 2 * var(--sp-6)); }
  /* Un message (« 3 fichiers retirés ») occupe le même coin : le conseil se pose au-dessus. */
  .tip-region--up { bottom: calc(var(--ctl-h-lg) + var(--sp-6) + var(--sp-4)); }
  .tip {
    box-sizing: border-box; width: 360px; max-width: 100%; padding: var(--sp-6);
    display: flex; flex-direction: column; gap: var(--sp-4);
    background: var(--color-layer-3); color: var(--color-text);
    border: 1px solid var(--color-border2); border-radius: var(--r-card); box-shadow: var(--sh-popover);
    animation: motion-fade var(--dur-base) ease-out backwards;
  }
  h2 { margin: 0; font-size: var(--fs-subtitle); font-weight: 600; }
  p { margin: 0; font-size: var(--fs-body-lg); line-height: 1.5; }
  .foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: var(--sp-4); margin-top: var(--sp-2); }
  .foot :global(.btn.tip-off) { margin-right: auto; padding-left: 0; font-weight: 400; color: var(--color-subtext); background: transparent; }
  .foot :global(.btn.tip-off:hover) { color: var(--color-text); }
  .ring { position: absolute; top: 0; right: 0; bottom: 0; z-index: calc(var(--z-quicklook) - 1); pointer-events: none; box-sizing: border-box; border: 2px solid var(--color-accent); border-radius: var(--r-ctl); }
</style>
