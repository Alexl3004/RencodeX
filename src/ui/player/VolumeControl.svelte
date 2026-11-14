<!--
  VolumeControl — bouton volume des lecteurs (calages, lecteur de l'inspecteur) : clic = couper / rétablir ; au survol
  ou au focus clavier, un curseur VERTICAL s'ouvre au-dessus du bouton (glisser, ↑ ↓, molette). La molette marche
  aussi sur le bouton. Niveau commun à tous les lecteurs et mémorisé (`playerVolume`).
-->
<script lang="ts">
  import { Volume, Volume1, Volume2, VolumeX } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { playerVolume, VOLUME_STEP } from "#lib/stores/app/playerVolume.svelte";

  let { overlay = false }: {
    /** Posé sur une image (mini lecteur) : le curseur s'ouvre sur le même voile que les commandes. */
    overlay?: boolean;
  } = $props();

  const level = $derived(playerVolume.effective);
  const pct = $derived(Math.round(level * 100));

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    playerVolume.step(e.deltaY < 0 ? VOLUME_STEP : -VOLUME_STEP);
  }
</script>

<div class="vol" class:vol--overlay={overlay} onwheel={onWheel}>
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
    <input
      class="vol-range"
      type="range"
      min="0"
      max="1"
      step="0.01"
      value={level}
      oninput={(e) => playerVolume.set(Number((e.currentTarget as HTMLInputElement).value))}
      aria-label="Volume"
      aria-valuetext="{pct} %"
    />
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

  .vol-range {
    writing-mode: vertical-lr; direction: rtl;
    width: 16px; height: 96px; margin: 0; accent-color: var(--color-accent);
  }
  .vol-pct { font-family: var(--font-mono); font-size: var(--fs-2xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .vol--overlay .vol-pct { color: var(--color-text); }
</style>
