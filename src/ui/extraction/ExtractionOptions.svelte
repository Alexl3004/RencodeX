<!--
  ExtractionOptions — réglages de sortie de la fenêtre d'extraction (colonne de droite) : dossier, format, nom (avec un exemple réel), « si le fichier
  existe », puis quatre cases. Format / nom / dossier sont les mêmes réglages que Encodage › Préréglages d'encodage ›
  Sous-titres. Le chemin n'apparaît que pour « un autre dossier ».
-->
<script lang="ts">
  import { Button, Field, Segmented, Select } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import type { ExistsPolicy } from "#lib/stores/extraction/extraction.types";

  let { example = "" }: {
    /** Nom du premier fichier qui sera écrit. */
    example?: string;
  } = $props();

  const o = $derived(extraction.options);
  const local = $derived(extraction.local);
  const selected = $derived(extraction.counts.selected);
  const custom = $derived(o.pathMode === "custom");
  const uid = $props.id();

  const DIRS = fromSegments([{ id: "source", label: "À côté de chaque vidéo" }, { id: "downloads", label: "Dans Téléchargements" }, { id: "custom", label: "Dans un autre dossier" }] as const);
  const NAMES = fromSegments([{ id: "source", label: "Le même que la vidéo" }, { id: "cleaned", label: "Titre et épisode seulement" }] as const);
  const EXISTS = fromSegments<ExistsPolicy>([{ id: "skip", label: "Le laisser tel quel" }, { id: "number", label: "En créer un second, numéroté" }, { id: "overwrite", label: "Le remplacer" }]);

  const checks = $derived([
    { label: "Ajouter le titre de la piste au nom", help: "Utile pour distinguer deux pistes de même langue.", on: local.includeTitle, off: false, set: (v: boolean) => extraction.setLocal("includeTitle", v) },
    { label: "Cocher aussi les langues inconnues", help: "Pistes sans langue indiquée.", on: local.includeUnd, off: false, set: (v: boolean) => extraction.setLocal("includeUnd", v) },
    { label: "Garder les sous-titres image", help: "PGS copiés en .sup, sans conversion en texte.", on: local.imageMode === "copy", off: false, set: (v: boolean) => extraction.setLocal("imageMode", v ? "copy" : "skip") },
    { label: "Tout réunir dans un fichier .zip", help: selected > 1 ? `Les ${selected} sous-titres dans une seule archive.` : "À partir de deux sous-titres.", on: local.zip, off: selected < 2, set: (v: boolean) => extraction.setLocal("zip", v) },
  ]);

  async function browse() {
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const picked = await dialog.open({ directory: true });
      if (picked && typeof picked === "string") extraction.setCustomPath(picked);
    } catch (e) {
      console.error("Plugin dialog non disponible", e);
    }
  }
</script>

<div class="xo" role="group" aria-labelledby="{uid}-t">
  <h3 id="{uid}-t">Réglages de sortie</h3>
  <div class="f">
    <span class="lbl" id="{uid}-dir">Enregistrer</span>
    <Select aria-labelledby="{uid}-dir" value={o.pathMode} onchange={(v) => extraction.setPathMode(v)} options={DIRS} />
    {#if custom}
      <div class="under path">
        <Field mono aria-label="Chemin de l'autre dossier" value={o.customPath} placeholder="Chemin du dossier"
          oninput={(e) => extraction.setCustomPath((e.target as HTMLInputElement).value)} />
        <Button variant="secondary" onclick={browse}>Parcourir…</Button>
      </div>
    {/if}
  </div>
  <div class="f">
    <span class="lbl">Format</span>
    <Segmented fill label="Format" value={o.format} onchange={(v) => extraction.setFormat(v)} options={[{ id: "srt", label: "SRT" }, { id: "ass", label: "ASS" }]} />
    <span class="under help">{o.format === "srt" ? "Texte simple, lu partout. Styles ASS perdus." : "Garde les styles et les positions."}</span>
  </div>
  <div class="f">
    <span class="lbl" id="{uid}-name">Nom</span>
    <Select aria-labelledby="{uid}-name" value={o.naming} onchange={(v) => extraction.setNaming(v)} options={NAMES} />
    <span class="under help example" title={example}>{#if example}Exemple : <b>{example}</b>{:else}Cochez un sous-titre pour voir son nom.{/if}</span>
  </div>
  <div class="f">
    <span class="lbl" id="{uid}-exists">S'il existe</span>
    <Select aria-labelledby="{uid}-exists" value={local.existsPolicy} onchange={(v) => extraction.setLocal("existsPolicy", v)} options={EXISTS} />
  </div>

  <div class="checks">
    {#each checks as c (c.label)}
      <label class={["check", c.off && "check--off"]}>
        <input type="checkbox" checked={c.on} disabled={c.off} onchange={(e) => c.set(e.currentTarget.checked)} />
        <span>{c.label}</span>
        <span class="help">{c.help}</span>
      </label>
    {/each}
  </div>
</div>

<style>
  .xo { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-4); min-width: 0; font-size: var(--fs-sm); line-height: 18px; }
  h3 { margin: 0; font-size: var(--fs-body); font-weight: 600; color: var(--color-text); }
  .f { display: grid; grid-template-columns: 5rem minmax(0, 1fr); gap: var(--sp-2) var(--sp-4); align-items: center; }
  .lbl { color: var(--color-subtext); }
  .under { grid-column: 2; }
  .path { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--sp-4); }
  .help { font-size: var(--fs-xs); line-height: 17px; color: var(--color-subtext); }
  /* Deux lignes réservées : un nom long ne déplace pas les réglages du dessous. */
  .example { height: 34px; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
  .example b { font-weight: 400; color: var(--color-text); }
  .checks { display: grid; gap: var(--sp-3); padding-top: var(--sp-4); border-top: 1px solid var(--color-border); }
  .check { display: grid; grid-template-columns: 16px minmax(0, 1fr); column-gap: var(--sp-4); }
  .check .help { grid-column: 2; }
  .check--off { color: var(--color-subtext); }
</style>
