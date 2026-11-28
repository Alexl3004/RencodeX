<!--
  AudioTools — outils du calage audio (panneau, direction Studio), tous côté interface :
    · Écouter : la piste décalée (telle qu'elle sortira) ou l'original (sans décalage), pour comparer à l'oreille ;
    · Mesure par repères : « Image » quand on VOIT l'événement (lèvres, claquement), « Son » quand on l'ENTEND ;
      l'écart est mesuré et une correction proposée (#lib/sync/audioMarkers) ;
    · Sous-titre de référence : un sous-titre texte du fichier affiché sur la vidéo, repère de la parole.
  Présentation : la vue possède le décalage, les repères, le mode d'écoute et le sous-titre de référence.
-->
<script lang="ts">
  import { Button, Note, Select } from "#components/base";
  import { Flag, Volume2 } from "@lucide/svelte";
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
    <h3 class="at-title">Mesure par repères</h3>
    <p class="at-help">Placez un repère là où l'on VOIT l'événement (lèvres, claquement), puis un autre là où on l'ENTEND.</p>
    <div class="at-marks">
      <Button size="md" variant="secondary" onclick={() => (markers = { ...markers, imageMs: positionMs })}><Flag class="ico" aria-hidden="true" /> Repère image</Button>
      <span class="at-mval at-mval--img">{markers.imageMs !== null ? ts(markers.imageMs) : "—"}</span>
      <Button size="md" variant="secondary" onclick={() => (markers = { ...markers, soundMs: positionMs })}><Volume2 class="ico" aria-hidden="true" /> Repère son</Button>
      <span class="at-mval at-mval--snd">{markers.soundMs !== null ? ts(markers.soundMs) : "—"}</span>
    </div>
    {#if gap !== null && proposal !== null}
      <p class="at-gap" aria-live="polite" title={describeGap(gap)}><span>Écart mesuré</span><strong>{describeDelay(proposal)}</strong></p>
      <div class="at-row">
        <Button size="md" variant="primary" disabled={proposal === delayMs} onclick={() => { onapply(proposal); markers = { imageMs: null, soundMs: null }; }}>Utiliser cette correction</Button>
        <span class="at-gapfill"></span>
        <Button size="md" variant="ghost" class="at-clear" onclick={() => (markers = { imageMs: null, soundMs: null })}>Effacer</Button>
      </div>
    {/if}
  </div>

  <div class="at-block">
    <h3 class="at-title">Sous-titre de référence</h3>
    {#if refOptions.length > 0}
      <div class="at-row">
        <Select size="md" class="at-ref" aria-label="Sous-titre de référence" title="Affiche un sous-titre du fichier sur la vidéo : la parole doit tomber sur ses répliques." value={refKey} options={[{ value: "", label: "Aucun" }, ...refOptions]} onchange={(v) => onpickref(v ?? "")} />
        {#if refLoading}<Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} />{/if}
      </div>
      {#if refError}<Note tone="warn">{refError}</Note>{/if}
    {:else}
      <p class="at-none">Aucun sous-titre texte dans ce fichier.</p>
    {/if}
    <div class="at-line">
      <span>Piste entendue</span>
      <Select size="md" class="at-listen" aria-label="Piste entendue" value={listen} onchange={(v) => (listen = v as "shifted" | "original")}
        options={[{ value: "original", label: "Original" }, { value: "shifted", label: `Décalée (${describeDelay(delayMs)})` }]} />
    </div>
  </div>
</div>

<style>
  .at { display: flex; flex-direction: column; }
  /* Blocs séparés par un filet (maquette L3-06). */
  .at-block { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-4); padding: var(--sp-6) 0; border-top: 1px solid var(--color-border); }
  .at-block:first-child { padding-top: var(--sp-3); border-top: 0; }
  .at-title { margin: 0; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .at-help, .at-none { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .at-marks { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: var(--sp-3) var(--sp-5); width: 100%; }
  .at-mval { font-size: var(--fs-body-lg); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .at-mval--img { color: var(--color-warning); }
  .at-mval--snd { color: var(--color-success); }
  .at-gap { display: flex; align-items: baseline; gap: var(--sp-7); margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .at-gap strong { font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .at-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); width: 100%; }
  .at-gapfill { flex: 1 1 auto; }
  .at-row :global(.btn.at-clear) { font-weight: 400; color: var(--color-subtext); }
  .at-line { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-5); width: 100%; font-size: var(--fs-xs); color: var(--color-subtext); }
  .at-line :global(.at-listen) { flex: 0 1 16rem; min-width: 0; }
  .at-row :global(.at-ref) { flex: 1 1 0; min-width: 0; }
</style>
