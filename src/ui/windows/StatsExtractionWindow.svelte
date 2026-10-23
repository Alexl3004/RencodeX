<!-- StatsExtractionWindow.svelte — Statistiques › Extraction : UNE section, sans coquille de navigation. -->
<script lang="ts">
  import StatsFrame from "$components/dashboard/parts/StatsFrame.svelte";
  import ExtractionTab from "$components/dashboard/ExtractionTab.svelte";
  import { statsView as v } from "$lib/stores/app/statsView.svelte";
</script>

<StatsFrame section="extraction" dense>
  <ExtractionTab
    hasExtractData={v.hasExtractData}
    totalTracksExtracted={v.totalTracksExtracted}
    totalExtractedFiles={v.totalExtractedFiles}
    totalExtractLaunched={v.totalExtractLaunched}
    avgTracksPerFile={v.avgTracksPerFile}
    extractSessions={v.extractSessions}
    showSuccess={!v.periodFiltered}
  />
</StatsFrame>
