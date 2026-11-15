<!--
  StylePreview — aperçu d'un style de sous-titre sur une image 16:9 neutre (réglage du style à l'encodage). Mêmes
  calculs que la surimpression du lecteur (`previewCue`) : tailles ramenées à la hauteur affichée d'une image 1080p.
-->
<script lang="ts">
  import { PLAY_RES_Y, previewCue, type AssStyle } from "#lib/subtitles/assModel";
  import type { SubtitleTrack } from "#lib/subtitles/subtitleModel";

  let { style, text = "Exemple de sous-titre\nsur deux lignes" }: { style: AssStyle; text?: string } = $props();

  let h = $state(0);
  const preview = $derived.by(() => {
    if (h <= 0) return null;
    const cue = { index: 1, startMs: 0, endMs: 1, text };
    const track: SubtitleTrack = {
      cues: [cue], format: "ass", encoding: "utf-8",
      ass: { info: [`PlayResY: ${PLAY_RES_Y}`], styles: [{ ...style, name: "Default" }], passthrough: [], extra: [] },
    };
    return previewCue(track, cue, h);
  });
  const row = $derived(style.alignment >= 7 ? "top" : style.alignment >= 4 ? "middle" : "bottom");
  const col = $derived((style.alignment - 1) % 3 === 0 ? "left" : (style.alignment - 1) % 3 === 1 ? "center" : "right");
</script>

<div class="spv" bind:clientHeight={h} aria-hidden="true">
  {#if preview}
    <div class="spv-group" data-row={row} data-col={col} style="--ml: {preview.marginL}px; --mr: {preview.marginR}px; --mv: {preview.marginV}px;">
      <span
        class="spv-text"
        style="font-family: &quot;{preview.fontFamily.replace(/"/g, '')}&quot;, var(--font-ui); font-size: {preview.fontSize}px; font-weight: {preview.fontWeight}; font-style: {preview.fontStyle}; color: {preview.color}; -webkit-text-stroke: {preview.strokeWidth}px {preview.strokeColor}; text-shadow: {preview.shadow}; {preview.box ? `background: ${preview.box.color}; padding: 0 ${preview.box.pad}px;` : ''}"
      >{preview.text}</span>
    </div>
  {/if}
</div>

<style>
  .spv { position: relative; width: 100%; aspect-ratio: 16 / 9; overflow: hidden; border-radius: var(--r-ctl); background: var(--color-viewer); }
  .spv-group { position: absolute; left: var(--ml); right: var(--mr); display: flex; flex-direction: column; }
  .spv-group[data-row="bottom"] { bottom: var(--mv); }
  .spv-group[data-row="top"] { top: var(--mv); }
  .spv-group[data-row="middle"] { top: 50%; transform: translateY(-50%); }
  .spv-group[data-col="left"] { align-items: flex-start; text-align: left; }
  .spv-group[data-col="center"] { align-items: center; text-align: center; }
  .spv-group[data-col="right"] { align-items: flex-end; text-align: right; }
  .spv-text { white-space: pre-line; line-height: 1.2; paint-order: stroke fill; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
</style>
