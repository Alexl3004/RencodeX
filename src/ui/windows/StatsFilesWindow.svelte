<!-- StatsFilesWindow.svelte — Statistiques › Historique par fichier : UNE section, sans coquille de navigation. -->
<script lang="ts">
  import StatsFrame from "$components/dashboard/parts/StatsFrame.svelte";
  import FilesTab from "$components/dashboard/FilesTab.svelte";
  import { stats } from "$lib/stores/app/stats.svelte";
  import { statsView as v } from "$lib/stores/app/statsView.svelte";
</script>

<StatsFrame section="fichiers" dense>
  <FilesTab loaded={stats.loaded} rows={v.periodRows} />
</StatsFrame>
