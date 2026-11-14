<!--
  StatsFrame.svelte — cadre commun des quatre fenêtres Statistiques (direction Studio) : UNE barre d'outils en haut
  (Période et Codec à gauche ; actions de la section, puis « Réinitialiser… » à droite), l'état « aucune donnée », puis
  la section. Ni barre latérale ni onglets : la section est choisie par la fenêtre (une fenêtre = une section).
  « Réinitialiser… » ouvre un volet de confirmation : rien n'est effacé sans « Réinitialiser » explicite.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { onMount, setContext } from "svelte";
  import { Button, Flyout, Segmented } from "#components/base";
  import { stats } from "#lib/stores/app/stats.svelte";
  import { CODECS, PERIODS, statsEmpty, statsView as v, type StatsSection } from "#lib/stores/app/statsView.svelte";
  import DashEmpty from "./DashEmpty.svelte";
  import { DENSE_KEY, type DenseCtx } from "./denseContext";

  let { section, dense = false, actions, children }: {
    section: StatsSection;
    dense?: boolean;
    /** Actions propres à la section (export…), à droite de la barre d'outils, avant « Réinitialiser… ». */
    actions?: Snippet;
    children: Snippet;
  } = $props();

  // Getter (pas la valeur) : reste fidèle à la prop. Lu par CompressionChart (hauteur du tracé).
  setContext<DenseCtx>(DENSE_KEY, { get dense() { return dense; } });

  let resetOpen = $state(false);

  onMount(() => {
    stats.init();
  });
</script>

<div class="frame" class:frame--dense={dense}>
  <div class="toolbar" role="toolbar" aria-label="Filtres et actions des statistiques">
    <span class="tb-label">Période</span>
    <Segmented label="Période des statistiques" options={PERIODS} value={v.period} onchange={(id) => v.setPeriod(id)} />
    <!-- Le codec ne concerne que l'encodage : sur Extraction, le filtre n'aurait aucun effet, il n'est pas proposé. -->
    {#if section !== "extraction"}
      <span class="tb-label">Codec</span>
      <Segmented label="Codec des statistiques" options={CODECS} value={v.codec} onchange={(id) => v.setCodec(id)} />
    {/if}
    <span class="tb-gap"></span>
    {#if actions}{@render actions()}{/if}
    <Flyout label="Réinitialiser…" variant="ghost" size="sm" placement="bottom-end" width={260} bind:open={resetOpen}>
      {#snippet trigger()}Réinitialiser…{/snippet}
      <p class="reset-text">Effacer toutes les statistiques cumulées ? Cette action est définitive.</p>
      <div class="reset-actions">
        <Button size="sm" variant="secondary" onclick={() => (resetOpen = false)}>Annuler</Button>
        <Button size="sm" variant="danger" onclick={() => { resetOpen = false; stats.reset(); }}>Réinitialiser</Button>
      </div>
    </Flyout>
  </div>

  {#if statsEmpty(section)}
    <DashEmpty
      label="Aucune donnée pour ces filtres"
      sub="Rien n'a été enregistré {v.filterLabel}."
      action={{ label: "Afficher tout l'historique", onClick: () => { v.setPeriod("all"); v.setCodec("all"); } }}
    />
  {:else}
    {@render children()}
  {/if}
</div>

<style>
  .frame {
    height: 100%;
    min-width: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    background: var(--color-layer-0);
  }
  .toolbar {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: var(--sp-4);
    min-height: var(--bar-h);
    padding: 0 var(--sp-6);
    box-sizing: border-box;
    background: var(--bar-bg);
    border-bottom: 1px solid var(--color-border);
  }
  .tb-label { font-size: var(--fs-xs); color: var(--color-subtext); }
  .tb-label + :global(*) { margin-right: var(--sp-4); }
  .tb-gap { flex: 1 1 auto; }
  .reset-text { margin: 0; font-size: var(--fs-xs); line-height: 1.4; color: var(--color-text); }
  .reset-actions { display: flex; justify-content: flex-end; gap: var(--sp-3); margin-top: var(--sp-4); }

  /* Densité « dense » : opt-in (Historique, Extraction, Fichiers). Marge de page et écarts resserrés, lignes de tableau
     plus basses. Les tableaux ne sont plus plafonnés : chaque page les fait défiler dans leur bloc, sur toute la hauteur. Cartes, grilles et barres lisent des VARIABLES (--sc-*,
     --win-gap…) : ce sont les composants qui réagissent, pas des surcharges globales. */
  .frame--dense {
    --win-pad-page: var(--sp-5) var(--sp-6); --win-gap: var(--sp-6); --sr-min-h: var(--ctl-h-md);
    --sc-pad: var(--sp-4) var(--sp-6); --sc-gap: var(--sp-1); --sc-value-size: var(--fs-lg); --sc-value-size-lg: var(--fs-lg);
  }
  .frame--dense :global(.dt th) { height: 26px; }
  .frame--dense :global(.dt td) { height: 28px; }
  .frame--dense :global(.spark .spark-chart) { height: 32px; }
</style>
