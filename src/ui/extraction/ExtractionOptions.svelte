<!--
  ExtractionOptions — ligne « Sortie » du panneau d'extraction : un résumé des réglages (« SRT · nom nettoyé · dossier
  source ») et « Modifier », qui ouvre les réglages dans un volet (Flyout). Format / nommage / dossier sont les mêmes
  réglages que Encodage › Préréglages d'encodage › Sous-titres. Verrouillé (`disabled`) pendant une extraction.
-->
<script lang="ts">
  import { Button, Field, Flyout, Segmented, Select, Switch } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";
  import { FolderOpen } from "@lucide/svelte";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import type { ExistsPolicy } from "#lib/stores/extraction/extraction.types";
  import { fileName } from "#lib/stores/extraction/extractionModel";

  let { disabled = false }: { disabled?: boolean } = $props();

  const o = $derived(extraction.options);
  const local = $derived(extraction.local);
  let open = $state(false);

  const POLICIES: { val: ExistsPolicy; label: string }[] = [
    { val: "skip", label: "Ignorer" },
    { val: "number", label: "Numéroter" },
    { val: "overwrite", label: "Écraser" },
  ];

  /** Résumé lisible des réglages qui changent le résultat (les autres restent dans le volet). */
  const summary = $derived.by(() => {
    const dir = o.pathMode === "source" ? "dossier source"
      : o.pathMode === "downloads" ? "Téléchargements"
      : o.customPath ? fileName(o.customPath.replace(/[\\/]+$/, "")) || o.customPath : "dossier à choisir";
    const parts = [o.format.toUpperCase(), o.naming === "cleaned" ? "nom nettoyé" : "nom source", dir];
    if (local.existsPolicy === "number") parts.push("numéroter si existe");
    if (local.existsPolicy === "overwrite") parts.push("écraser si existe");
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

<div class="out" class:out--off={disabled}>
  <span class="out-lbl">Sortie</span>
  <span class="out-sum" title={o.pathMode === "custom" ? o.customPath : summary}>{summary}</span>
  <Flyout label="Réglages de sortie" bind:open variant="ghost" placement="bottom-end" width={320} {disabled} triggerClass="out-edit">
    {#snippet trigger()}Modifier{/snippet}

    <div class="opts">
      <div class="row">
        <span class="row-lbl">Format</span>
        <Segmented label="Format" value={o.format} onchange={(v) => extraction.setFormat(v)}
          options={[{ id: "srt", label: "SRT" }, { id: "ass", label: "ASS" }]} />
      </div>
      <div class="row">
        <span class="row-lbl">Nom</span>
        <Segmented label="Nommage" value={o.naming} onchange={(v) => extraction.setNaming(v)}
          options={[{ id: "source", label: "Source" }, { id: "cleaned", label: "Nettoyé" }]} />
      </div>
      <div class="row">
        <span class="row-lbl">Dossier</span>
        <Select size="sm" class="row-select" aria-label="Dossier de destination" value={o.pathMode} onchange={(v) => extraction.setPathMode(v)}
          options={fromSegments([{ id: "source", label: "Source" }, { id: "downloads", label: "Téléchargements" }, { id: "custom", label: "Personnalisé" }] as const)} />
      </div>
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
      <div class="row">
        <span class="row-lbl">Si le fichier existe</span>
        <Select size="sm" class="row-select" aria-label="Si le fichier existe déjà" value={local.existsPolicy} onchange={(v) => extraction.setLocal("existsPolicy", v)}
          options={fromSegments(POLICIES.map((p) => ({ id: p.val, label: p.label })))} />
      </div>

      <div class="sep" role="separator"></div>

      <div class="row">
        <span class="row-lbl">Pistes de langue indéfinie (<code>und</code>)</span>
        <Switch label="Inclure les pistes de langue indéfinie" checked={local.includeUnd} onchange={(v) => extraction.setLocal("includeUnd", v)} />
      </div>
      <div class="row">
        <span class="row-lbl">Titre de la piste dans le nom</span>
        <Switch label="Ajouter le titre de la piste au nom" checked={local.includeTitle} onchange={(v) => extraction.setLocal("includeTitle", v)} />
      </div>
      <div class="row">
        <span class="row-lbl">Copier les PGS en <code>.sup</code></span>
        <Switch label="Copier les sous-titres image PGS en .sup" checked={local.imageMode === "copy"} onchange={(v) => extraction.setLocal("imageMode", v ? "copy" : "skip")} />
      </div>
    </div>
  </Flyout>
</div>

<style>
  /* Ligne « Sortie » : libellé discret, résumé, action à droite ; filet en bas comme les lignes de pistes. */
  .out { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-lg); padding: 0 var(--sp-3) 0 var(--sp-5); border-bottom: 1px solid var(--color-border); font-size: var(--fs-xs); }
  .out-lbl { flex: none; color: var(--color-subtext2); }
  .out-sum { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); }
  .out--off .out-sum { color: var(--color-subtext); }
  .out :global(.btn.out-edit) { flex: none; font-weight: 400; font-size: var(--fs-xs); }

  /* Volet : lignes libellé / contrôle (grammaire Paramètres Windows), sans boîte. */
  .opts { display: flex; flex-direction: column; gap: var(--sp-3); }
  .row { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); min-height: var(--ctl-h-md); }
  .row-lbl { min-width: 0; font-size: var(--fs-sm); color: var(--color-text); }
  .row-lbl code { font-family: var(--font-mono), monospace; font-size: var(--fs-xs); color: var(--color-subtext); }
  .row :global(.row-select) { width: calc(var(--ctl-h-md) * 5); flex: none; }
  .path-row { display: flex; gap: var(--sp-3); }
  .path-row :global(.btn.browse-btn) { width: var(--ctl-h-md); padding: 0; flex-shrink: 0; }
  .sep { height: 1px; margin: var(--sp-2) 0; background: var(--row-line); }
</style>
