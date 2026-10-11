<!--
  ExtractionOptions — options de l'extraction (format, nommage, dossier,
  si le fichier existe, cases à cocher). Format/nommage/dossier sont les mêmes
  réglages que l'onglet Encodage › Sous-titres.
-->
<script lang="ts">
  import { FolderOpen } from "@lucide/svelte";
  import { extraction } from "$lib/stores/extraction/extraction.store.svelte";
  import type { ExistsPolicy } from "$lib/stores/extraction/extraction.types";

  let { disabled = false }: { disabled?: boolean } = $props();

  const o = $derived(extraction.options);
  const local = $derived(extraction.local);

  const POLICIES: { val: ExistsPolicy; label: string }[] = [
    { val: "skip", label: "Ignorer" },
    { val: "number", label: "Numéroter" },
    { val: "overwrite", label: "Écraser" },
  ];

  async function browse() {
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const selected = await dialog.open({ directory: true });
      if (selected && typeof selected === "string") extraction.setCustomPath(selected);
    } catch (e) {
      console.error("Plugin dialog non disponible", e);
    }
  }
</script>

<fieldset class="opts" {disabled}>
  <legend class="sr-only">Options d'extraction</legend>

  <div class="row2">
    <div class="field">
      <span class="field-label" id="ex-format">Format</span>
      <div class="seg" role="radiogroup" aria-labelledby="ex-format">
        {#each [["srt", "SRT"], ["ass", "ASS"]] as [val, lbl]}
          <button type="button" role="radio" aria-checked={o.format === val}
            class="seg-btn" class:seg-btn--active={o.format === val}
            onclick={() => extraction.setFormat(val as "srt" | "ass")}>{lbl}</button>
        {/each}
      </div>
    </div>
    <div class="field">
      <span class="field-label" id="ex-naming">Nommage</span>
      <div class="seg" role="radiogroup" aria-labelledby="ex-naming">
        {#each [["source", "Source"], ["cleaned", "Nettoyé"]] as [val, lbl]}
          <button type="button" role="radio" aria-checked={o.naming === val}
            class="seg-btn" class:seg-btn--active={o.naming === val}
            onclick={() => extraction.setNaming(val as "source" | "cleaned")}>{lbl}</button>
        {/each}
      </div>
    </div>
  </div>

  <div class="field">
    <span class="field-label" id="ex-dir">Dossier de destination</span>
    <div class="seg seg3" role="radiogroup" aria-labelledby="ex-dir">
      {#each [["source", "Source"], ["downloads", "Téléchargements"], ["custom", "Personnalisé"]] as [val, lbl]}
        <button type="button" role="radio" aria-checked={o.pathMode === val}
          class="seg-btn" class:seg-btn--active={o.pathMode === val}
          onclick={() => extraction.setPathMode(val as "source" | "downloads" | "custom")}>{lbl}</button>
      {/each}
    </div>
    {#if o.pathMode === "custom"}
      <div class="path-row">
        <input type="text" class="path-input" aria-label="Chemin du dossier de destination"
          value={o.customPath} placeholder="Chemin complet du dossier…"
          oninput={(e) => extraction.setCustomPath((e.target as HTMLInputElement).value)} />
        <button type="button" class="browse-btn" aria-label="Parcourir" onclick={browse}>
          <FolderOpen class="w-3.5 h-3.5" />
        </button>
      </div>
    {/if}
  </div>

  <div class="field">
    <span class="field-label" id="ex-exists">Si le fichier existe déjà</span>
    <div class="seg seg3" role="radiogroup" aria-labelledby="ex-exists">
      {#each POLICIES as p}
        <button type="button" role="radio" aria-checked={local.existsPolicy === p.val}
          class="seg-btn" class:seg-btn--active={local.existsPolicy === p.val}
          class:seg-btn--warn={p.val === "overwrite" && local.existsPolicy === "overwrite"}
          onclick={() => extraction.setLocal("existsPolicy", p.val)}>{p.label}</button>
      {/each}
    </div>
  </div>

  <div class="checks">
    <label class="check">
      <input type="checkbox" checked={local.includeUnd}
        onchange={(e) => extraction.setLocal("includeUnd", (e.target as HTMLInputElement).checked)} />
      <span>Inclure les pistes de langue indéfinie (<code>und</code>)</span>
    </label>
    <label class="check">
      <input type="checkbox" checked={local.includeTitle}
        onchange={(e) => extraction.setLocal("includeTitle", (e.target as HTMLInputElement).checked)} />
      <span>Ajouter le titre de la piste au nom</span>
    </label>
    <label class="check">
      <input type="checkbox" checked={local.imageMode === "copy"}
        onchange={(e) => extraction.setLocal("imageMode", (e.target as HTMLInputElement).checked ? "copy" : "skip")} />
      <span>Copier les sous-titres image PGS en <code>.sup</code></span>
    </label>
  </div>
</fieldset>

<style>
  .opts { border: 0; margin: 0; padding: 0; min-width: 0; display: flex; flex-direction: column; gap: 12px; }
  .opts:disabled { opacity: 0.6; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
  .field-label { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext); }
  .seg { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; }
  .seg3 { grid-template-columns: repeat(3, 1fr); }
  .seg-btn {
    padding: 7px 6px; border-radius: var(--radius-sm); border: 1px solid var(--color-border);
    background: var(--color-surface); font-size: var(--fs-xs); font-weight: 600;
    color: var(--color-subtext); cursor: pointer; text-align: center; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    transition: border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1)), color calc(0.12s * var(--motion-scale, 1));
  }
  .seg-btn:hover { border-color: var(--color-subtext2); color: var(--color-text); }
  .seg-btn--active { border-color: var(--color-accent); background: color-mix(in srgb, var(--color-accent) 10%, var(--color-surface)); color: var(--color-accent); }
  .seg-btn--warn { border-color: var(--color-warning); background: color-mix(in srgb, var(--color-warning) 12%, var(--color-surface)); color: var(--color-warning); }
  .seg-btn:focus-visible, .browse-btn:focus-visible, .path-input:focus-visible, .check input:focus-visible {
    outline: 2px solid var(--color-accent); outline-offset: 2px;
  }
  .path-row { display: flex; gap: 6px; }
  .path-input {
    flex: 1; min-width: 0; padding: 7px 9px; border-radius: var(--radius-sm);
    border: 1px solid var(--color-border); background: var(--color-surface);
    color: var(--color-text); font-size: var(--fs-xs);
  }
  .browse-btn {
    display: grid; place-items: center; width: 32px; border-radius: var(--radius-sm);
    border: 1px solid var(--color-border); background: var(--color-surface); color: var(--color-subtext); cursor: pointer;
  }
  .browse-btn:hover { color: var(--color-text); border-color: var(--color-subtext2); }
  .checks { display: flex; flex-direction: column; gap: 6px; }
  .check { display: flex; align-items: center; gap: 8px; font-size: var(--fs-xs); color: var(--color-subtext); cursor: pointer; }
  .check code { font-family: var(--font-mono), monospace; color: var(--color-text); }
</style>
