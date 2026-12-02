<!--
  BatchSegments — barre segmentée du lot (barre de rendu). Un segment par fichier, coloré par état
  (voir #lib/stores/encoding/batchSegments) ; au-delà de ~160 fichiers, un segment par état, de largeur proportionnelle.
  Purement visuel : la valeur accessible (role="progressbar") est l'avancement du lot calculé par ProgressStrip.
  `percent` sans fichiers (extraction de sous-titres) : barre continue.
  `runPercent` : avancement du fichier EN COURS ; son segment se remplit progressivement au lieu d'être plein dès le début.
-->
<script lang="ts">
  import type { AppFile } from "#lib/stores/types";
  import { batchSegments, segmentsSummary } from "#lib/stores/encoding/batchSegments";

  let {
    files,
    percent = 0,
    paused = false,
    continuous = false,
    label = "Progression du lot",
    runPercent = null,
  }: {
    files: readonly Pick<AppFile, "status">[];
    percent?: number;
    paused?: boolean;
    /** Barre continue (avancement seul) au lieu des segments par fichier. */
    continuous?: boolean;
    label?: string;
    /** Avancement (0–100) du fichier en cours : remplit son segment ; `null` = segment plein. */
    runPercent?: number | null;
  } = $props();

  let segs = $derived(continuous ? [] : batchSegments(files));
  let summary = $derived(continuous ? "" : segmentsSummary(files));
</script>

<div
  class="segbar"
  class:segbar--paused={paused}
  role="progressbar"
  aria-label={label}
  aria-valuemin="0"
  aria-valuemax="100"
  aria-valuenow={Math.round(percent)}
  aria-valuetext={summary ? `${Math.round(percent)} % — ${summary}` : undefined}
  title={summary || undefined}
>
  {#if continuous}
    <span class="seg seg--track"><span class="fill progress-fill" style:transform="scaleX({percent / 100})"></span></span>
  {:else}
    {#each segs as s, i (i)}
      {#if s.kind === "run" && runPercent !== null}
        <span class="seg seg--track" style:flex-grow={s.weight}><span class="fill progress-fill" style:transform="scaleX({Math.max(0, Math.min(100, runPercent)) / 100})"></span></span>
      {:else}
        <span class="seg seg--{s.kind}" style:flex-grow={s.weight}></span>
      {/if}
    {/each}
  {/if}
</div>

<style>
  .segbar {
    display: flex;
    gap: 2px;
    height: 6px;
    width: 100%;
    min-width: 0;
    border-radius: var(--radius-full);  /* bouts arrondis comme les autres barres ; segments droits entre eux */
    overflow: hidden;
  }
  .seg {
    flex: 1 1 0;
    min-width: 1px;
    border-radius: 1px;
    background: var(--color-track);
    transition: background-color calc(0.2s * var(--motion-scale, 1)) ease;
  }
  .seg--done { background: var(--color-success); }
  .seg--run { background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge); }
  .seg--error { background: var(--color-danger); }
  .seg--stopped { background: var(--color-warning); }
  .segbar--paused .seg--run { background: var(--color-warning); }

  .seg--track { position: relative; overflow: hidden; }
  /* Pleine largeur : c'est le scaleX de .progress-fill (app.css) qui réduit. */
  .fill {
    position: absolute;
    inset: 0;
    background: var(--color-accent-fill);
  }
  .segbar--paused .fill { background: var(--color-warning); }
</style>
