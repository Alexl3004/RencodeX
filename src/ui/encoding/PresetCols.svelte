<!-- PresetCols — un onglet de la fiche d'un préréglage : deux colonnes titrées de <ServiceRow>, sur toute la hauteur libre. -->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { leftTitle, rightTitle, left, right }: { leftTitle: string; rightTitle: string; left: Snippet; right: Snippet } = $props();
</script>

<div class="pc">
  <section><h3>{leftTitle}</h3>{@render left()}</section>
  <section><h3>{rightTitle}</h3>{@render right()}</section>
</div>

<style>
  .pc { flex: 1 0 auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 var(--sp-7); min-width: 0; }
  section { display: flex; flex-direction: column; min-width: 0; }
  h3 { margin: 0; padding: var(--sp-6) 0 var(--sp-4); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  @container preset-editor (max-width: 720px) { .pc { grid-template-columns: minmax(0, 1fr); } }
</style>
