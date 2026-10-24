<!--
  AnalysisState (table) — indique qu'un lot de fichiers est en cours d'analyse.
  Les fichiers n'apparaissent dans le tableau qu'une fois le lot entièrement analysé (cf. files.store) :
  cette zone dit que le travail avance, avec un compteur et une barre de progression.

  « full »   : la liste est vide → remplace l'état vide, centré dans la zone du tableau.
  « banner » : des fichiers sont déjà listés → bandeau fin au-dessus du tableau.
-->
<script lang="ts">
  import { lineSpinner, ring2 } from "ldrs";
  lineSpinner.register();
  ring2.register();

  type Props = {
    variant: "full" | "banner";
    /** Fichiers déjà analysés dans le lot en cours. */
    done: number;
    /** Taille totale du lot en cours. */
    total: number;
    /** Annule l'analyse du lot (aucun fichier n'est ajouté). */
    oncancel?: () => void;
  };
  let { variant, done, total, oncancel }: Props = $props();

  let percent = $derived(total > 0 ? Math.min(100, Math.max(0, (done / total) * 100)) : 0);
  let label = $derived(`${done} / ${total}`);
</script>

{#if variant === "full"}
  <div class="analysis-full">
    <div class="analysis-card" role="status" aria-live="polite">
      <l-ring-2 size="28" stroke="3" speed="1.1" color="var(--color-accent)"></l-ring-2>
      <p class="analysis-title">Analyse des fichiers en cours…</p>
      <p class="analysis-count">{label}</p>
      <div
        class="analysis-bar"
        role="progressbar"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={Math.round(percent)}
      >
        <div class="analysis-bar-fill" style:width="{percent}%"></div>
      </div>
      <p class="analysis-hint">Les fichiers s'afficheront tous ensemble à la fin de l'analyse.</p>
      {#if oncancel}
        <button type="button" class="analysis-cancel" onclick={oncancel}>Annuler</button>
      {/if}
    </div>
  </div>
{:else}
  <div class="analysis-banner" role="status" aria-live="polite">
    <l-line-spinner size="14" stroke="2" speed="1.4" color="var(--color-accent)"></l-line-spinner>
    <span class="analysis-banner-text">Analyse de nouveaux fichiers…</span>
    <span class="analysis-count">{label}</span>
    {#if oncancel}
      <button type="button" class="analysis-cancel" onclick={oncancel}>Annuler</button>
    {/if}
    <div class="analysis-banner-bar" aria-hidden="true">
      <div class="analysis-bar-fill" style:width="{percent}%"></div>
    </div>
  </div>
{/if}

<style>
  .analysis-full {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 100%;
    width: 100%;
  }
  .analysis-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    width: min(320px, 80%);
    padding: 20px 16px;
    text-align: center;
  }
  .analysis-title {
    margin: 6px 0 0;
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--color-text);
  }
  .analysis-count {
    margin: 0;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-variant-numeric: tabular-nums;
    color: var(--color-subtext);
  }
  .analysis-hint {
    margin: 4px 0 0;
    font-size: var(--fs-xs);
    color: var(--color-subtext2);
  }

  .analysis-cancel {
    flex-shrink: 0;
    margin-top: 6px;
    padding: 2px 10px;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    background: transparent;
    border: 1px solid var(--color-border);
    border-radius: var(--r-ctl);
    transition: background calc(0.1s * var(--motion-scale, 1)), color calc(0.1s * var(--motion-scale, 1)), border-color calc(0.1s * var(--motion-scale, 1));
  }
  .analysis-banner .analysis-cancel { margin-top: 0; }
  .analysis-cancel:hover { background: color-mix(in srgb, var(--color-danger) 12%, var(--color-panel)); border-color: var(--color-danger); color: var(--color-danger); }

  /* Barre de progression (déterminée : done / total). */
  .analysis-bar {
    width: 100%;
    height: 4px;
    margin-top: 6px;
    overflow: hidden;
    border-radius: 999px;
    background: var(--color-panel2);
  }
  .analysis-bar-fill {
    height: 100%;
    border-radius: inherit;
    background: var(--color-accent);
    transition: width calc(0.2s * var(--motion-scale, 1)) ease-out;
  }

  /* Bandeau au-dessus du tableau (des fichiers sont déjà listés). */
  .analysis-banner {
    position: relative;
    display: flex;
    align-items: center;
    flex-shrink: 0;
    gap: 8px;
    padding: 6px 12px;
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-surface));
    border-bottom: 1px solid var(--color-border);
    font-size: var(--fs-xs);
    color: var(--color-text);
  }
  .analysis-banner-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .analysis-banner-bar {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background: transparent;
  }
</style>
