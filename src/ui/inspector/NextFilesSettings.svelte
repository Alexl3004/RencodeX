<!--
  NextFilesSettings — quatre lignes « libellé · valeur + détail · Modifier » (Préréglage, Sortie, Détection, Sous-titres),
  chacune vers son réglage. Ce qui s'appliquera aux prochains fichiers ajoutés.
  Posé dans l'inspecteur sans cible (InspectorIdle) et, file vide, sous les dossiers récents (EmptyState), où l'inspecteur
  est masqué. Lecture seule : aucune règle métier, seulement des libellés tirés des stores existants.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
  import { openSubtitlesSettings as osSettings } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { buildPresetMenuItems, presetButtonLabel } from "#lib/stores/app/presetsMenuModel";
  import { presetCodecBadge } from "#lib/stores/encoding/filePreset";
  import { crfEffect } from "#lib/stores/encoding/crfScale";

  type WinId = "encoding-presets" | "settings-paths" | "settings-detection" | "settings-opensubtitles";

  // Même libellé que le bouton de préréglage de la barre d'état (« Équilibré », ou « Règles · sinon Équilibré »).
  const presetText = $derived.by(() => {
    const all = encoder.allEncodePresets();
    const items = buildPresetMenuItems(all, encoder.activePresetId, null);
    const fallback = encoder.autoFallbackPresetId ? (all.find((p) => p.id === encoder.autoFallbackPresetId)?.label ?? null) : null;
    return presetButtonLabel(encoder.assignMode, items, fallback);
  });
  // Détail technique du préréglage appliqué par défaut : « Très haute qualité · H.265, CQ 22, P6 », ou « Copie vidéo ».
  const presetDetail = $derived.by(() => {
    const all = encoder.allEncodePresets();
    const id = encoder.assignMode === "rules" ? (encoder.autoFallbackPresetId ?? encoder.activePresetId) : encoder.activePresetId;
    const p = all.find((x) => x.id === id);
    if (!p) return "";
    const codec = presetCodecBadge(p);
    return codec ? `${crfEffect(p.crf, p.videoCodec)} · ${codec}, CQ ${p.crf}, ${p.preset.toUpperCase()}` : "Vidéo copiée telle quelle, sans perte";
  });
  const EXISTS: Record<string, string> = { skip: "ignorer", overwrite: "écraser", number: "numéroter" };
  const existsText = $derived(`Si le fichier existe : ${EXISTS[String(encoder.onOutputExists)] ?? String(encoder.onOutputExists)}`);

  const tmdb = $derived(
    detectionSettings.active
      ? { value: "TMDB · active", detail: "Titre, saison et épisode reconnus" }
      : detectionSettings.hasKey
        ? { value: "TMDB · désactivée", detail: "Type déduit du nom et des pistes" }
        : { value: "En ligne (TMDB) · non configurée, facultatif", detail: "Type déduit du nom et des pistes" },
  );
  const os = $derived.by(() => {
    if (!osSettings.enabled) return { value: "OpenSubtitles · désactivé, facultatif", detail: "Aucune recherche de sous-titres en ligne" };
    if (!osSettings.configured) return { value: "OpenSubtitles · à configurer", detail: "Identifiants et clé API à renseigner" };
    const q = osSettings.quota?.remaining;
    return { value: "OpenSubtitles · connecté", detail: typeof q === "number" ? `Quota : ${q} téléchargement${q > 1 ? "s" : ""} restant${q > 1 ? "s" : ""}` : "Quota non vérifié" };
  });
</script>

{#snippet link(id: WinId, title: string)}
  <Button size="sm" variant="ghost" class="nfs-link" {title} onclick={() => void windows.open({ id })}>Modifier</Button>
{/snippet}

<dl class="nfs">
  <div class="nfs-row">
    <dt>Préréglage</dt>
    <dd><span class="nfs-v">{presetText}</span>{#if presetDetail}<span class="nfs-d">{presetDetail}</span>{/if}</dd>
    {@render link("encoding-presets", "Ouvrir la bibliothèque des préréglages")}
  </div>
  <div class="nfs-row">
    <dt>Sortie</dt>
    <dd>
      <span class="nfs-v nfs-path select-text" title={encoder.outputDir}>{encoder.outputDir || "Non défini"}</span>
      <span class="nfs-d">{existsText}</span>
    </dd>
    {@render link("settings-paths", "Ouvrir Encodage › Sortie")}
  </div>
  <div class="nfs-row">
    <dt>Détection</dt>
    <dd><span class="nfs-v">{tmdb.value}</span><span class="nfs-d">{tmdb.detail}</span></dd>
    {@render link("settings-detection", "Ouvrir Paramètres › Détection")}
  </div>
  <div class="nfs-row">
    <dt>Sous-titres</dt>
    <dd><span class="nfs-v">{os.value}</span><span class="nfs-d">{os.detail}</span></dd>
    {@render link("settings-opensubtitles", "Ouvrir Paramètres › OpenSubtitles")}
  </div>
</dl>

<style>
  .nfs { margin: 0; display: flex; flex-direction: column; gap: var(--sp-5); text-align: left; }
  .nfs-row { display: grid; grid-template-columns: 6rem minmax(0, 1fr) auto; align-items: start; column-gap: var(--sp-4); }
  .nfs-row dt { font-size: var(--fs-xs); line-height: 18px; color: var(--color-subtext); }
  .nfs-row dd { margin: 0; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .nfs-v { font-size: var(--fs-xs); line-height: 18px; color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nfs-d { font-size: var(--fs-xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .nfs-path { direction: rtl; text-align: left; }
  /* Lien texte aligné sur la première ligne de la valeur (pas un bouton plein). */
  .nfs-row :global(.btn.nfs-link) {
    height: 18px; min-height: 0; padding: 0; background-color: transparent;
    font-size: var(--fs-xs); font-weight: 400; color: var(--color-text);
  }
  .nfs-row :global(.btn.nfs-link:hover) { color: var(--color-accent); text-decoration: underline; text-underline-offset: 2px; }
</style>
