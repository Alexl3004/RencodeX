<!--
  EncodingProgress — bloc « Progression » en tête de l'onglet Infos pour un fichier en cours d'encodage (mono).
  Même place et même gabarit que ResultReport (qui le remplace à la fin). Source unique : `encoder.progress`
  (la même que la ligne du tableau et la barre de progression), via `liveProgress` (pur, testé).
  Lecture seule : aucune action. Tout est en texte, sans animation propre (le roulement des chiffres suit `Num`).
-->
<script lang="ts">
  import Num from "$components/Num.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { formatTime } from "$lib/utils";
  import { liveProgress } from "$lib/inspector/liveModel";
  import type { AppFile } from "$lib/stores/types";

  let { file }: { file: AppFile } = $props();
  const live = $derived(liveProgress(file, encoder.progress));
</script>

<section class="live" aria-label="Progression de l'encodage">
  <h3 class="m-0 px-5 pt-3 pb-2 text-body font-semibold text-text">Progression</h3>

  <div class="lrow">
    <span class="llabel">Avancement</span>
    <span class="flex min-w-0 flex-1 items-center gap-3">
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
      <span class="shrink-0 text-body tabular-nums" class:text-text={!!live} class:text-subtext2={!live}>
        {#if live}<Num value={live.percent} decimals={0} suffix="%" />{:else}—{/if}
      </span>
    </span>
  </div>

  <div class="lrow">
    <span class="llabel">Vitesse</span>
    <span class="text-body" class:text-text={!!live?.speedKnown} class:text-subtext2={!live?.speedKnown}>
      {#if live?.speedKnown}<Num value={live.speed} decimals={1} suffix="x" />{:else}—{/if}
    </span>
  </div>

  <div class="lrow">
    <span class="llabel">Temps restant</span>
    <span class="text-body" class:text-text={live?.remainingFile != null} class:text-subtext2={live?.remainingFile == null}>
      {live?.remainingFile != null ? formatTime(live.remainingFile) : "—"}
    </span>
  </div>

  {#if live?.position}
    <div class="lrow">
      <span class="llabel">Lot</span>
      <span class="text-body text-text">
        {live.position}{#if live.remainingTotal != null} · {formatTime(live.remainingTotal)} restant{/if}
      </span>
    </div>
  {/if}
</section>

<style>
  .live { border-bottom: 1px solid var(--color-border); }
  .lrow {
    display: flex; align-items: center; gap: var(--sp-5); min-width: 0;
    padding: var(--sp-3) var(--sp-5);
    border-bottom: 1px solid color-mix(in srgb, var(--color-border) 55%, transparent);
  }
  .llabel { flex: 0 0 6rem; font-size: var(--fs-xs); color: var(--color-subtext); }
  .bar { flex: 1; height: 4px; min-width: 0; border-radius: 2px; background: var(--color-border); overflow: hidden; }
  .fill { display: block; height: 100%; background: var(--color-accent); }
</style>
