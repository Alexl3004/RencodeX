<!-- RenamingPreviewWindow.svelte — Nommage › Aperçu des noms générés : UNE section, sans coquille de navigation. -->
<script lang="ts">
  import WindowBody from "./WindowBody.svelte";
  import PreviewTab from "#components/renaming/PreviewTab.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { previewName, previewSourceLabel } from "#lib/renamingPreview";

  let previewSeries = $derived(previewName("series"));
  let previewMovie = $derived(previewName("movie"));
  let previewSource = $derived(previewSourceLabel());
</script>

<WindowBody dense fit>
  <PreviewTab
    {previewSeries}
    {previewMovie}
    {previewSource}
    tagOrder={encoder.tagOrder}
    disabledTags={encoder.disabledTags}
    team={encoder.team}
    resCase={encoder.resolutionCase}
    titleCase={encoder.titleCase}
    seFormat={encoder.seasonEpisodeFormat}
    epFormat={encoder.episodeFormat}
    japVer={encoder.keepJapaneseVer}
    codecFmt={encoder.codecFormat}
    sourceCase={encoder.sourceCase}
    webSourceFmt={encoder.webSourceFormat}
    tagSep={encoder.tagSeparator}
    provCase={encoder.providerCase}
    yearFormat={encoder.yearFormat}
  />
</WindowBody>
