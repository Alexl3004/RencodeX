<!-- Loader.svelte — indicateur d'activité unique de l'app (paquet npm `ldrs`, fonctionne hors ligne).
     Remplace les spinners CSS maison et les icônes Lucide qui tournent : même rendu partout.
     `color` hérite du texte par défaut (currentColor). -->
<script lang="ts">
  import { ring2 } from "ldrs";
  ring2.register();

  let {
    size = 12,
    stroke = 1.5,
    speed = 0.8,
    color = "currentColor",
  }: { size?: number; stroke?: number; speed?: number; color?: string } = $props();
</script>

<l-ring-2 {size} {stroke} {speed} {color} aria-hidden="true"></l-ring-2>
