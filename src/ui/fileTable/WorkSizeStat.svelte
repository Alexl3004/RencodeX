<!-- WorkSizeStat — taille d'une œuvre dans l'en-tête de son panneau (GroupHeader) : aujourd'hui → après encodage, et une barre (part conservée). Sans estimation : la taille seule. -->
<script lang="ts">
  import { compactSize } from "#lib/fileTable/gridModel";
  import type { WorkSizes } from "#lib/fileTable/queueHead";

  let { sizes }: { sizes: WorkSizes } = $props();
  const kept = $derived(sizes.after !== null && sizes.before > 0 ? Math.min(1, sizes.after / sizes.before) : null);
</script>

<span class="ws" title={sizes.gain ? `${sizes.gain}${sizes.approx ? " estimé" : ""}` : undefined}>
  <span class="ws-v">{compactSize(sizes.before)}{#if sizes.after !== null}<span class="ws-a" aria-hidden="true">&nbsp;→&nbsp;</span><span class="sr-only">{sizes.approx ? " estimés après encodage " : " après encodage "}</span><strong>{sizes.approx ? "≈\u00a0" : ""}{compactSize(sizes.after)}</strong>{/if}</span>
  {#if kept !== null}<span class="ws-bar" aria-hidden="true"><span class="ws-fill" style:transform="scaleX({kept})"></span></span>{/if}
</span>

<style>
  .ws { flex: none; display: flex; flex-direction: column; gap: var(--sp-2); min-width: 132px; text-align: right; }
  .ws-v { font-size: var(--fs-sm); white-space: nowrap; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .ws strong { font-weight: 600; }
  .ws-bar { height: 3px; border-radius: var(--radius-full); overflow: hidden; background: var(--color-track); }
  .ws-fill { display: block; height: 100%; border-radius: inherit; background: var(--color-accent-fill); transform-origin: left; }
</style>
