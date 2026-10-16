<script lang="ts">
  import type { AppFile, StreamInfo } from "$lib/stores/types";
  import { Headphones, MessageSquare, CircleCheck } from "@lucide/svelte";
  import { ASSIGNABLE_LANGS, undTrackLabel } from "./contextHelpers";

  type Props = {
    menu: { x: number; y: number; file: AppFile };
    ctxUndAudioOverrides: Record<number, string>;
    ctxUndSubOverrides: Record<number, string>;
    onapply: () => void;
  };

  let {
    menu,
    ctxUndAudioOverrides = $bindable(), ctxUndSubOverrides = $bindable(),
    onapply,
  }: Props = $props();

  let undAudio = $derived(menu.file.streams.filter((s: StreamInfo) => s.codec_type === "audio"    && s.language === "und"));
  let undSubs  = $derived(menu.file.streams.filter((s: StreamInfo) => s.codec_type === "subtitle" && s.language === "und"));
</script>

  {#if undAudio.length > 0}
    <div class="ctx-lang-group">
      <span class="ctx-lang-label"><Headphones class="w-3 h-3 opacity-60" /> Audio</span>
      {#each undAudio as stream}
        {@const assigned = ctxUndAudioOverrides[stream.index]}
        <div class="ctx-und-row">
          <span class="ctx-und-name" title={stream.title || ""}>{undTrackLabel(stream, undAudio)}</span>
          <select
            class="ctx-und-select {assigned ? 'ctx-und-select--on' : ''}"
            value={assigned ?? ""}
            onchange={(e) => {
              ctxUndAudioOverrides = { ...ctxUndAudioOverrides, [stream.index]: (e.target as HTMLSelectElement).value };
            }}
          >
            <option value="">— non assignée</option>
            {#each ASSIGNABLE_LANGS as [code, name]}
              <option value={code}>{name} ({code.toUpperCase()})</option>
            {/each}
          </select>
        </div>
      {/each}
    </div>
  {/if}

  {#if undSubs.length > 0}
    <div class="ctx-lang-group">
      <span class="ctx-lang-label"><MessageSquare class="w-3 h-3 opacity-60" /> Sous-titres</span>
      {#each undSubs as stream}
        {@const assigned = ctxUndSubOverrides[stream.index]}
        <div class="ctx-und-row">
          <span class="ctx-und-name" title={stream.title || ""}>{undTrackLabel(stream, undSubs)}</span>
          <select
            class="ctx-und-select {assigned ? 'ctx-und-select--on' : ''}"
            value={assigned ?? ""}
            onchange={(e) => {
              ctxUndSubOverrides = { ...ctxUndSubOverrides, [stream.index]: (e.target as HTMLSelectElement).value };
            }}
          >
            <option value="">— non assignée</option>
            {#each ASSIGNABLE_LANGS as [code, name]}
              <option value={code}>{name} ({code.toUpperCase()})</option>
            {/each}
          </select>
        </div>
      {/each}
    </div>
  {/if}

  <div class="ctx-lang-actions">
    <button type="button" class="ctx-action-btn ctx-action-btn--apply ml-auto" onclick={onapply}>
      <CircleCheck class="w-3 h-3" /> Appliquer
    </button>
  </div>

