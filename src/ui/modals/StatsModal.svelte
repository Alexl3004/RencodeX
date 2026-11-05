<!--
  StatsModal.svelte — tableau de bord Statistiques en MODALE (voile sombre, redimensionnable) au lieu d'une fenêtre d'outil.

  Ouverte par `statsModalUi` (menu Statistiques › Encodage, palette, raccourci « open-stats »). Période et codec sont
  dans la barre de titre : ce sont ceux de `statsView`, partagés avec les fenêtres Extraction, Historique et Fichiers.
  Le contenu (trois onglets) est `StatsDashboard` ; ce composant ne fait que le cadre, l'export et la remise à zéro.
-->
<script lang="ts">
  import { ChartColumnDecreasing } from "@lucide/svelte";
  import { Popover, Portal } from "@skeletonlabs/skeleton-svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { save } from "@tauri-apps/plugin-dialog";
  import { writeTextFile } from "@tauri-apps/plugin-fs";
  import { Button, Modal, Segmented } from "#components/base";
  import StatsDashboard from "#components/dashboard/StatsDashboard.svelte";
  import { appLog, appLogFail } from "#lib/stores/app/appLog";
  import { stats } from "#lib/stores/app/stats.svelte";
  import { CODECS, PERIODS, statsView as v } from "#lib/stores/app/statsView.svelte";
  import { statsModalUi } from "#lib/stores/app/statsModalUi.svelte";

  const W = 1120, H = 700, MARGIN = 24;
  const winW = Math.max(480, Math.min(W, window.innerWidth - 2 * MARGIN));
  const winH = Math.max(360, Math.min(H, window.innerHeight - 2 * MARGIN));

  async function exportCsv() {
    try {
      const content = await invoke<string>("export_sessions", { format: "csv" });
      const path = await save({
        defaultPath: `rencodeX_sessions_${new Date().toISOString().slice(0, 10)}.csv`,
        filters: [{ name: "CSV", extensions: ["csv"] }],
      });
      if (path) {
        await writeTextFile(path, content);
        appLog(`Export CSV des statistiques enregistré : ${path}`, "success");
      }
    } catch (e: unknown) {
      appLogFail(e, "Export des statistiques impossible");
    }
  }
</script>

<Modal
  title="Statistiques"
  icon={ChartColumnDecreasing}
  width={winW}
  height={winH}
  resizable={{ minWidth: Math.min(640, winW), minHeight: Math.min(420, winH) }}
  flush
  dim
  onclose={() => statsModalUi.close()}
>
  {#snippet headerActions()}
    <Segmented compact label="Période des statistiques" options={PERIODS} value={v.period} onchange={(id) => v.setPeriod(id)} />
    <Segmented compact label="Codec des statistiques" options={CODECS} value={v.codec} onchange={(id) => v.setCodec(id)} />
  {/snippet}

  <StatsDashboard />

  {#snippet footer()}
    <div class="sf">
      <Popover positioning={{ placement: "top-start" }}>
        <Popover.Trigger class="btn btn-secondary btn-sm">Réinitialiser les statistiques</Popover.Trigger>
        <Portal>
          <Popover.Positioner>
            <Popover.Content class="w-56 p-3 rounded-md shadow-menu bg-panel border border-border">
              <Popover.Description class="text-meta leading-snug text-text">Réinitialiser toutes les statistiques cumulées ?</Popover.Description>
              <div class="flex gap-2 mt-3">
                <Popover.CloseTrigger onclick={() => stats.reset()} class="btn btn-danger btn-sm flex-1">Confirmer</Popover.CloseTrigger>
                <Popover.CloseTrigger class="btn btn-secondary btn-sm flex-1">Annuler</Popover.CloseTrigger>
              </div>
            </Popover.Content>
          </Popover.Positioner>
        </Portal>
      </Popover>
      <span class="sf-gap"></span>
      <Button size="sm" variant="secondary" onclick={exportCsv}>Exporter CSV</Button>
      <Button size="sm" variant="primary" onclick={() => statsModalUi.close()}>Fermer</Button>
    </div>
  {/snippet}
</Modal>

<style>
  .sf { display: flex; align-items: center; gap: var(--sp-4); width: 100%; }
  .sf-gap { flex: 1; }
</style>
