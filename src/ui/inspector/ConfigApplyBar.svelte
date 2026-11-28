<!--
  ConfigApplyBar — barre d'action de l'onglet Configuration en multi-sélection (lot C4c-1).
  · Bouton « Appliquer à la sélection » (primary), seul point d'écriture ; désactivé avec infobulle (`reason`)
    si brouillon vide / cibles en cours d'encodage / cibles terminées.
  · `loading` : libellé « Application… », bouton désactivé.
  · `undo` : après une application, bouton « Annuler » (une seule entrée d'historique pour tout le lot).
  Aucune logique métier : tout vient de configApply.ts via ConfigurationTab.
-->
<script lang="ts">
  import { Check } from "@lucide/svelte";
  import { Button } from "#components/base";

  interface Props {
    canApply: boolean;
    reason?: string;
    loading?: boolean;
    onApply: () => void;
    /** Présent seulement juste après une application annulable. */
    onUndo?: (() => void) | null;
    /** Nombre de réglages modifiés dans le brouillon (maquette L2-17 : « 1 modification »). */
    changes?: number;
    /** Nombre de fichiers ciblés (« Appliquer aux 3 »). */
    files?: number;
    /** Abandonne le brouillon. */
    onDiscard?: (() => void) | null;
  }

  let { canApply, reason = "", loading = false, onApply, onUndo = null, changes = 0, files = 0, onDiscard = null }: Props = $props();
</script>

<div class="abar">
  <span class="abar-n">{changes === 0 ? "Aucune modification" : `${changes} modification${changes > 1 ? "s" : ""}`}</span>
  {#if onUndo}
    <Button size="md" variant="ghost" onclick={onUndo} title="Défaire la dernière application">Annuler</Button>
  {:else}
    <Button size="md" variant="ghost" disabled={changes === 0 || loading} onclick={() => onDiscard?.()} title="Abandonner les modifications en attente">Annuler</Button>
  {/if}
  <Button
    size="md"
    variant="primary"
    disabled={!canApply || loading}
    title={!canApply && reason ? reason : undefined}
    aria-busy={loading}
    onclick={onApply}
  >
    {#if loading}Application…{:else}<Check class="ico" aria-hidden="true" /> {files > 0 ? `Appliquer aux ${files}` : "Appliquer à la sélection"}{/if}
  </Button>
</div>

<style>
  /* Collée au bas de l'inspecteur (maquette L2-17) ; même fond que le panneau, un filet au-dessus. */
  .abar {
    position: sticky; bottom: 0; z-index: 1; margin-top: auto;
    display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-4);
    padding: var(--sp-5) var(--sp-6); border-top: 1px solid var(--color-border); background: var(--inspector-bg);
  }
  .abar-n { margin-right: auto; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
