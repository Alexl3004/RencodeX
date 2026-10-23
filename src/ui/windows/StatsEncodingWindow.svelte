<!-- StatsEncodingWindow.svelte — Statistiques › Encodage : UNE section, sans coquille de navigation. -->
<script lang="ts">
  import StatsFrame from "$components/dashboard/parts/StatsFrame.svelte";
  import EncodageTab from "$components/dashboard/EncodageTab.svelte";
  import { stats } from "$lib/stores/app/stats.svelte";
  import { statsView as v } from "$lib/stores/app/statsView.svelte";
</script>

<StatsFrame section="encodage" dense>
  <EncodageTab
    loaded={stats.loaded}
    hasData={v.hasData}
    totalSavedMb={v.totalSavedMb}
    totalOriginalMb={v.totalOriginalMb}
    totalEncodedMb={v.totalEncodedMb}
    avgInputMb={v.avgInputMb}
    avgOutputMb={v.avgOutputMb}
    avgRatioPct={v.avgRatioPct}
    totalSecs={v.totalSecs}
    avgSecs={v.avgSecs}
    totalFiles={v.totalFiles}
    totalLaunched={v.totalLaunched}
    encodeSessions={v.encodeSessions}
    showSuccess={!v.isFiltered}
  />
</StatsFrame>
