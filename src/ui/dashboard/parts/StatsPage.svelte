<!--
  StatsPage.svelte — mise en page commune des fenêtres Extraction, Historique des encodages et Historique par fichier,
  dans la direction de Statistiques › Encodage : pas de cartes, des bandeaux et des blocs posés sur la page, séparés par
  des filets de 1 px. La page prend toute la hauteur de la fenêtre : les bandeaux gardent leur hauteur, les rangées
  `spg-grow` se partagent le reste, et les tableaux défilent dans leur bloc (en-tête collé).

  Classes offertes aux enfants :
  - `spg-kpis` (+ `--n` = nombre de colonnes) : bandeau des chiffres principaux (KpiCard hero) ;
  - `spg-minor` avec `mi` / `mi-l` / `mi-v` / `mi-v--idle` / `mi-n` / `mi-foot` : ligne compacte des chiffres secondaires ;
  - `spg-row` (+ `--cols`) : rangée de blocs StatPanel ; `spg-grow` : la rangée prend la hauteur restante ;
  - `spg-fill` (enfant `div` en absolu, à mesurer) : zone de graphique qui prend le reste d'un bloc `fill` ;
  - `spg-scroll` : tableau ou liste qui défile dans son bloc ;
  - `spg-bar` (colonne de BarCell), `spg-idle` (ligne sans gain, en retrait), `spg-none` (bloc vide) ;
  - `dt-sel` (colonne des cases à cocher), `dt-picked` (ligne cochée pour suppression).
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  let { label, children }: { label: string; children: Snippet } = $props();
</script>

<section class="spg" aria-label={label}>
  {@render children()}
</section>

<style>
  /* `container-type` : les tableaux s'adaptent à la largeur de la page (requêtes @container). */
  /* Maquettes L5-11 à L5-13 : chiffres et blocs en cartes séparées par un écart de 12 px. */
  .spg {
    flex: 1 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: var(--sp-5);
    padding: var(--sp-5) var(--sp-7) var(--sp-6); box-sizing: border-box; background: var(--color-layer-0); container-type: inline-size;
  }

  .spg :global(.spg-kpis), .spg :global(.spg-row) { flex: none; gap: var(--sp-5); }
  .spg :global(.spg-kpis) { display: grid; grid-template-columns: repeat(var(--n, 4), minmax(0, 1fr)); }
  .spg :global(.spg-row) { display: grid; min-width: 0; grid-template-columns: var(--cols, minmax(0, 1fr)); }
  /* Rangée qui prend la hauteur restante ; sous son minimum, la page défile (petite fenêtre). */
  .spg :global(.spg-grow) { flex: 1 1 0; min-height: calc(var(--ctl-h-md) * 8); grid-template-rows: minmax(0, 1fr); }

  /* Chiffres secondaires : une ligne compacte sous le bandeau principal. */
  .spg :global(.spg-minor) {
    flex: none; display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--sp-3) var(--sp-7);
    padding: var(--sp-3) var(--sp-5); background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card);
    font-size: var(--fs-xs); font-variant-numeric: tabular-nums;
  }
  .spg :global(.mi) { display: inline-flex; align-items: baseline; gap: var(--sp-3); min-width: 0; white-space: nowrap; }
  .spg :global(.mi-l) { color: var(--color-subtext); }
  .spg :global(.mi-v) { font-weight: 600; color: var(--color-text); overflow: hidden; text-overflow: ellipsis; }
  .spg :global(.mi-v--idle) { font-weight: 400; color: var(--color-subtext2); }
  .spg :global(.mi-n), .spg :global(.mi-foot) { color: var(--color-subtext2); }
  .spg :global(.mi-foot) { margin-left: auto; font-size: var(--fs-2xs); }

  /* Zone qui prend le reste d'un bloc `fill` : sa hauteur vient de la mise en page (enfant en absolu), jamais de son
     contenu — d'où une mesure stable, passée au graphique. */
  .spg :global(.spg-fill) { position: relative; flex: 1 1 0; min-height: calc(var(--ctl-h-md) * 4); }
  .spg :global(.spg-fill > div) { position: absolute; inset: 0; }
  .spg :global(.spg-scroll) { flex: 1 1 0; min-height: 0; max-height: none; overflow: auto; }

  .spg :global(.spg-bar) { width: 30%; min-width: calc(var(--ctl-h-md) * 4); }
  .spg :global(.spg-idle td) { color: var(--color-subtext2); }
  /* Colonne des cases à cocher (suppression dans l'historique) : étroite, case centrée ; ligne cochée teintée comme
     une sélection de la file. */
  .spg :global(.dt .dt-sel) { width: 1%; padding-right: 0; }
  .spg :global(.dt tr.dt-picked td) { background: var(--row-selected); }
  .spg :global(.spg-none) { margin: 0; padding: var(--sp-4) 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>
