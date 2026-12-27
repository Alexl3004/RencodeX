<!--
  ReviewTracks — pistes audio et sous-titres d'UN fichier, dans le volet de sa ligne (revue avant encodage) : garder ou
  retirer, par défaut, forcé, sous-titres externes. Mêmes tableau et écritures que l'onglet Pistes de l'inspecteur, où
  restent l'ordre, les langues, les noms et le calage (`onmore`).
-->
<script lang="ts">
  import { Flag, Star } from "@lucide/svelte";
  import { Button } from "#components/base";
  import ExternalSubRows from "#components/inspector/ExternalSubRows.svelte";
  import PisteTable from "#components/inspector/PisteTable.svelte";
  import { externalSubRows } from "#lib/inspector/externalSubsModel";
  import { fileTracksOf, setTrackFlag, setTrackIncluded } from "#lib/inspector/fileTracks";
  import { trackWarningMessages } from "#lib/inspector/pistesContext";
  import { outputSort, applyFilterAndSort, emptyFilter } from "#lib/inspector/tracksFilters";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { hasSelectionEdits, stripSelection } from "#lib/stores/encoding/trackEdits";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { langName } from "#lib/stores/naming";
  import type { AppFile } from "#lib/stores/types";

  let { file, onmore }: { file: AppFile; onmore: () => void } = $props();

  const entry = $derived(fileTracksOf(file));
  const tracks = $derived(applyFilterAndSort(entry.views.after, emptyFilter(), outputSort()).filter((t) => t.kind !== "video"));
  const edits = $derived(encoder.trackEdits[file.path]);
</script>

<div class="rt">
  <PisteTable
    {tracks}
    mode="after"
    variant="lines"
    editable={file.status === "ready"}
    label={`Pistes de ${file.filename}`}
    emptyText="Aucune piste audio ni sous-titre."
    warningsOf={(t) => trackWarningMessages(entry.views.model, t)}
    onIncludedChange={(t, on) => setTrackIncluded(entry, t, on)}
    onFlagChange={(t, flag, v) => setTrackFlag(entry, t, flag, v)}
  />
  <ExternalSubRows rows={externalSubRows(file.external_subs, langName)} onRemove={(p) => filesStore.removeExternalSub(file.path, p)} />
</div>
<p class="rt-legend"><Star class="ico-sm" aria-hidden="true" /> défaut · <Flag class="ico-sm" aria-hidden="true" /> forcée</p>
<div class="rt-foot">
  <Button size="sm" variant="ghost" onclick={onmore} title="Ordre, langues, noms et synchronisation : onglet Pistes de l'inspecteur">Plus de réglages</Button>
  <Button size="sm" variant="secondary" disabled={!hasSelectionEdits(edits)} onclick={() => encoder.setFileTrackEdits(file.path, stripSelection(edits))}
    title="Annuler les choix faits à la main (gardée, défaut, forcée) et revenir à la sélection automatique">Rétablir</Button>
</div>

<style>
  .rt { min-width: 0; }
  .rt-legend { display: flex; align-items: center; gap: var(--sp-2); margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .rt-foot { display: flex; justify-content: space-between; gap: var(--sp-4); padding-top: var(--sp-4); border-top: 1px solid var(--color-border); }
</style>
