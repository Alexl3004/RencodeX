<!-- RenamingFormatTeamWindow.svelte — Nommage › Format et groupe : UNE section, sans coquille de navigation.
     « Format » et « Team » sont déjà deux groupes d'un même composant (FormatTab : le groupe « Team » est l'ancien onglet
     Groupe) : il n'existe pas de TeamTab séparé, rien n'est fusionné ici. -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import WindowSearch from "./WindowSearch.svelte";
  import FormatTab from "$components/renaming/FormatTab.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { previewName } from "$lib/renamingPreview";

  let previewSeries = $derived(previewName("series"));
  let previewMovie = $derived(previewName("movie"));
</script>

<WindowBody>
  {#snippet header()}<WindowSearch windowId="renaming-format-team" />{/snippet}
  <FormatTab
    {previewSeries}
    {previewMovie}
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
    team={encoder.team}
  />
</WindowBody>
