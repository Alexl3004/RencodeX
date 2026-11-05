<!--
  ProxyProgress — recouvre le lecteur UNIQUEMENT pendant l'encodage du premier extrait (proxy ffmpeg) : dès qu'il est
  prêt, la lecture démarre et les autres extraits se préparent en arrière-plan (voir le message sous le lecteur).
  `progress` : pourcentage du premier extrait.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import type { ProxyProgressPayload } from "#lib/subtitles/videoStore.svelte";

  let { progress, oncancel }: { progress: ProxyProgressPayload | null; oncancel: () => void } = $props();

  const pct = $derived(Math.round(progress?.percent ?? 0));
  const label = $derived(progress ? `Premier extrait · ${pct} %` : "Préparation…");
</script>

<div class="ovl" role="status" aria-live="polite">
  <p class="txt"><Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} /> Préparation de l'aperçu (format non lisible directement) · la lecture démarre dès le premier extrait</p>
  <progress class="bar" max="100" value={progress ? pct : undefined} aria-label="Progression de la préparation"></progress>
  <p class="sub">{label}</p>
  <Button size="sm" variant="secondary" onclick={oncancel}>Annuler</Button>
</div>

<style>
  .ovl { position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sp-2, 8px); background: var(--color-layer-2); }
  .txt { margin: 0; display: flex; align-items: center; gap: var(--sp-2, 8px); font-size: var(--fs-sm); color: var(--color-text); }
  .sub { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .bar { width: 60%; max-width: 320px; height: 6px; accent-color: var(--color-accent); }
</style>
