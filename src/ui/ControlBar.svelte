<script lang="ts">
  import { withShortcut } from "$lib/stores/shortcuts.store.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import {
    X,
    Play,
    Pause,
    PlayCircle,
    FileDown,
    Loader2,
    SkipForward,
  } from "@lucide/svelte";
  import ProgressStrip from "./ProgressStrip.svelte";
  import { computeExtractPercent, computeTotalPercent } from "$lib/stores/progressView";
  import { ring2, dotPulse } from "ldrs";
  ring2.register();
  dotPulse.register();

  let readyCount = $derived(
    encoder.files.filter((f) => f.status === "ready").length,
  );

  let encodeTargetCount = $derived(
    encoder.encodeSelectionMode && encoder.selectedForEncoding.size > 0
      ? encoder.selectedForEncoding.size
      : readyCount,
  );

  let canEncode = $derived(!encoder.encoding && encodeTargetCount > 0);

  let encodeLabel = $derived(`Encoder (${encodeTargetCount})`);

  let extractTargetCount = $derived(
    encoder.extractSelectionMode && encoder.selectedForExtraction.size > 0
      ? encoder.selectedForExtraction.size
      : encoder.files.filter(
          (f) => f.status === "ready" && f.sub_langs.length > 0,
        ).length,
  );

  let extractLabel = $derived(`Extraire (${extractTargetCount})`);

  let showExtract = $derived(
    encoder.showExtractButton &&
      !encoder.encoding &&
      encoder.files.some((f) => f.status === "ready" && f.sub_langs.length > 0),
  );

  // Fine ligne de progression globale sur le bord haut de la barre.
  let topline = $derived.by(() => {
    if (encoder.encoding && encoder.progress) return computeTotalPercent(encoder.progress);
    if (encoder.extractingSubs && encoder.subExtractProgress)
      return computeExtractPercent(encoder.subExtractProgress);
    return null;
  });

  let canExtract = $derived(
    !encoder.extractingSubs &&
      encoder.selSubs.size > 0 &&
      !(
        encoder.extractSelectionMode && encoder.selectedForExtraction.size === 0
      ),
  );
</script>

