<script lang="ts">
  import { Button, Field, Modal } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { onMount } from "svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { effectiveOutputDir } from "#lib/stores/files/outputDir";
  import { fixOutputName, outputNameProblem } from "#lib/stores/files/outputNameCheck";
  import type { AppFile, CleanedName } from "#lib/stores/types";
  import { CircleCheck, Pencil } from "@lucide/svelte";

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

  const nameCtx = $derived({ ext: file.output_ext ?? "", dir: effectiveOutputDir(file, encoder.outputDir) });
  const problem = $derived(editValue.trim() ? outputNameProblem(editValue.trim(), nameCtx) : null);
  const fixed = $derived(problem ? fixOutputName(editValue, nameCtx) : "");

  function confirm() {
    const v = editValue.trim();
    if (problem) return;
    if (v) onrename(v);
    onclose();
  }

  // Nom entièrement sélectionné à l'ouverture (taper le remplace). Au frame suivant : le champ a alors reçu sa valeur
  // (bind:value) et Modal a déjà posé son focus initial — une sélection faite avant serait perdue.
  let nameEl = $state<HTMLInputElement | null>(null);
  onMount(() => {
    const id = requestAnimationFrame(() => {
      nameEl?.focus();
      nameEl?.select();
    });
    return () => cancelAnimationFrame(id);
  });

</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === "Enter") confirm();
  }}
/>

<!-- Maquette L2-23 : ancrée sur le fichier (coin haut-gauche de sa ligne ou de sa carte) ; nom actuel, nom suggéré (« Utiliser »), nouveau nom avec l'extension, rappel du gabarit. -->
<Modal
  title="Renommer"
  icon={Pencil}
  {position}
  size="md"
  gap={0}
  flip
  resizable={{ minWidth: 360, minHeight: 150 }}
  {onclose}
>
  <div class="rn">
    <div class="rn-row">
      <span class="rn-label">Nom actuel</span>
      <span class="rn-val">{file.output_name}{file.output_ext}</span>
    </div>
    <div class="rn-row">
      <span class="rn-label">Nom suggéré</span>
      {#if loading}
        <span class="rn-val rn-val--dim"><Loader size={12} /> Analyse en cours…</span>
      {:else if suggestedName}
        <span class="rn-val rn-val--one" title={suggestedName}>{suggestedName}</span>
        <Button variant="ghost" size="sm" class="rn-use" disabled={editValue === suggestedName}
          title={editValue === suggestedName ? "Nom suggéré appliqué" : "Appliquer le nom suggéré"}
          onclick={() => (editValue = suggestedName)}>
          {#if editValue === suggestedName}<CircleCheck class="ico-sm text-success" aria-hidden="true" />{/if}Utiliser
        </Button>
      {:else}
        <span class="rn-val rn-val--dim">Aucune suggestion disponible</span>
      {/if}
    </div>
    <div class="rn-new">
      <span class="rn-label">Nouveau nom</span>
      <span class="rn-field">
        <Field class="w-full" bind:value={editValue} placeholder="Nom du fichier de sortie…" bind:el={nameEl} invalid={problem !== null} aria-label="Nouveau nom" />
        <span class="rn-ext" aria-hidden="true">{file.output_ext}</span>
      </span>
      {#if problem}
        <span class="rn-err" role="alert">{problem}
          {#if fixed}<Button size="sm" variant="secondary" onclick={() => { editValue = fixed; nameEl?.focus(); }}>Utiliser « {fixed} »</Button>{/if}
        </span>
      {/if}
      <span class="rn-note">Le modèle de nom ne s'applique plus à ce fichier tant que ce nom est forcé.</span>
    </div>
  </div>

  {#snippet footer()}
    <div class="ml-auto flex items-center gap-2">
      <Button size="md" variant="ghost" onclick={onclose}>Annuler</Button>
      <Button size="md" variant="primary" onclick={confirm} disabled={!editValue.trim() || problem !== null}>Renommer</Button>
    </div>
  {/snippet}
</Modal>

<style>
  .rn { display: flex; flex-direction: column; gap: var(--sp-5); }
  .rn-row { display: flex; align-items: baseline; gap: var(--sp-4); min-width: 0; font-size: var(--fs-xs); line-height: 1.45; }
  .rn-label { flex: 0 0 6rem; font-size: var(--fs-xs); color: var(--color-subtext); }
  .rn-val { flex: 1 1 auto; min-width: 0; color: var(--color-text); overflow-wrap: anywhere; user-select: text; }
  .rn-val--one { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .rn-val--dim { display: inline-flex; align-items: center; gap: var(--sp-3); color: var(--color-subtext); }
  .rn-row :global(.btn.rn-use) { flex: none; margin-left: auto; font-size: var(--fs-xs); font-weight: 600; }
  .rn-new { display: flex; flex-direction: column; gap: var(--sp-3); padding-top: var(--sp-3); }
  .rn-new .rn-label { flex: none; }
  /* Champ : l'extension s'affiche à droite, dans le champ (non modifiable). */
  .rn-field { position: relative; display: flex; }
  .rn-field :global(.ctl-input) { padding-right: 3.5rem; }
  .rn-ext { position: absolute; right: var(--sp-4); top: 50%; translate: 0 -50%; font-size: var(--fs-xs); color: var(--color-subtext); pointer-events: none; }
  .rn-err { display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-danger); }
  .rn-note { font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
