<!--
  ExtractionOptions — réglages de sortie du panneau d'extraction : dossier, format, nom (avec un exemple réel), « si le fichier
  existe », puis quatre cases. Format / nom / dossier sont les mêmes réglages que Encodage › Préréglages d'encodage ›
  Sous-titres. Tous les champs restent en place, grisés quand ils ne servent pas. Verrouillé pendant une extraction.
-->
<script lang="ts">
  import { Button, Field, Segmented, Select } from "#components/base";
  import { fromSegments } from "#lib/ui/selectModel";
  import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
  import type { ExistsPolicy } from "#lib/stores/extraction/extraction.types";

  let { disabled = false, example = "" }: {
    disabled?: boolean;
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

<fieldset class="xo" {disabled} aria-label="Réglages de sortie">
  <div class="f">
    <span class="lbl" id="{uid}-dir">Enregistrer</span>
    <div class="ctl">
      <Select {disabled} aria-labelledby="{uid}-dir" value={o.pathMode} onchange={(v) => extraction.setPathMode(v)} options={DIRS} />
      <div class="path">
        <Field mono disabled={!custom} aria-label="Chemin de l'autre dossier" value={o.customPath} placeholder="Chemin du dossier"
          oninput={(e) => extraction.setCustomPath((e.target as HTMLInputElement).value)} />
        <Button variant="secondary" disabled={!custom || disabled} onclick={browse}>Parcourir…</Button>
      </div>
    </div>
  </div>

  <div class="f">
    <span class="lbl">Format</span>
    <div class="ctl">
      <Segmented fill {disabled} label="Format" value={o.format} onchange={(v) => extraction.setFormat(v)} options={[{ id: "srt", label: "SRT" }, { id: "ass", label: "ASS" }]} />
      <span class="help help--two">{o.format === "srt" ? "Texte simple, lu partout. Les styles ASS sont perdus." : "Garde les styles et les positions."}</span>
    </div>
  </div>

  <div class="f">
    <span class="lbl" id="{uid}-name">Nom</span>
    <div class="ctl">
      <Select {disabled} aria-labelledby="{uid}-name" value={o.naming} onchange={(v) => extraction.setNaming(v)} options={NAMES} />
      <div class="example"><span class="help">Exemple</span><span class="example-n" title={example}>{example || "Cochez un sous-titre pour voir son nom."}</span></div>
    </div>
  </div>

  <div class="f">
    <span class="lbl" id="{uid}-exists">Si le fichier existe</span>
    <div class="ctl"><Select {disabled} aria-labelledby="{uid}-exists" value={local.existsPolicy} onchange={(v) => extraction.setLocal("existsPolicy", v)} options={EXISTS} /></div>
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
</fieldset>

<style>
  .xo { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-5); min-width: 0; margin: 0; padding: var(--sp-6); border: 0; font-size: var(--fs-sm); line-height: 18px; }
  .f { display: grid; grid-template-columns: 7rem minmax(0, 1fr); column-gap: var(--sp-6); align-items: start; }
  .lbl { padding-top: calc((var(--ctl-h-md) - 18px) / 2); color: var(--color-text); }
  .ctl { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-3); }
  .path { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--sp-4); }
  .help { font-size: var(--fs-xs); line-height: 17px; color: var(--color-subtext); }
  /* Deux lignes réservées : le texte change avec le format, pas la hauteur. */
  .help--two { min-height: 34px; }
  .example { display: grid; min-height: 71px; align-content: start; padding: var(--sp-4) var(--sp-5); background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-ctl); }
  .example-n { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
  .checks { display: grid; gap: var(--sp-5); padding-top: var(--sp-5); border-top: 1px solid var(--color-border); }
  .check { display: grid; grid-template-columns: 16px minmax(0, 1fr); column-gap: var(--sp-4); }
  .check .help { grid-column: 2; }
  .check--off { color: var(--color-subtext); }
</style>
