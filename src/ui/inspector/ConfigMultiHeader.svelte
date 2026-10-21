<!--
  ConfigMultiHeader — en-tête de l'onglet Configuration en multi-sélection (lot C4a).
  · Bandeau d'avertissement si des cibles ne sont plus modifiables (en cours / en file / terminées).
  · Compte de fichiers.
  C4c-1 : bandeau « application à venir » retiré (le bouton Appliquer est en bas de l'onglet).
-->
<script lang="ts">
  import { Note } from "$components/base";

  interface Props {
    /** Nombre de fichiers ciblés. */
    filesCount: number;
    /** Texte d'avertissement déjà formulé (`lockedText`), vide = pas de bandeau. */
    lockedText?: string;
  }

  let { filesCount, lockedText = "" }: Props = $props();
</script>

<div class="hdr">
  {#if lockedText}
    <Note tone="warn">{lockedText}</Note>
  {/if}
  <p class="m-0 text-text text-body">
    {filesCount} fichier{filesCount > 1 ? "s" : ""} sélectionné{filesCount > 1 ? "s" : ""}
  </p>
</div>

<style>
  /* Même barre que l'en-tête des autres onglets (Infos : `.ibar`). */
  .hdr {
    display: flex; flex-direction: column; gap: var(--sp-3);
    padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--color-border);
  }
</style>