<div class="control-bar">
  {#if topline !== null}
    <div class="topline" class:topline--paused={encoder.paused} aria-hidden="true">
      <div class="topline-fill" style="width: {topline}%"></div>
    </div>
  {/if}

  <!-- Encode -->
  <div class="btn-group">
    {#if encoder.encoding}
      <!-- Indicateur d'état -->
      <button class="cb-btn cb-btn--primary cb-btn--active" disabled>
        {#if encoder.paused}
          <Pause class="cb-icon" />
          <span>En pause…</span>
        {:else}
          <l-ring-2 size="16" stroke="2" color="var(--color-accent)" speed="0.8"
          ></l-ring-2>
          <span>Encodage…</span>
        {/if}
      </button>
      <!-- Pause / Reprendre -->
      <button
        onclick={() =>
          encoder.paused ? encoder.resumeEncoding() : encoder.pauseEncoding()}
        class="cb-btn cb-btn--ghost"
        title={withShortcut(encoder.paused ? "Reprendre l'encodage" : "Mettre en pause", "pause-resume")}
      >
        {#if encoder.paused}
          <PlayCircle class="cb-icon" />
          <span>Reprendre</span>
        {:else}
          <Pause class="cb-icon" />
          <span>Pause</span>
        {/if}
      </button>
      <!-- ⏭ Skip — nouveau bouton -->
       {#if encoder.progress && encoder.progress.file_total > 1}
      <button
        onclick={() => encoder.skipEncoding()}
        class="cb-btn cb-btn--ghost"
        title="Ignorer ce fichier et passer au suivant"
        disabled={encoder.paused}
      >
        <SkipForward class="cb-icon" />
        <span>Suivant</span>
      </button>
      {/if}
    {:else}
      <button
        onclick={() => encoder.startEncoding()}
        disabled={!canEncode}
        class="cb-btn cb-btn--primary"
        title={canEncode ? withShortcut(encodeLabel, "start-encoding") : "Aucun fichier prêt"}
      >
        <Play class="cb-icon" fill="currentColor" stroke="none" />
        <span>{encodeLabel}</span>
      </button>
    {/if}
  </div>

  <!-- Extract -->
  {#if showExtract}
    <div class="bar-sep" aria-hidden="true"></div>

    <div class="btn-group">
      {#if encoder.extractingSubs}
        <button class="cb-btn cb-btn--ghost cb-btn--active" disabled>
          <l-ring-2 size="16" stroke="2" color="var(--color-accent)" speed="0.8"
          ></l-ring-2>
          <span>Extraction…</span>
        </button>
      {:else}
        <button
          onclick={() => encoder.startSubtitleExtraction()}
          disabled={!canExtract}
          class="cb-btn cb-btn--ghost"
          title={extractLabel}
        >
          <FileDown class="cb-icon" />
          <span>{extractLabel}</span>
        </button>
      {/if}
    </div>
  {/if}

  <!-- Progression / résumé (remplace l'ancien ProgressPanel) -->
  <ProgressStrip />

  <!-- Annuler collé à droite -->
  {#if encoder.encoding || encoder.extractingSubs}
    <div class="cancel-slot">
      <button
        onclick={() =>
          encoder.encoding
            ? encoder.cancelEncoding()
            : encoder.cancelSubtitleExtraction()}
        class="cb-btn cb-btn--danger"
        title="Annuler"
      >
        <X class="cb-icon" />
        <span>Annuler</span>
      </button>
    </div>
  {/if}
</div>

<style>
  .control-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    box-sizing: border-box;
    height: 70px;            /* hauteur fixe : indépendante du contenu */
    flex-shrink: 0;
    padding: 0 12px;
    border-top: 1px solid var(--color-border);
    background: var(--color-panel);
    flex-wrap: nowrap;       /* jamais de retour à la ligne */
    position: relative;
  }

  /* ── Ligne fine de progression globale ──────── */
  .topline {
    position: absolute;
    top: -1px;
    left: 0;
    right: 0;
    height: 3px;
    background: transparent;
    pointer-events: none;
  }
  .topline-fill {
    height: 100%;
    background: var(--color-accent);
    transition: width 0.3s ease;
  }
  .topline--paused .topline-fill { background: var(--color-warning); }
  @media (prefers-reduced-motion: reduce) {
    .topline-fill { transition: none; }
  }

  .btn-group {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;          /* les boutons gardent toujours leur taille */
  }

  .cancel-slot {
    margin-left: auto;
    flex-shrink: 0;
  }

  /* ── Base button ────────────────────────────── */
  .cb-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 14px;
    border-radius: var(--radius-sm);
    border: 1px solid transparent;
    font-family: var(--font-mono), monospace;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.02em;
    cursor: pointer;
    white-space: nowrap;
    transition:
      background 0.12s,
      border-color 0.12s,
      color 0.12s,
      opacity 0.12s;
    flex-shrink: 0;
  }

  .cb-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  /* ── Primary (encode) ───────────────────────── */
  .cb-btn--primary {
    background: var(--color-accent);
    border-color: var(--color-accent);
    color: var(--color-on-accent);
  }

  .cb-btn--primary:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-accent) 85%, #000);
    border-color: color-mix(in srgb, var(--color-accent) 85%, #000);
  }

  .cb-btn--primary.cb-btn--active {
    background: color-mix(in srgb, var(--color-accent) 20%, var(--color-panel));
    border-color: color-mix(
      in srgb,
      var(--color-accent) 40%,
      var(--color-border)
    );
    color: var(--color-accent);
  }

  /* ── Ghost (extract) ────────────────────────── */
  .cb-btn--ghost {
    background: transparent;
    border-color: var(--color-border);
    color: var(--color-subtext);
  }

  .cb-btn--ghost:hover:not(:disabled) {
    background: var(--color-panel2, var(--color-surface));
    border-color: var(--color-subtext);
    color: var(--color-text);
  }

  .cb-btn--ghost.cb-btn--active {
    background: transparent;
    border-color: var(--color-border);
    color: var(--color-subtext);
  }

  /* ── Danger (cancel) ────────────────────────── */
  .cb-btn--danger {
    background: transparent;
    border-color: color-mix(
      in srgb,
      var(--color-danger) 40%,
      var(--color-border)
    );
    color: var(--color-danger);
  }

  .cb-btn--danger:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-danger) 10%, var(--color-panel));
    border-color: var(--color-danger);
  }

  /* ── Separator ──────────────────────────────── */
  .bar-sep {
    width: 1px;
    height: 20px;
    background: var(--color-border);
    flex-shrink: 0;
    margin: 0 2px;
  }
</style>