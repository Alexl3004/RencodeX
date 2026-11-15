<!--
  AudioTools — outils du calage audio (panneau, direction Studio), tous côté interface :
    · Écouter : la piste décalée (telle qu'elle sortira) ou l'original (sans décalage), pour comparer à l'oreille ;
    · Mesure par repères : « Image » quand on VOIT l'événement (lèvres, claquement), « Son » quand on l'ENTEND ;
      l'écart est mesuré et une correction proposée (#lib/sync/audioMarkers) ;
    · Sous-titre de référence : un sous-titre texte du fichier affiché sur la vidéo, repère de la parole.
  Présentation : la vue possède le décalage, les repères, le mode d'écoute et le sous-titre de référence.
-->
<script lang="ts">
  import { Button, Note, Segmented, Select } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { describeDelay } from "#lib/audio/audioSyncModel";
  import { describeGap, markerGap, proposedDelay, type AudioMarkers } from "#lib/sync/audioMarkers";
  import { formatTimestamp } from "#lib/subtitles/syncModel";

  let {
    delayMs, positionMs, markers = $bindable(), listen = $bindable(), onapply,
    refOptions, refKey, onpickref, refLoading = false, refError = null,
  }: {
    delayMs: number;
    positionMs: number;
    markers: AudioMarkers;
    listen: "shifted" | "original";
    onapply: (ms: number) => void;
    refOptions: readonly { value: string; label: string }[];
    refKey: string;
    onpickref: (key: string) => void;
    refLoading?: boolean;
    refError?: string | null;
  } = $props();

  const ts = (ms: number) => formatTimestamp(ms).replace(",", ".");
  const gap = $derived(markerGap(markers));
  const proposal = $derived(proposedDelay(markers, delayMs));
</script>

<div class="at">
  <div class="at-block">
    <h3 class="at-title">Écouter</h3>
    <Segmented
      compact
      label="Piste entendue"
      value={listen}
      onchange={(v) => (listen = v)}
      options={[{ id: "shifted", label: `Décalée (${describeDelay(delayMs)})` }, { id: "original", label: "Original" }]}
    />
  </div>

  <div class="at-block">
    <h3 class="at-title">Mesure par repères</h3>
    <p class="at-help">En lecture (ou image par image), marquez l'instant où vous voyez l'événement, puis celui où vous l'entendez.</p>
    <div class="at-marks">
      <Button size="sm" variant="secondary" onclick={() => (markers = { ...markers, imageMs: positionMs })}>Repère image</Button>
      <span class="at-mval">{markers.imageMs !== null ? ts(markers.imageMs) : "—"}</span>
      <Button size="sm" variant="secondary" onclick={() => (markers = { ...markers, soundMs: positionMs })}>Repère son</Button>
      <span class="at-mval">{markers.soundMs !== null ? ts(markers.soundMs) : "—"}</span>
    </div>
    {#if gap !== null && proposal !== null}
      <p class="at-gap" aria-live="polite">{describeGap(gap)} Correction proposée : <strong>{describeDelay(proposal)}</strong>.</p>
      <div class="at-row">
        <Button size="sm" variant="primary" disabled={proposal === delayMs} onclick={() => { onapply(proposal); markers = { imageMs: null, soundMs: null }; }}>Utiliser cette correction</Button>
        <Button size="sm" variant="ghost" onclick={() => (markers = { imageMs: null, soundMs: null })}>Effacer</Button>
      </div>
    {/if}
  </div>

  <div class="at-block">
    <h3 class="at-title">Sous-titre de référence</h3>
    <p class="at-help">Affiche un sous-titre du fichier sur la vidéo : la parole doit tomber sur ses répliques.</p>
    {#if refOptions.length > 0}
      <div class="at-row">
        <Select size="sm" class="at-ref" aria-label="Sous-titre de référence" value={refKey} options={[{ value: "", label: "Aucun" }, ...refOptions]} onchange={(v) => onpickref(v ?? "")} />
        {#if refLoading}<Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} />{/if}
      </div>
      {#if refError}<Note tone="warn">{refError}</Note>{/if}
    {:else}
      <p class="at-none">Aucun sous-titre texte dans ce fichier.</p>
    {/if}
  </div>
</div>

<style>
  .at { display: flex; flex-direction: column; gap: var(--sp-5); }
  .at-block { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-3); }
  .at-title { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .at-help, .at-none { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .at-marks { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: var(--sp-2) var(--sp-4); width: 100%; }
  .at-mval { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--color-text); font-variant-numeric: tabular-nums; }
  .at-gap { margin: 0; font-size: var(--fs-sm); color: var(--color-text); }
  .at-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); width: 100%; }
  .at-row :global(.at-ref) { flex: 1 1 0; min-width: 0; }
</style>
