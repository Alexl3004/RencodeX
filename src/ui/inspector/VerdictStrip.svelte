<!--
  VerdictStrip — « verdict » d'un onglet de l'inspecteur : 2 à 4 valeurs clés sur une seule ligne (libellé discret au-dessus,
  valeur en gras). Première pièce du gabarit commun : verdict → contenu → états → actions → détails repliés.
  `tone` n'agit que pour une anomalie (warn / danger) ; `muted` pour une valeur absente.
  `columns` (optionnel) : grille à N colonnes égales (ex. 3 × 2 de l'onglet Infos) au lieu de l'auto-ajustement ; sous 480 px
  d'inspecteur (container query « inspector », voir InspectorPanel) : 1 colonne, libellé à gauche et valeur à droite.
-->
<script lang="ts" module>
  export interface VerdictItem {
    label: string;
    value: string;
    title?: string;
    tone?: "default" | "muted" | "warn" | "danger";
  }
</script>

<script lang="ts">
  let { items, columns }: { items: VerdictItem[]; columns?: number } = $props();
</script>

<dl class="vs" class:vs--cols={columns !== undefined} style:--vs-cols={columns}>
  {#each items as it (it.label)}
    <div title={it.title}>
      <dt>{it.label}</dt>
      <dd class={it.tone && it.tone !== "default" ? `vs-${it.tone}` : undefined}>{it.value}</dd>
    </div>
  {/each}
</dl>

<style>
  .vs { display: grid; grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr)); gap: var(--sp-3) var(--sp-5); margin: 0; padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid var(--row-line); }
  .vs > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  dd { margin: 0; font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); overflow-wrap: anywhere; user-select: text; }
  .vs--cols { grid-template-columns: repeat(var(--vs-cols), minmax(0, 1fr)); }
  @container inspector (max-width: 479px) {
    .vs--cols { grid-template-columns: minmax(0, 1fr); gap: var(--sp-2); }
    .vs--cols > div { flex-direction: row; align-items: baseline; justify-content: space-between; gap: var(--sp-5); }
    .vs--cols dd { text-align: right; }
  }
  .vs-muted { color: var(--color-subtext); font-weight: 400; }
  .vs-warn { color: var(--color-warning); }
  .vs-danger { color: var(--color-danger); }
</style>
