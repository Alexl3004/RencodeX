<!--
  AudioTrackPicker — choix de la piste audio quand le fichier en a plusieurs.
  En lecture directe, WebView2 ne sait généralement pas changer de piste : l'élément le dit, et le changement bascule
  sur le proxy (le parent demande confirmation).
-->
<script lang="ts">
  import { Segmented } from "#components/base";
  import type { AudioInfo, PlaybackMode } from "#lib/subtitles/playbackModel";

  let { tracks, value, mode, onchange }: { tracks: readonly AudioInfo[]; value: number; mode: PlaybackMode | null; onchange: (index: number) => void } = $props();

  const options = $derived(
    tracks.map((t) => ({
      id: t.index,
      label: `${t.language.toUpperCase()} · ${t.codec.toUpperCase()}${t.channels ? ` ${t.channels === 6 ? "5.1" : t.channels === 2 ? "2.0" : `${t.channels} c`}` : ""}`,
    })),
  );
</script>

{#if tracks.length > 1}
  <div class="pick">
    <Segmented compact label="Piste audio" {options} {value} {onchange} />
    {#if mode === "direct"}<span class="hint">Changer de piste génère un aperçu converti.</span>{/if}
  </div>
{/if}

<style>
  .pick { display: flex; align-items: center; gap: var(--sp-2, 8px); flex-wrap: wrap; }
  .hint { font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>
