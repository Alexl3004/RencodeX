<script lang="ts">
  import { Button, Field, Modal } from "$components/base";
  import Loader from "$components/Loader.svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { buildOutputName, computeTag, computeVideoCodecTag } from "$lib/stores/naming";
  import type { AppFile, CleanedName } from "$lib/stores/types";
  import { RefreshCw, CircleCheck, Pencil } from "@lucide/svelte";

  type Props = {
    file: AppFile;
    position: { x: number; y: number };
    onclose: () => void;
    onrename: (newName: string) => void;
  };

  let { file, position, onclose, onrename }: Props = $props();

  let initFilename = $derived(file.path.split(/[\\/]/).pop() ?? file.filename);
  let audio_langs = $derived(file.audio_langs);
  let sub_langs = $derived(file.sub_langs);
  let initAudioLangs = $derived(
    audio_langs.filter((l: string) => encoder.selAudio.has(l)),
  );
  let initSubLangs = $derived(
    sub_langs.filter((l: string) => encoder.selSubs.has(l)),
  );

  let editValue = $state("");
  let loading = $state(true);
  let cleaned = $state<CleanedName | null>(null);

  let suggestedName = $derived.by(() => {
    if (!cleaned) return "";
    const tag = computeTag(
      audio_langs,
      sub_langs,
      encoder.selAudio,
      encoder.selSubs,
    );
    // Réglages effectifs du fichier (préréglage propre, sinon réglages globaux)
    const eff = encoder.settingsFor(file.preset_id);
    const codecTag = computeVideoCodecTag(file.streams, eff.videoMode, encoder.codecFormat, eff.videoCodec);
    // Codec audio effectif depuis la règle __default__ — évite le hardcode "AAC"
    const defaultAudioRule = eff.audioCodecRules["__default__"];
    const audioCodecTag = defaultAudioRule?.action === "copy"
      ? `${defaultAudioRule.targetCodec.toUpperCase()} copy`
      : (defaultAudioRule?.targetCodec?.toUpperCase() ?? "AAC");
    return buildOutputName(
      cleaned,
      tag,
      encoder.seasonEpisodeFormat,
      audioCodecTag,
      encoder.tagOrder,
      encoder.team,
      {
        disabledTags:    encoder.disabledTags,
        resolutionCase:  encoder.resolutionCase,
        titleCase:       encoder.titleCase,
        codecFormat:     codecTag as import("$lib/stores/types").CodecFormat,
        sourceCase:      encoder.sourceCase,
        yearFormat:      encoder.yearFormat,
        webSourceFormat: encoder.webSourceFormat,
        tagSeparator:    encoder.tagSeparator,
        providerCase:    encoder.providerCase,
        keepJapaneseVer: encoder.keepJapaneseVer,
        videoMode:       eff.videoMode,
        videoCodec:      eff.videoCodec,
      },
    );
  });

  $effect(() => {
    editValue = file.output_name;
    loading = true;
    invoke<CleanedName>("clean_filename", {
      raw: initFilename,
      audioLangs: initAudioLangs,
      subLangs: initSubLangs,
    })
      .then((r) => {
        const hdrTag = file.hdr_format || (r as any).hdr || "";
        cleaned = { ...r, hdr: hdrTag };
      })
      .catch(() => {})
      .finally(() => {
        loading = false;
      });
  });

  function confirm() {
    const v = editValue.trim();
    if (v) onrename(v);
    onclose();
  }

  let nameEl = $state<HTMLInputElement | null>(null);
  $effect(() => {
    nameEl?.focus();
    nameEl?.select();
  });

</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === "Enter") confirm();
  }}
/>

<Modal
  title="Renommer"
  subtitle={initFilename}
  icon={Pencil}
  {position}
  gap={8}
  flip
  resizable={{ minWidth: 320, minHeight: 150 }}
  {onclose}
>
  <!-- Nom actuel -->
  <div class="current-name-block">
    <span class="field-label">Nom actuel</span>
    <div class="current-name">{file.output_name}{file.output_ext}</div>
  </div>

  <!-- Nouveau nom -->
  <div class="section">
    <div class="input-header">
      <span class="field-label">Nouveau nom</span>
      {#if suggestedName && editValue !== suggestedName}
        <button onclick={() => (editValue = suggestedName)} class="reset-btn">
          <RefreshCw class="w-3 h-3" />
          Réinitialiser
        </button>
      {/if}
    </div>
    <Field mono class="w-full"
      bind:value={editValue}
      placeholder="Nom du fichier de sortie…"
      bind:el={nameEl}
    />
  </div>

  <!-- Nom suggéré -->
  <div class="section">
    <span class="field-label">Nom suggéré</span>
    {#if loading}
      <div class="loading-row">
        <Loader size={14} />
        <span>Analyse en cours…</span>
      </div>
    {:else if suggestedName}
      <button
        onclick={() => (editValue = suggestedName)}
        class="suggestion-btn {editValue === suggestedName
          ? 'suggestion-btn--applied'
          : ''}"
      >
        {#if editValue === suggestedName}
          <CircleCheck class="w-3.5 h-3.5 shrink-0" />
        {/if}
        <span class="truncate">{suggestedName}</span>
      </button>
    {:else}
      <span class="empty-label">Aucune suggestion disponible</span>
    {/if}
  </div>

  {#snippet footer()}
    <div class="ml-auto flex items-center gap-2">
      <Button variant="secondary" onclick={onclose}>Annuler</Button>
      <Button variant="primary" onclick={confirm} disabled={!editValue.trim()}>
        <CircleCheck class="w-3.5 h-3.5" /> Renommer
      </Button>
    </div>
  {/snippet}
</Modal>

<style>
  .current-name-block {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .current-name {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    word-break: break-all;
    padding: 4px 8px;
    border-radius: var(--radius-sm);
    background: var(--color-surface);
    border: 1px solid var(--color-border);
  }

  .field-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 700;
    color: var(--color-subtext);
  }

  .section {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .input-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .reset-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-accent);
    background: transparent;
    border: none;
    cursor: pointer;
    padding: 0;
    opacity: 0.8;
    transition: opacity calc(0.1s * var(--motion-scale, 1));
  }

  .reset-btn:hover {
    opacity: 1;
  }

  .loading-row {
    display: flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }

  .suggestion-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    padding: 4px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-subtext);
    cursor: pointer;
    width: 100%;
    overflow: hidden;
    transition:
      background calc(0.12s * var(--motion-scale, 1)),
      border-color calc(0.12s * var(--motion-scale, 1)),
      color calc(0.12s * var(--motion-scale, 1));
  }

  .suggestion-btn:hover {
    background: var(--color-panel);
    border-color: var(--color-subtext2);
    color: var(--color-text);
  }

  .suggestion-btn--applied {
    background: color-mix(in srgb, var(--color-success) 10%, transparent);
    border-color: color-mix(in srgb, var(--color-success) 35%, transparent);
    color: var(--color-success);
  }

  .suggestion-btn--applied:hover {
    background: color-mix(in srgb, var(--color-success) 15%, transparent);
    color: var(--color-success);
  }

  .empty-label {
    font-size: var(--fs-xs);
    font-style: italic;
    color: var(--color-subtext);
  }
</style>