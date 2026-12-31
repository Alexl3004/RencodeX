<!-- TipCard.svelte — conseil affiché la première fois qu'un écran s'ouvre (règles et textes : `tipsModel.ts`).
     Bandeau au-dessus de la barre du bas, là où se trouvent Lancer, Pause et Annuler. Il a sa place dans la page : il ne
     recouvre aucune ligne et ne bloque aucun clic. Il ne prend pas le focus ; une région `status` toujours présente l'annonce aux lecteurs d'écran.
     Il part avec « Compris », ou au premier clic ailleurs une fois resté le temps d'être lu. Écran quitté avant : il reviendra. -->
<script lang="ts">
  import { untrack } from "svelte";
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { outputFolder } from "#lib/encoding/renderModel";
  import { revealPath } from "#lib/revealPath";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { inspectorPanel } from "#lib/stores/app/inspectorPanel.svelte";
  import { onboarding } from "#lib/stores/app/onboarding.svelte";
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

{#if id === "file"}<div class="ring" style:width="{inspector.width}px" style:bottom="{tips.height}px" aria-hidden="true"></div>{/if}
<div class="tip-region" bind:clientHeight={tips.height} role="status">
  {#if tip}
    <div class="tip" bind:this={cardEl} role="group" aria-label="Conseil">
      <div class="say">
        <h2>{tip.title}</h2>
        <p>{tip.text}</p>
      </div>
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
  .tip-region { flex: none; }
  .tip {
    box-sizing: border-box; padding: var(--sp-5) var(--sp-6);
    display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4) var(--sp-7);
    background: var(--color-layer-2); color: var(--color-text); border-top: 1px solid var(--color-border2);
    animation: motion-fade var(--dur-base) ease-out backwards;
  }
  .say { flex: 1 1 320px; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-1); }
  h2 { margin: 0; font-size: var(--fs-body-lg); font-weight: 600; }
  p { margin: 0; font-size: var(--fs-sm); line-height: 1.5; color: var(--color-subtext); }
  .foot { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-4); }
  .foot :global(.btn.tip-off) { font-weight: 400; color: var(--color-subtext); background: transparent; }
  .foot :global(.btn.tip-off:hover) { color: var(--color-text); }
  .ring { position: absolute; top: 0; right: 0; bottom: 0; z-index: calc(var(--z-quicklook) - 1); pointer-events: none; box-sizing: border-box; border: 2px solid var(--color-accent); border-radius: var(--r-ctl); }
</style>
