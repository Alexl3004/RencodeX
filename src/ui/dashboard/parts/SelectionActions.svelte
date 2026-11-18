<!--
  SelectionActions.svelte — droite de l'en-tête d'un bloc d'historique. Sans sélection : la précision habituelle (`sub`).
  Avec des lignes cochées : leur nombre, « Désélectionner » et « Supprimer… » (qui ouvre la confirmation).
  Hauteur fixe (contrôle sm) : l'en-tête ne bouge pas quand la sélection apparaît.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { Trash2 } from "@lucide/svelte";

  let { count, noun, sub, onclear, ondelete }: {
    count: number;
    /** Nom des lignes au pluriel accordable : « session » → « 3 sessions sélectionnées ». */
    noun: "session" | "fichier";
    sub?: string;
    onclear: () => void;
    ondelete: () => void;
  } = $props();

  const label = $derived(
    noun === "session"
      ? `${count} session${count > 1 ? "s" : ""} sélectionnée${count > 1 ? "s" : ""}`
      : `${count} fichier${count > 1 ? "s" : ""} sélectionné${count > 1 ? "s" : ""}`,
  );
</script>

<div class="sa" role="group" aria-label="Sélection">
  {#if count > 0}
    <span class="sa-n" aria-live="polite">{label}</span>
    <Button variant="ghost" size="sm" onclick={onclear}>Désélectionner</Button>
    <Button variant="ghost" size="sm" class="sa-del" onclick={ondelete}><Trash2 class="ico-sm" aria-hidden="true" /> Supprimer…</Button>
  {:else if sub}
    <span class="sa-sub">{sub}</span>
  {/if}
</div>

<style>
  .sa { display: flex; align-items: center; justify-content: flex-end; gap: var(--sp-2); min-height: var(--ctl-h-sm); min-width: 0; }
  .sa-n { margin-right: var(--sp-2); font-size: var(--fs-xs); color: var(--color-text); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .sa-sub { font-size: var(--fs-2xs); color: var(--color-subtext2); white-space: nowrap; }
  .sa :global(.sa-del) { gap: var(--sp-2); color: var(--color-danger); }
</style>
