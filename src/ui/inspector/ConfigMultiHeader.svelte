<!--
  ConfigMultiHeader — en-tête de l'onglet Configuration en multi-sélection (lot C4a).
  · Bandeau d'avertissement si des cibles ne sont plus modifiables (en cours / en file / terminées).
  · Compte de fichiers.
  C4c-1 : bandeau « application à venir » retiré (le bouton Appliquer est en bas de l'onglet).
-->
<script lang="ts">
  import { Note } from "#components/base";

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
  <div class="hbox">
    <strong>{filesCount} fichier{filesCount > 1 ? "s" : ""} · réglages communs</strong>
    <span>Une valeur différente s'affiche « Valeurs mixtes ».</span>
  </div>
</div>

<style>
  /* Encart d'explication (maquette L2-17) : un cran de couche, titre 12/600 et rappel discret. */
  .hdr { display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-2) var(--sp-6) 0; }
  .hbox { display: flex; flex-direction: column; gap: var(--sp-1); padding: var(--sp-4) var(--sp-5); border-radius: var(--r-ctl); background: var(--inspector-raise); }
  .hbox strong { font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .hbox span { font-size: var(--fs-2xs); color: var(--color-subtext); }
</style>
