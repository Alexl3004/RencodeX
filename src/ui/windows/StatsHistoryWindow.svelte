<!-- StatsHistoryWindow.svelte — Statistiques › Historique des encodages : UNE section, sans coquille de navigation. -->
<script lang="ts">
  import StatsFrame from "#components/dashboard/parts/StatsFrame.svelte";
  import HistoryTab from "#components/dashboard/HistoryTab.svelte";
  import { statsView as v } from "#lib/stores/app/statsView.svelte";
</script>

<StatsFrame section="historique" dense>
  <HistoryTab
    hasData={v.hasData}
    lastSession={v.lastSession}
    recordHeaviest={v.recordHeaviest}
    recordBestRatio={v.recordBestRatio}
    encodeSessions={v.encodeSessions}
  />
</StatsFrame>
