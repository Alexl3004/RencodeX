<!--
  EncodingProgress — bloc « Encodage en cours » de l'inspecteur (direction Studio), fichier unique en cours d'encodage.
  Posé HORS de l'accordéon des sections (InspectorPanel), sous l'aperçu : visible quelle que soit la section ouverte.
  Source unique : `encoder.progress` (la même que la ligne de la file et la barre de rendu), via `liveProgress` (pur,
  testé). Lecture seule : Pause / Annuler restent dans la barre de rendu. En pause : titre et barre en couleur d'alerte.
-->
<script lang="ts">
  import Num from "#components/Num.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { formatTime } from "#lib/utils";
  import { liveProgress } from "#lib/inspector/liveModel";
  import type { AppFile } from "#lib/stores/types";

  let { file }: { file: AppFile } = $props();
  const live = $derived(liveProgress(file, encoder.progress));
  const paused = $derived(encoder.paused);
</script>

<section class="live" class:live--paused={paused} aria-label="Progression de l'encodage">
  <div class="live-head">
    <h3 class="live-title">{paused ? "En pause" : "Encodage en cours"}</h3>
    <span class="live-pct">{#if live}<Num value={live.percent} decimals={0} suffix=" %" />{:else}—{/if}</span>
  </div>
  <span
    class="bar"
    role="progressbar"
    aria-label="Avancement du fichier"
    aria-valuemin="0"
    aria-valuemax="100"
    aria-valuenow={live ? Math.round(live.percent) : undefined}
  >
    <span class="fill" style:width="{live?.percent ?? 0}%"></span>
  </span>
  <dl class="kv">
    <dt>Vitesse</dt>
    <dd class:muted={!live?.speedKnown}>{#if live?.speedKnown}<Num value={live.speed} decimals={1} suffix="×" />{:else}—{/if}</dd>
    <dt>Restant</dt>
    <dd class:muted={live?.remainingFile == null}>{live?.remainingFile != null ? formatTime(live.remainingFile) : "—"}</dd>
    {#if live?.position}
      <dt>Lot</dt>
      <dd>{live.position}{#if live.remainingTotal != null} · {formatTime(live.remainingTotal)} restant{/if}</dd>
    {/if}
  </dl>
</section>

<style>
  .live { flex: none; display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .live-head { display: flex; align-items: baseline; justify-content: space-between; gap: var(--sp-4); }
  .live-title { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .live-pct { font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .live--paused .live-title { color: var(--color-warning); }
  .bar { display: block; height: 6px; border-radius: 3px; background: var(--color-border2); overflow: hidden; }
  .fill { display: block; height: 100%; border-radius: 3px; background: var(--color-accent-fill); transition: width calc(0.3s * var(--motion-scale, 1)) ease-out; }
  .live--paused .fill { background: var(--color-warning); }
  .kv { display: grid; grid-template-columns: 5.5rem 1fr; gap: var(--sp-2) var(--sp-4); margin: 0; font-size: var(--fs-xs); }
  .kv dt { color: var(--color-subtext); }
  .kv dd { margin: 0; min-width: 0; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .kv dd.muted { color: var(--color-subtext); }
</style>
