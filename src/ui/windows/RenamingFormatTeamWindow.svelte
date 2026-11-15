<!-- RenamingFormatTeamWindow.svelte — Nommage › Mise en forme : casse et formats, une section à la fois (FormatTab) ;
     la team est dans la section Assemblage. Bandeau d'aperçu commun en en-tête. -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import NamingPreviewBar from "#components/renaming/NamingPreviewBar.svelte";
  import FormatTab from "#components/renaming/FormatTab.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
</script>

<WindowBody dense fit>
  {#snippet header()}<NamingPreviewBar />{/snippet}
  <FormatTab
    resCase={encoder.resolutionCase}
    titleCase={encoder.titleCase}
    codecFmt={encoder.codecFormat}
    sourceCase={encoder.sourceCase}
    yearFormat={encoder.yearFormat}
    webSourceFmt={encoder.webSourceFormat}
    tagSep={encoder.tagSeparator}
    provCase={encoder.providerCase}
    seFormat={encoder.seasonEpisodeFormat}
    epFormat={encoder.episodeFormat}
    japVer={encoder.keepJapaneseVer}
    stripAcc={encoder.stripAccents}
    bitDepthFmt={encoder.bitDepthFormat}
    audioStyle={encoder.audioCodecStyle}
    team={encoder.team}
  />
</WindowBody>
