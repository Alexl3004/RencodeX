<!--
  StatsFrame.svelte — cadre commun des quatre fenêtres Statistiques : filtres Période / Codec, état « aucune donnée »,
  puis la section, puis « Réinitialiser les statistiques ». Ni barre latérale ni onglets : la section est choisie par
  la fenêtre (une fenêtre = une section). Reprend, à l'identique, la barre de filtres et le pied de l'ancien Dashboard.
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { onMount, setContext } from "svelte";
  import { Popover, Portal } from "@skeletonlabs/skeleton-svelte";
  import { Segmented } from "#components/base";
  import { stats } from "#lib/stores/app/stats.svelte";
  import { CODECS, PERIODS, statsEmpty, statsView as v, type StatsSection } from "#lib/stores/app/statsView.svelte";
  import DashEmpty from "./DashEmpty.svelte";
  import { DENSE_KEY, type DenseCtx } from "./denseContext";

  let { section, dense = false, children }: { section: StatsSection; dense?: boolean; children: Snippet } = $props();

  // Getter (pas la valeur) : reste fidèle à la prop. Lu par CompressionChart (hauteur du tracé).
  setContext<DenseCtx>(DENSE_KEY, { get dense() { return dense; } });

  onMount(() => {
    stats.init();
  });
</script>

<div class="frame" class:frame--dense={dense}>
  <div class="period-bar">
    <span class="period-label">Période</span>
    <Segmented label="Période des statistiques" options={PERIODS} value={v.period} onchange={(id) => v.setPeriod(id)} />
    <span class="period-label">Codec</span>
    <Segmented label="Codec des statistiques" options={CODECS} value={v.codec} onchange={(id) => v.setCodec(id)} />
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

  <!-- Réinitialiser les stats -->
  <div class="content-reset-bar">
    <Popover positioning={{ placement: "top-start" }}>
      <Popover.Trigger class="btn btn-secondary btn-sm">Réinitialiser les statistiques</Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content class="w-56 p-3 rounded-md shadow-menu bg-panel border border-border">
            <Popover.Description class="text-meta leading-snug text-text">
              Réinitialiser toutes les statistiques cumulées ?
            </Popover.Description>
            <div class="flex gap-2 mt-3">
              <Popover.CloseTrigger onclick={() => stats.reset()} class="btn btn-danger btn-sm flex-1">Confirmer</Popover.CloseTrigger>
              <Popover.CloseTrigger class="btn btn-secondary btn-sm flex-1">Annuler</Popover.CloseTrigger>
            </div>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover>
  </div>
</div>

<style>
  .frame {
    height: 100%;
    min-width: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    background: var(--color-surface);
  }
  .period-bar {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    padding: 10px 32px;
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
  }
  .period-label {
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }
  .content-reset-bar {
    margin-top: auto;
    padding: 14px 32px;
    border-top: 1px solid var(--color-border);
    display: flex;
    align-items: center;
    flex-shrink: 0;
  }

  /* Densité « dense » : opt-in, activée sur les quatre Stats. Barres 10/32 → 4/12 px, marge de page 12/16 → 8/12 px,
     lignes de tableau 36 → 28 px, tableaux plafonnés (défilement interne). Cartes KPI, grilles, blocs et barres
     lisent des VARIABLES (--sc-*, --bar-h, --win-gap) : ce sont les composants qui réagissent, pas des surcharges globales. */
  .frame--dense {
    --win-pad-page: 8px 12px; --win-gap: 10px; --sr-min-h: 32px;
    --sc-pad: 6px 10px; --sc-gap: 2px; --sc-value-size: 16px; --sc-value-size-lg: 18px;
    --bar-h: 72px;
  }
  .frame--dense .period-bar { padding: 4px 12px; }
  .frame--dense .content-reset-bar { padding: 6px 12px; }
  .frame--dense :global(.sg) { gap: var(--sp-2); }
  .frame--dense :global(.dt th) { height: 26px; }
  .frame--dense :global(.dt td) { height: 28px; }
  .frame--dense :global(.dt-wrap) { max-height: 200px; }
  .frame--dense :global(.dt-wrap--tall) { max-height: 260px; }
  .frame--dense :global(.spark .spark-chart) { height: 32px; }
</style>
