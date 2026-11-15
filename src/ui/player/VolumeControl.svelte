<!--
  VolumeControl — bouton volume des lecteurs (calages, lecteur de l'inspecteur) : clic = couper / rétablir ; au survol
  ou au focus clavier, un curseur VERTICAL s'ouvre au-dessus du bouton (glisser, ↑ ↓, molette). La molette marche
  aussi sur le bouton. Niveau commun à tous les lecteurs et mémorisé (`playerVolume`).
-->
<script lang="ts">
  import { Volume, Volume1, Volume2, VolumeX } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { playerVolume, VOLUME_STEP } from "#lib/stores/app/playerVolume.svelte";

  let { overlay = false, compact = false }: {
    /** Posé sur une image (mini lecteur) : le curseur s'ouvre sur le même voile que les commandes. */
    overlay?: boolean;
    /** Lecteur d'aperçu (petit) : curseur plus court et panneau plus serré. */
    compact?: boolean;
  } = $props();

  const level = $derived(playerVolume.effective);
  const pct = $derived(Math.round(level * 100));

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    playerVolume.step(e.deltaY < 0 ? VOLUME_STEP : -VOLUME_STEP);
  }
</script>

<div class="vol" class:vol--overlay={overlay} class:vol--compact={compact} onwheel={onWheel}>
  <Button
    size="sm"
    variant="ghost"
    class="vol-btn"
    aria-label={playerVolume.muted ? "Réactiver le son" : "Couper le son"}
    aria-pressed={playerVolume.muted}
    title="{playerVolume.muted ? 'Son coupé' : `Volume ${pct} %`} (M)"
    onclick={() => playerVolume.toggleMute()}
  >
    {#if level === 0}<VolumeX class="ico" aria-hidden="true" />{:else if level < 0.34}<Volume class="ico" aria-hidden="true" />{:else if level < 0.67}<Volume1 class="ico" aria-hidden="true" />{:else}<Volume2 class="ico" aria-hidden="true" />{/if}
  </Button>
  <div class="vol-pop" data-surface="popover">
    <span class="vol-slot">
    <input
      class="vol-range"
      style:--pct="{pct}%"
      type="range"
      min="0"
      max="1"
      step="0.01"
      value={level}
      oninput={(e) => playerVolume.set(Number((e.currentTarget as HTMLInputElement).value))}
      aria-label="Volume"
      aria-valuetext="{pct} %"
    />
    </span>
    <span class="vol-pct">{pct}</span>
  </div>
</div>

<style>
  .vol { position: relative; display: inline-flex; }
  /* Panneau au-dessus du bouton : ouvert au survol du bloc ou au focus d'un de ses éléments (clavier). Le pont
     invisible (padding bas) évite qu'il se ferme quand la souris passe du bouton au curseur. */
  .vol-pop {
    position: absolute; left: 50%; bottom: 100%; z-index: 20; transform: translateX(-50%);
    display: none; flex-direction: column; align-items: center; gap: var(--sp-2);
    padding: var(--sp-3) var(--sp-2) var(--sp-3); margin-bottom: var(--sp-1);
    border: 1px solid var(--color-border2); border-radius: var(--r-ctl);
    background: var(--color-layer-3); box-shadow: var(--sh-popover);
  }
  .vol-pop::after { content: ""; position: absolute; left: 0; right: 0; top: 100%; height: var(--sp-2); }
  .vol:hover .vol-pop, .vol:focus-within .vol-pop { display: flex; }
  .vol--overlay .vol-pop { background: var(--player-pop); border-color: transparent; box-shadow: none; }

  /* Curseur : même dessin que la barre de lecture (trait fin, poignée au survol / focus / glissement). C'est un curseur
     horizontal tourné de 90° dans un emplacement vertical (--vol-len) : le dessin du curseur vertical natif ne se
     personnalise pas. Couleurs : sur l'image, clair « sur l'image » ; ailleurs (panneau en couche 3), accent de surface
     sur piste en voile (--color-track = couche 3, invisible ici). */
  .vol { --vol-len: 96px; --vol-fill: var(--color-accent-fill); --vol-track: var(--pressed-veil); }
  .vol--overlay { --vol-fill: var(--player-fg); --vol-track: var(--player-track); }
  .vol--compact { --vol-len: 64px; }
  .vol--compact .vol-pop { gap: var(--sp-1); padding: var(--sp-2) var(--sp-1); }

  .vol-slot { position: relative; display: block; width: 14px; height: var(--vol-len); }
  .vol-range {
    --h: 3px;
    position: absolute; left: 50%; top: 50%;
    width: var(--vol-len); height: 14px; margin: 0;
    transform: translate(-50%, -50%) rotate(-90deg);
    appearance: none; -webkit-appearance: none; background: transparent;
  }
  .vol-range:focus-visible { box-shadow: none; }
  .vol-range::-webkit-slider-runnable-track {
    height: var(--h); border-radius: var(--radius-full);
    background: linear-gradient(to right, var(--vol-fill) var(--pct, 0%), var(--vol-track) var(--pct, 0%));
    transition: height calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .vol-range::-webkit-slider-thumb {
    -webkit-appearance: none; appearance: none;
    width: 12px; height: 12px; margin-top: calc((var(--h) - 12px) / 2);
    border: 0; border-radius: 50%; background: var(--vol-fill);
    transform: scale(0);
    transition: transform calc(0.12s * var(--motion-scale, 1)) var(--ease), margin-top calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .vol--compact .vol-range::-webkit-slider-thumb { width: 10px; height: 10px; margin-top: calc((var(--h) - 10px) / 2); }
  .vol-range:hover, .vol-range:active, .vol-range:focus-visible { --h: 5px; }
  .vol-range:hover::-webkit-slider-thumb, .vol-range:active::-webkit-slider-thumb, .vol-range:focus-visible::-webkit-slider-thumb { transform: scale(1); }
  .vol-range:focus-visible::-webkit-slider-thumb { outline: 2px solid var(--color-accent); outline-offset: 2px; }
  @media (forced-colors: active) {
    .vol-range::-webkit-slider-runnable-track { background: CanvasText; }
    .vol-range::-webkit-slider-thumb { transform: scale(1); background: Highlight; }
  }
  .vol-pct { font-family: var(--font-mono); font-size: var(--fs-2xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .vol--overlay .vol-pct { color: var(--color-text); }
</style>
