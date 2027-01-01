<!-- StatsExtractionWindow.svelte — Statistiques › Extraction : UNE section, sans coquille de navigation. -->
<script lang="ts">
  import ExtractionTab from "#components/dashboard/ExtractionTab.svelte";
  import { statsView as v } from "#lib/stores/app/statsView.svelte";
</script>

<ExtractionTab
  hasExtractData={v.hasExtractData}
  totalTracksExtracted={v.totalTracksExtracted}
  totalExtractedFiles={v.totalExtractedFiles}
  totalExtractLaunched={v.totalExtractLaunched}
  avgTracksPerFile={v.avgTracksPerFile}
  extractSessions={v.extractSessions}
  showSuccess={!v.periodFiltered}
/>
