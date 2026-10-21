<!--
  ConfigMultiHeader — en-tête de l'onglet Configuration en multi-sélection (lot C4a).
  · Bandeau discret (Note du DS, non fermable) : l'application groupée arrive avec le bouton Appliquer (C4c).
  · Bandeau d'avertissement si des cibles ne sont plus modifiables (en cours / en file / terminées).
  · Compte de fichiers.
  Réutilisable tel quel par C4b (Langues) et C4c (Appliquer) : seule la phrase du bandeau changera.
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
  <Note>
    Les modifications de Type et Préréglage seront applicables à la sélection quand le bouton Appliquer sera
    disponible (Lot C4c).
  </Note>
  {#if lockedText}
    <Note tone="warn">{lockedText}</Note>
  {/if}
  <p class="border-t border-border pt-2 text-text text-body">
    {filesCount} fichier{filesCount > 1 ? "s" : ""} sélectionné{filesCount > 1 ? "s" : ""}
  </p>
</div>
