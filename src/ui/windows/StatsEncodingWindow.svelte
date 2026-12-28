<!--
  StatsEncodingWindow.svelte — Statistiques › Encodage, affichée dans l'espace Statistiques (direction Studio).
  Contenu : le tableau de bord complet (StatsDashboard : Vue d'ensemble · Qualité · Réglages et fichiers · Machine), autrefois
  dans la modale StatsModal, posé dans le cadre commun des statistiques (StatsFrame : barre d'outils période, codec, export CSV des sessions,
  réinitialisation ; « aucune donnée »).
-->
<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { save } from "@tauri-apps/plugin-dialog";
  import { writeTextFile } from "@tauri-apps/plugin-fs";
  import { Button } from "#components/base";
  import StatsFrame from "#components/dashboard/parts/StatsFrame.svelte";
  import StatsDashboard from "#components/dashboard/StatsDashboard.svelte";
  import { appLog, appLogFail } from "#lib/stores/app/appLog";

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

<StatsFrame section="encodage">
  {#snippet actions()}
    <Button size="sm" variant="ghost" title="Exporter les sessions au format CSV" onclick={exportCsv}>Exporter CSV</Button>
  {/snippet}
  <StatsDashboard />
</StatsFrame>
