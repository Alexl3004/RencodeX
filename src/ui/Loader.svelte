<!-- Loader.svelte — indicateur d'activité unique de l'app (CSS pur, aucune dépendance ; classes `.ldr*` dans app.css).
     `ring` (défaut) : anneau qui tourne. `dots` : trois points qui pulsent (attente longue, bot Discord).
     `speed` = durée d'un cycle en secondes. `color` hérite du texte par défaut (currentColor).
     Les spinners ne suivent pas `--motion-scale` : ce sont des indicateurs, pas des effets. -->
<script lang="ts">
  let {
    size = 12,
    stroke = 1.5,
    speed = 0.8,
    color = "currentColor",
    variant = "ring",
  }: { size?: number; stroke?: number; speed?: number; color?: string; variant?: "ring" | "dots" } = $props();
</script>

{#if variant === "dots"}
  <span class="ldr ldr--dots" style="--ldr-s:{size}px;--ldr-d:{speed}s;color:{color}" aria-hidden="true"><i></i><i></i><i></i></span>
{:else}
  <span class="ldr ldr--ring" style="--ldr-s:{size}px;--ldr-w:{stroke}px;--ldr-d:{speed}s;color:{color}" aria-hidden="true"></span>
{/if}
