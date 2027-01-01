<!--
  StatsFrame.svelte — cadre commun des quatre pages Statistiques : <ServicePage> dont l'en-tête donne le chiffre principal,
  avec les actions de la section puis « Réinitialiser… » ; Période et Codec à droite, sur la ligne des onglets. Puis l'état
  « aucune donnée », ou la section. « Réinitialiser… » ouvre un volet de confirmation : rien n'est effacé sans accord explicite.

  Classes offertes aux sections (les panneaux occupent toute la hauteur ; trop petite, la page défile) :
  - `spg-kpis` : rangée des quatre chiffres principaux (KpiCard hero) ;
  - `spg-row` (+ `--cols`) : rangée de panneaux StatPanel, `spg-wide` : panneau sur toute la largeur quand elle passe à
    deux colonnes ; `spg-col` : panneaux empilés qui se partagent la hauteur ;
  - `spg-fill` (enfant `div` en absolu, à mesurer) : zone de graphique qui prend le reste d'un panneau ;
  - `spg-scroll` : tableau ou liste qui défile dans son panneau (hauteur minimale de ces deux zones : `--spg-min`) ; `spg-bar` : colonne de BarCell ;
  - `spg-idle` : ligne sans gain, en retrait ; `spg-none` : panneau vide ; `spg-foot` : précisions en bas de panneau ;
  - `dt-sel` (colonne des cases à cocher), `dt-picked` (ligne cochée pour suppression).
-->
<script lang="ts" generics="T extends string">
  import type { Snippet } from "svelte";
  import { onMount } from "svelte";
  import { ChartColumn } from "@lucide/svelte";
  import { Button, Flyout, Segmented } from "#components/base";
  import ServiceHeader from "#components/setting/service/ServiceHeader.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import { stats } from "#lib/stores/app/stats.svelte";
  import { CODECS, PERIODS, statsEmpty, statsView as v, type StatsSection } from "#lib/stores/app/statsView.svelte";
  import DashEmpty from "./DashEmpty.svelte";

  let { section, label, title, detail, actions: extra, tabs, tab, ontab, children }: {
    section: StatsSection;
    /** Nom de la page. */
    label: string;
    /** Chiffre principal, en clair. */
    title: string;
    detail: string;
    /** Actions propres à la section (export…), avant « Réinitialiser… ». */
    actions?: Snippet;
    tabs?: readonly { id: T; label: string }[];
    tab?: T;
    ontab?: (id: T) => void;
    children: Snippet;
  } = $props();

  let resetOpen = $state(false);

  onMount(() => { stats.init(); });
</script>

<ServicePage {label} {tabs} {tab} {ontab} idPrefix="stats">
  {#snippet header()}
    <ServiceHeader {title} detail={[detail, v.periodFiltered || (v.codecFiltered && section !== "extraction") ? v.filterLabel : ""].filter(Boolean).join(" · ") || "Tout l'historique"}
      color={stats.loaded ? "var(--color-success)" : "var(--color-subtext2)"}>
      {#snippet mark()}<ChartColumn class="ico" />{/snippet}
      {#snippet actions()}{@render extra?.()}
        <Flyout label="Réinitialiser…" variant="ghost" placement="bottom-end" width={260} bind:open={resetOpen}>
          {#snippet trigger()}Réinitialiser…{/snippet}
          <p class="reset-text">Effacer toutes les statistiques cumulées ? Cette action est définitive.</p>
          <div class="reset-actions">
            <Button size="sm" variant="secondary" onclick={() => (resetOpen = false)}>Annuler</Button>
            <Button size="sm" variant="danger" onclick={() => { resetOpen = false; stats.reset(); }}>Réinitialiser</Button>
          </div>
        </Flyout>
      {/snippet}
    </ServiceHeader>
  {/snippet}
  {#snippet tools()}
    <span class="tool"><span>Période</span><Segmented label="Période des statistiques" options={PERIODS} value={v.period} onchange={(id) => v.setPeriod(id)} /></span>
    <!-- Le codec ne concerne que l'encodage : sur Extraction, le filtre n'aurait aucun effet, il n'est pas proposé. -->
    {#if section !== "extraction"}
      <span class="tool"><span>Codec</span><Segmented label="Codec des statistiques" options={CODECS} value={v.codec} onchange={(id) => v.setCodec(id)} /></span>
    {/if}
  {/snippet}

  <div class="spg">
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
</ServicePage>

<style>
  .tool { display: flex; align-items: center; gap: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .reset-text { margin: 0; font-size: var(--fs-xs); line-height: 1.4; color: var(--color-text); }
  .reset-actions { display: flex; justify-content: flex-end; gap: var(--sp-3); margin-top: var(--sp-4); }

  .spg { flex: 1 0 auto; display: flex; flex-direction: column; gap: var(--sp-6); min-width: 0; }
  .spg :global(.spg-kpis), .spg :global(.spg-row) { display: grid; gap: var(--sp-6); min-width: 0; }
  .spg :global(.spg-kpis) { flex: none; grid-template-columns: repeat(4, minmax(0, 1fr)); }
  .spg :global(.spg-row) { flex: 1 0 auto; grid-template-columns: var(--cols, minmax(0, 1fr)); }
  .spg :global(.spg-col) { display: flex; flex-direction: column; gap: var(--sp-6); min-width: 0; }
  .spg :global(.spg-col > *) { flex: 1 0 auto; }

  /* La hauteur vient de la mise en page (enfant en absolu), jamais du graphique : d'où une mesure stable, qu'il reçoit. */
  .spg :global(.spg-fill) { position: relative; flex: 1 1 0; min-height: var(--spg-min, calc(var(--ctl-h-lg) * 5)); }
  .spg :global(.spg-fill > div) { position: absolute; inset: 0; }
  .spg :global(.spg-scroll) { flex: 1 1 0; min-height: var(--spg-min, calc(var(--ctl-h-lg) * 7)); max-height: none; overflow: auto; }

  .spg :global(.dt) { font-size: var(--fs-sm); }
  .spg :global(.dt :is(th, td)) { padding-inline: var(--sp-4); }
  .spg :global(.spg-bar) { width: 30%; min-width: calc(var(--ctl-h-md) * 4); }
  .spg :global(.spg-idle td) { color: var(--color-subtext2); }
  /* Cases à cocher (suppression dans l'historique) : colonne étroite ; ligne cochée teintée comme une sélection de la file. */
  .spg :global(.dt .dt-sel) { width: 1%; padding-right: 0; }
  .spg :global(.dt tr.dt-picked td) { background: var(--row-selected); }
  .spg :global(.spg-none) { margin: 0; padding: var(--sp-4) 0; font-size: var(--fs-sm); color: var(--color-subtext); }
  .spg :global(.spg-foot) { flex: none; margin: var(--sp-4) 0 0; padding-top: var(--sp-4); border-top: 1px solid var(--color-border); font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }

  @container win (max-width: 1100px) {
    .spg :global(.spg-row) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .spg :global(.spg-row > :only-child), .spg :global(.spg-row > .spg-wide) { grid-column: 1 / -1; }
  }
  @container win (max-width: 820px) {
    .spg :global(.spg-kpis) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .spg :global(.spg-row) { grid-template-columns: minmax(0, 1fr); }
  }
</style>
