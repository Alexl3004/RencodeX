<script lang="ts">
  import { Button, Field, Modal } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { encoder } from "#lib/stores/encoder.svelte";
  import type { AppFile, CleanedName } from "#lib/stores/types";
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
    audio_langs.filter((l: string) => encoder.audioSelFor(file).has(l)),
  );
  let initSubLangs = $derived(
    sub_langs.filter((l: string) => encoder.subSelFor(file).has(l)),
  );

  let editValue = $state("");
  let loading = $state(true);
  let cleaned = $state<CleanedName | null>(null);

  // Même calcul que le tableau (sélections par fichier, overrides, sous-titres externes, mapping des tags…).
  let suggestedName = $derived(cleaned ? encoder.previewNameFor(file, cleaned) : "");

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
        <Button variant="ghost" size="sm" class="reset-btn" onclick={() => (editValue = suggestedName)}>
          <RefreshCw class="ico" aria-hidden="true" />
          Réinitialiser
        </Button>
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
      <Button
        variant="secondary"
        class="suggestion-btn"
        aria-pressed={editValue === suggestedName}
        title={editValue === suggestedName ? "Nom suggéré appliqué" : "Appliquer le nom suggéré"}
        onclick={() => (editValue = suggestedName)}
      >
        {#if editValue === suggestedName}
          <CircleCheck class="ico-sm text-success" aria-hidden="true" />
        {/if}
        <span class="truncate">{suggestedName}</span>
      </Button>
    {:else}
      <span class="empty-label">Aucune suggestion disponible</span>
    {/if}
  </div>

  {#snippet footer()}
    <div class="ml-auto flex items-center gap-2">
      <Button variant="secondary" onclick={onclose}>Annuler</Button>
      <Button variant="primary" onclick={confirm} disabled={!editValue.trim()}>
        <CircleCheck class="ico" /> Renommer
      </Button>
    </div>
  {/snippet}
</Modal>

<style>
  .current-name-block { display: flex; flex-direction: column; gap: var(--sp-1); }
  /* Nom actuel : valeur technique (mono), texte simple sans cadre. */
  .current-name { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext); word-break: break-all; }
  /* Libellé de champ : police système, atténué (pas de mono gras). */
  .field-label { font-size: var(--fs-xs); color: var(--color-subtext); }
  .section { display: flex; flex-direction: column; gap: var(--sp-1); }
  .input-header { display: flex; align-items: center; justify-content: space-between; }
  .input-header :global(.btn.reset-btn) { min-height: 0; padding: 0 var(--sp-2); font-weight: 400; color: var(--color-subtext); }
  .input-header :global(.btn.reset-btn:hover) { color: var(--color-text); }
  .loading-row { display: flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Nom suggéré : un bouton qui l'applique ; une fois appliqué, coche verte et voile neutre (pas de fond teinté). */
  .section :global(.btn.suggestion-btn) { width: 100%; justify-content: flex-start; overflow: hidden; font-family: var(--font-mono), monospace; font-size: var(--fs-xs); font-weight: 400; }
  .empty-label { font-size: var(--fs-xs); color: var(--color-subtext); }
</style>