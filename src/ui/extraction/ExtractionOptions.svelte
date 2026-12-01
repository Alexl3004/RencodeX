<!--
  ExtractionOptions — section « Sortie » du panneau d'extraction (maquette L3-12) : dossier, format, nom, « si le
  fichier existe », puis trois cases. Format / nommage / dossier sont les mêmes réglages que Encodage › Préréglages
  d'encodage › Sous-titres. Verrouillé (`disabled`) pendant une extraction.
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
  /** Extraction multiple : l'option .zip n'a de sens qu'à partir de deux pistes. */
  const multi = $derived(extraction.counts.selected > 1);

  const POLICIES: { val: ExistsPolicy; label: string }[] = [
    { val: "skip", label: "Ignorer" },
    { val: "number", label: "Numéroter" },
    { val: "overwrite", label: "Écraser" },
  ];

  /** Pendant l'extraction (maquette L3-13) : une ligne de résumé à la place des réglages. */
  const summary = $derived.by(() => {
    const dir = o.pathMode === "source" ? "à côté de chaque source"
      : o.pathMode === "downloads" ? "Téléchargements"
      : o.customPath || "dossier à choisir";
    const parts = [dir, o.format.toUpperCase(), o.naming === "cleaned" ? "Nettoyé" : "Source"];
    if (local.zip && multi) parts.push(".zip");
    return parts.join(" · ");
  });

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

<!-- Maquette L3-12 : réglages de sortie affichés en ligne (section « Sortie »), cases à cocher en bas. -->
{#if disabled}
<p class="out-sum" title={summary}>Sortie : {summary}</p>
{:else}
<fieldset class="out" aria-label="Réglages de sortie">
  <h3 class="out-h">Sortie</h3>
  <div class="row">
    <span class="row-lbl">Dossier</span>
    <Select size="md" class="row-select" aria-label="Dossier de destination" value={o.pathMode} onchange={(v) => extraction.setPathMode(v)}
      options={fromSegments([{ id: "source", label: "Source" }, { id: "downloads", label: "Téléchargements" }, { id: "custom", label: "Personnalisé" }] as const)} />
  </div>
  {#if o.pathMode === "custom"}
    <div class="path-row">
      <Field mono class="flex-1 min-w-0" aria-label="Chemin du dossier de destination" value={o.customPath} placeholder="Chemin complet du dossier…"
        oninput={(e) => extraction.setCustomPath((e.target as HTMLInputElement).value)} />
      <Button variant="secondary" class="browse-btn" aria-label="Parcourir" title="Parcourir" onclick={browse}><FolderOpen class="ico" aria-hidden="true" /></Button>
    </div>
  {/if}
  <div class="row">
    <span class="row-lbl">Format</span>
    <Segmented label="Format" value={o.format} onchange={(v) => extraction.setFormat(v)}
      options={[{ id: "srt", label: "SRT" }, { id: "ass", label: "ASS" }]} />
  </div>
  <div class="row">
    <span class="row-lbl">Nom</span>
    <Select size="md" class="row-select" aria-label="Nommage" value={o.naming} onchange={(v) => extraction.setNaming(v)}
      options={fromSegments([{ id: "cleaned", label: "Nettoyé" }, { id: "source", label: "Source" }] as const)} />
  </div>
  <div class="row">
    <span class="row-lbl">Si le fichier existe</span>
    <Select size="md" class="row-select" aria-label="Si le fichier existe déjà" value={local.existsPolicy} onchange={(v) => extraction.setLocal("existsPolicy", v)}
      options={fromSegments(POLICIES.map((p) => ({ id: p.val, label: p.label })))} />
  </div>
  <label class="chk"><input type="checkbox" checked={local.includeTitle} onchange={(e) => extraction.setLocal("includeTitle", e.currentTarget.checked)} />Titre de la piste dans le nom</label>
  <label class="chk"><input type="checkbox" checked={local.includeUnd} onchange={(e) => extraction.setLocal("includeUnd", e.currentTarget.checked)} />Pistes de langue indéfinie (und)</label>
  <label class="chk"><input type="checkbox" checked={local.imageMode === "copy"} onchange={(e) => extraction.setLocal("imageMode", e.currentTarget.checked ? "copy" : "skip")} />Copier les PGS en .sup</label>
  {#if multi}
    <label class="chk"><input type="checkbox" checked={local.zip} onchange={(e) => extraction.setLocal("zip", e.currentTarget.checked)} />Regrouper les {extraction.counts.selected} fichiers dans un .zip</label>
  {/if}
</fieldset>
{/if}

<style>
  .out { display: flex; flex-direction: column; gap: var(--sp-3); margin: 0; min-width: 0; padding: var(--sp-5) var(--sp-5) var(--sp-5); border: 0; border-bottom: 1px solid var(--color-border); }
  .out-sum { margin: 0; padding: var(--sp-5) var(--sp-5) var(--sp-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); }
  .out-h { margin: 0 0 var(--sp-1); font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .row { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); min-height: var(--ctl-h-md); }
  .row-lbl { min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .row :global(.row-select) { flex: 0 1 19rem; min-width: 0; }
  .path-row { display: flex; gap: var(--sp-3); }
  .path-row :global(.btn.browse-btn) { width: var(--ctl-h-md); padding: 0; flex-shrink: 0; }
  .chk { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-sm); font-size: var(--fs-body-lg); color: var(--color-text); }
  .chk:first-of-type { margin-top: var(--sp-3); }
</style>
