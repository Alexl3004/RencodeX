<!--
  ExtractionOptions — options de l'extraction (format, nommage, dossier,
  si le fichier existe, cases à cocher). Format/nommage/dossier sont les mêmes
  réglages que Encodage › Préréglages d'encodage › Sous-titres.
-->
<script lang="ts">
  import { Button, Field, Segmented, Select } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";
  import { FolderOpen } from "@lucide/svelte";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import type { ExistsPolicy } from "#lib/stores/extraction/extraction.types";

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
      <Segmented label="Format" value={o.format} onchange={(v) => extraction.setFormat(v)}
        options={[{ id: "srt", label: "SRT" }, { id: "ass", label: "ASS" }]} />
    </div>
    <div class="field">
      <span class="field-label" id="ex-naming">Nommage</span>
      <Segmented label="Nommage" value={o.naming} onchange={(v) => extraction.setNaming(v)}
        options={[{ id: "source", label: "Source" }, { id: "cleaned", label: "Nettoyé" }]} />
    </div>
  </div>

  <div class="field">
    <span class="field-label" id="ex-dir">Dossier de destination</span>
    <Select size="sm" class="w-full" aria-label="Dossier de destination" value={o.pathMode} onchange={(v) => extraction.setPathMode(v)}
      options={fromSegments([{ id: "source", label: "Source" }, { id: "downloads", label: "Téléchargements" }, { id: "custom", label: "Personnalisé" }] as const)} />
    {#if o.pathMode === "custom"}
      <div class="path-row">
        <Field mono class="flex-1 min-w-0"
          aria-label="Chemin du dossier de destination"
          value={o.customPath}
          placeholder="Chemin complet du dossier…"
          oninput={(e) => extraction.setCustomPath((e.target as HTMLInputElement).value)}
        />
        <Button variant="secondary" class="browse-btn" aria-label="Parcourir" title="Parcourir" onclick={browse}>
          <FolderOpen class="ico" aria-hidden="true" />
        </Button>
      </div>
    {/if}
  </div>

  <div class="field">
    <span class="field-label" id="ex-exists">Si le fichier existe déjà</span>
    <Select size="sm" class="w-full" aria-label="Si le fichier existe déjà" value={local.existsPolicy} onchange={(v) => extraction.setLocal("existsPolicy", v)}
      options={fromSegments(POLICIES.map((p) => ({ id: p.val, label: p.label })))} />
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
  .opts { border: 0; margin: 0; padding: 0; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-5); }
  .opts:disabled { opacity: 0.6; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
  .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: var(--sp-5); }
  .field { display: flex; flex-direction: column; gap: var(--sp-3); min-width: 0; align-items: flex-start; }
  .field-label { font-size: var(--fs-xs); color: var(--color-subtext); }
  .path-row { display: flex; gap: var(--sp-3); align-self: stretch; }
  .path-row :global(.btn.browse-btn) { width: var(--ctl-h-md); padding: 0; flex-shrink: 0; }
  .checks { display: flex; flex-direction: column; gap: var(--sp-3); }
  .check { display: flex; align-items: center; gap: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .check code { font-family: var(--font-mono), monospace; color: var(--color-text); }
</style>
