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

<div class="flex flex-col gap-2">
  {#if lockedText}
    <Note tone="warn">{lockedText}</Note>
  {/if}
  <p class="border-t border-border pt-2 text-text text-body">
    {filesCount} fichier{filesCount > 1 ? "s" : ""} sélectionné{filesCount > 1 ? "s" : ""}
  </p>
</div>
