<script lang="ts">
  import { encoder } from "$lib/stores/encoder.svelte";
  import type { AppFile } from "$lib/stores/types";
  import { Headphones, MessageSquare, CircleCheck, RotateCcw, FilePlus2 } from "@lucide/svelte";
  import { effectiveLangs } from "./contextHelpers";
  import ExternalSubsList from "./ExternalSubsList.svelte";

  type Props = {
    menu: { x: number; y: number; file: AppFile };
    isBatchMode: boolean;
    ctxAudio: Set<string>;
    ctxSubs: Set<string>;
    onapply: () => void;
    onclose: () => void;
  };

  let {
    menu, isBatchMode,
    ctxAudio = $bindable(), ctxSubs = $bindable(),
    onapply, onclose,
  }: Props = $props();

  let effAudio = $derived(effectiveLangs(menu.file, "audio"));
  let effSubs  = $derived(effectiveLangs(menu.file, "subtitle"));
  let hasOverride = $derived(
    encoder.fileSelAudio.has(menu.file.path) || encoder.fileSelSubs.has(menu.file.path),
  );

  function toggle(current: Set<string>, lang: string, set: (s: Set<string>) => void) {
    const s = new Set(current);
    s.has(lang) ? s.delete(lang) : s.add(lang);
    set(s);
  }
</script>

{#if isBatchMode}
  <div class="ctx-batch-notice">
    <span>⚠ S'appliquera aux {encoder.selectedForEncoding.size} fichiers sélectionnés</span>
  </div>
{/if}

{#if effAudio.length > 0}
  <div class="ctx-lang-group ctx-lang-group--inline">
    <span class="ctx-lang-label" title="Audio" aria-label="Audio">
      <Headphones class="w-3.5 h-3.5 opacity-70" />
    </span>
    <div class="ctx-lang-chips">
      {#each effAudio as lang}
        {@const on = ctxAudio.has(lang)}
        <button
          type="button"
          class="ctx-chip {on ? 'ctx-chip--audio-on' : ''}"
          onclick={() => toggle(ctxAudio, lang, (s) => (ctxAudio = s))}
          aria-pressed={on}
          title={lang}
        >
          {#if on}<CircleCheck class="w-2.5 h-2.5 shrink-0" />{/if}
          {lang.toUpperCase()}
        </button>
      {/each}
    </div>
  </div>
{/if}

{#if effSubs.length > 0}
  <div class="ctx-lang-group ctx-lang-group--inline">
    <span class="ctx-lang-label" title="Sous-titres" aria-label="Sous-titres">
      <MessageSquare class="w-3.5 h-3.5 opacity-70" />
    </span>
    <div class="ctx-lang-chips">
      {#each effSubs as lang}
        {@const on = ctxSubs.has(lang)}
        <button
          type="button"
          class="ctx-chip {on ? 'ctx-chip--sub-on' : ''}"
          onclick={() => toggle(ctxSubs, lang, (s) => (ctxSubs = s))}
          aria-pressed={on}
          title={lang}
        >
          {#if on}<CircleCheck class="w-2.5 h-2.5 shrink-0" />{/if}
          {lang.toUpperCase()}
        </button>
      {/each}
    </div>
  </div>
{/if}

{#if effAudio.length === 0 && effSubs.length === 0}
  <p class="ctx-lang-empty">Aucune piste détectée</p>
{/if}

<!-- Pistes externes : liste, langue et décalage de synchro (l'ajout se fait depuis « Plus d'actions ») -->

{#if menu.file.external_subs?.length > 0}
  <div class="ctx-lang-group">
    <span class="ctx-lang-label">
      <FilePlus2 class="w-3 h-3 opacity-60" />
      Sous-titres externes ({menu.file.external_subs?.length ?? 0})
    </span>
    <ExternalSubsList file={menu.file} />
  </div>
{/if}

<!-- Actions -->
<div class="ctx-lang-actions">
  {#if hasOverride || isBatchMode}
    <button
      type="button"
      class="ctx-action-btn ctx-action-btn--reset"
      title={isBatchMode ? `Reset les ${encoder.selectedForEncoding.size} fichiers sélectionnés` : "Reset ce fichier"}
      onclick={() => {
        if (isBatchMode) {
          for (const path of encoder.selectedForEncoding) {
            encoder.clearFileLangSel(path);
          }
          encoder.log(`Pistes réinitialisées sur ${encoder.selectedForEncoding.size} fichiers`, "info");
        } else {
          encoder.clearFileLangSel(menu.file.path);
        }
        onclose();
      }}
    >
      <RotateCcw class="w-3 h-3" /> Reset{isBatchMode ? ` (${encoder.selectedForEncoding.size})` : ""}
    </button>
  {/if}
  <button
    type="button"
    class="ctx-action-btn ctx-action-btn--apply ml-auto"
    onclick={onapply}
  >
    <CircleCheck class="w-3 h-3" /> {isBatchMode ? `Appliquer (${encoder.selectedForEncoding.size})` : "Appliquer"}
  </button>
</div>
