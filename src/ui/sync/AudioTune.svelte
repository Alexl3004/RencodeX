<!--
  AudioTune — « Caler l'audio », dans la zone de réglage du Studio : repère image (on VOIT l'événement) et repère son (on
  l'ENTEND), écart mesuré et correction (#lib/sync/audioMarkers), écoute de l'original ou de la piste décalée, série.
-->
<script lang="ts">
  import { Button, Segmented } from "#components/base";
  import { describeDelay } from "#lib/audio/audioSyncModel";
  import { describeGap, markerGap, NO_MARKERS, proposedDelay, type AudioMarkers } from "#lib/sync/audioMarkers";
  import { clock } from "#lib/sync/studioRows";
  import EditPanel from "./EditPanel.svelte";

  let { delayMs, savedMs, positionMs, markers = $bindable(), listen = $bindable(), series = null, onset, onclose }: {
    delayMs: number;
    /** Valeur enregistrée dans le fichier. */
    savedMs: number;
    positionMs: number;
    markers: AudioMarkers;
    listen: "shifted" | "original";
    series?: (() => void) | null;
    onset: (ms: number) => void;
    onclose: () => void;
  } = $props();

  const gap = $derived(markerGap(markers));
  const proposal = $derived(proposedDelay(markers, delayMs));
</script>

<EditPanel title="Caler l'audio" {onclose}>
  {#snippet head()}
    <Button size="sm" variant="ghost" disabled={!series} title={series ? "Appliquer ce décalage à la piste audio équivalente des autres fichiers" : "Aucun autre fichier de la file n'a de piste équivalente"} onclick={() => series?.()}>Appliquer à la série…</Button>
  {/snippet}
  <div class="ep-line">
    <Button size="sm" variant="secondary" title="Là où l'on VOIT l'événement (lèvres, claquement)" onclick={() => (markers = { ...markers, imageMs: Math.round(positionMs) })}>Repère image</Button>
    <span class="ep-v ep-cut">{markers.imageMs === null ? "—" : clock(markers.imageMs, 3)}</span>
    <Button size="sm" variant="secondary" title="Là où on l'ENTEND" onclick={() => (markers = { ...markers, soundMs: Math.round(positionMs) })}>Repère son</Button>
    <span class="ep-v ep-cut">{markers.soundMs === null ? "—" : clock(markers.soundMs, 3)}</span>
  </div>
  <div class="ep-line">
    <span class="ep-k">Correction mesurée</span>
    <span class="ep-v ep-cut" title={gap === null ? undefined : describeGap(gap)} aria-live="polite">{gap === null ? "—" : describeDelay(-gap)}</span>
    <Button size="sm" variant="primary" disabled={proposal === null || proposal === delayMs} title="Ajouter cette correction au décalage" onclick={() => { if (proposal !== null) onset(proposal); markers = { ...NO_MARKERS }; }}>Corriger</Button>
    <Button size="sm" variant="ghost" disabled={markers.imageMs === null && markers.soundMs === null} title="Effacer les deux repères" onclick={() => (markers = { ...NO_MARKERS })}>Effacer</Button>
  </div>
  {#snippet foot()}
    <span class="ep-k">Écouter</span>
    <Segmented compact label="Piste entendue" value={listen} onchange={(v) => (listen = v)} options={[{ id: "original", label: "Original" }, { id: "shifted", label: "Décalé" }]} />
    <span class="ep-gap"></span>
    <Button size="sm" variant="ghost" disabled={delayMs === savedMs} title="Revenir au décalage enregistré : {describeDelay(savedMs)}" onclick={() => onset(savedMs)}>Valeur du fichier</Button>
  {/snippet}
</EditPanel>
