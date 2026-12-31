<!--
  ConfigApplyBar — barre collée au bas de « Langues et encodage » (plusieurs fichiers) : présente seulement quand des changements attendent,
  ou juste après leur application pour pouvoir l'annuler. Aucune logique : tout vient de configApply.ts via ConfigurationTab.
-->
<script lang="ts">
  import { Button } from "#components/base";

  interface Props {
    canApply: boolean;
    /** Pourquoi l'application est impossible (infobulle). */
    reason?: string;
    /** « 2 fichiers seront ignorés ». */
    warning?: string;
    loading?: boolean;
    files: number;
    onApply: () => void;
    /** Présent seulement juste après une application annulable. */
    onUndo?: (() => void) | null;
    onDiscard: () => void;
  }

  let { canApply, reason, warning, loading = false, files, onApply, onUndo = null, onDiscard }: Props = $props();
</script>

<div class="abar" role="status">
  {#if onUndo}
    <span>Langues mises à jour</span>
    <Button size="md" variant="ghost" onclick={onUndo} title="Défaire la dernière application">Annuler</Button>
  {:else}
    <span>{warning ?? "Changements à appliquer"}</span>
    <Button size="md" variant="ghost" disabled={loading} onclick={onDiscard}>Annuler</Button>
    <Button size="md" variant="primary" disabled={!canApply || loading} title={canApply ? undefined : reason} aria-busy={loading} onclick={onApply}>
      {loading ? "Application…" : `Appliquer aux ${files} fichiers`}
    </Button>
  {/if}
</div>

<style>
  .abar {
    position: sticky; bottom: 0; z-index: 1; display: flex; align-items: center; gap: var(--sp-4);
    padding: var(--sp-4) var(--sp-6); border-top: 1px solid var(--color-border); background: var(--inspector-bg);
  }
  .abar span { flex: 1 1 0; min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
