<!--
  ConfigApplyBar — barre d'action de l'onglet Configuration en multi-sélection (lot C4c-1).
  · Bouton « Appliquer à la sélection » (primary), seul point d'écriture ; désactivé avec infobulle (`reason`)
    si brouillon vide / cibles en cours d'encodage / cibles terminées.
  · `loading` : libellé « Application… », bouton désactivé.
  · `undo` : après une application, bouton « Annuler » (une seule entrée d'historique pour tout le lot).
  Aucune logique métier : tout vient de configApply.ts via ConfigurationTab.
-->
<script lang="ts">
  import { Button } from "$components/base";

  interface Props {
    canApply: boolean;
    reason?: string;
    loading?: boolean;
    onApply: () => void;
    /** Présent seulement juste après une application annulable. */
    onUndo?: (() => void) | null;
  }

  let { canApply, reason = "", loading = false, onApply, onUndo = null }: Props = $props();
</script>

<div class="flex items-center justify-end gap-2 border-t border-border pt-3">
  {#if onUndo}
    <Button size="sm" variant="ghost" onclick={onUndo}>Annuler</Button>
  {/if}
  <Button
    variant="primary"
    disabled={!canApply || loading}
    title={!canApply && reason ? reason : undefined}
    aria-busy={loading}
    onclick={onApply}
  >
    {loading ? "Application…" : "Appliquer à la sélection"}
  </Button>
</div>
