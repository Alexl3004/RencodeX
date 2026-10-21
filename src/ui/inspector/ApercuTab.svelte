<!--
  ApercuTab — onglet « Aperçu » de l'inspecteur (v1 : placeholder enrichissable).
  ThumbnailModal n'est pas portée : elle embarque sa propre boucle de génération de vignettes
  (generate_thumbnail), un comparateur avant/après et ~300 lignes de CSS ad hoc. À reprendre en
  composant `ApercuMono` dans un lot ultérieur ; la modale reste en place (menu contextuel).
-->
<script lang="ts">
  import { Image } from "@lucide/svelte";
  import { inspector } from "$lib/stores/app/inspector.store.svelte";
</script>

<div class="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
  <Image class="w-6 h-6 text-subtext2 opacity-30" />
  {#if inspector.targets.length > 1}
    <p class="text-subtext text-meta">Aperçu multi-fichiers à définir</p>
  {:else}
    <p class="text-subtext text-meta">Aperçu à enrichir (Lot ultérieur)</p>
  {/if}
</div>
