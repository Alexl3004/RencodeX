<!--
  InspectorIdle — inspecteur sans cible (aucun fichier sélectionné), maquette L1-01 : un titre, une phrase, puis quatre
  lignes « libellé · valeur + détail · lien » (Préréglage, Sortie, Détection, Sous-titres), chacune vers son réglage.
  Lecture seule : aucune règle métier, seulement des libellés tirés des stores existants.
-->
<script lang="ts">
  import { Button } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
  import { openSubtitlesSettings as osSettings } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { buildPresetMenuItems, presetButtonLabel } from "#lib/stores/app/presetsMenuModel";
  import { presetCodecBadge, presetSummary } from "#lib/stores/encoding/filePreset";

  type WinId = "encoding-presets" | "settings-paths" | "settings-detection" | "settings-opensubtitles";

  // Même libellé que le bouton de préréglage de la barre d'état (« Équilibré », ou « Règles · sinon Équilibré »).
  const presetText = $derived.by(() => {
    const all = encoder.allEncodePresets();
    const items = buildPresetMenuItems(all, encoder.activePresetId, null);
    const fallback = encoder.autoFallbackPresetId ? (all.find((p) => p.id === encoder.autoFallbackPresetId)?.label ?? null) : null;
    return presetButtonLabel(encoder.assignMode, items, fallback);
  });
  // Détail technique du préréglage appliqué par défaut : « H.265 NVENC · CQ 22 · P6 », ou « Copie vidéo ».
  const presetDetail = $derived.by(() => {
    const all = encoder.allEncodePresets();
    const id = encoder.assignMode === "rules" ? (encoder.autoFallbackPresetId ?? encoder.activePresetId) : encoder.activePresetId;
    const p = all.find((x) => x.id === id);
    if (!p) return "";
    const codec = presetCodecBadge(p);
    return codec ? `${codec} NVENC · ${presetSummary(p)}` : presetSummary(p);
  });
  const EXISTS: Record<string, string> = { skip: "ignorer", overwrite: "écraser", number: "numéroter" };
  const existsText = $derived(`Si le fichier existe : ${EXISTS[String(encoder.onOutputExists)] ?? String(encoder.onOutputExists)}`);

  const tmdb = $derived(
    detectionSettings.active
      ? { value: "TMDB · active", detail: "Titre, saison et épisode reconnus" }
      : detectionSettings.hasKey
        ? { value: "TMDB · désactivée", detail: "Type déduit du nom et des pistes" }
        : { value: "TMDB · clé API manquante", detail: "Type déduit du nom et des pistes" },
  );
  const os = $derived.by(() => {
    if (!osSettings.enabled) return { value: "OpenSubtitles · désactivé", detail: "Aucune recherche de sous-titres" };
    if (!osSettings.configured) return { value: "OpenSubtitles · à configurer", detail: "Identifiants et clé API à renseigner" };
    const q = osSettings.quota?.remaining;
    return { value: "OpenSubtitles · connecté", detail: typeof q === "number" ? `Quota : ${q} téléchargement${q > 1 ? "s" : ""} restant${q > 1 ? "s" : ""}` : "Quota non vérifié" };
  });
  const hint = $derived(
    encoder.files.length === 0
      ? "Ces réglages s'appliqueront aux fichiers ajoutés."
      : "Sélectionnez un fichier pour voir ses pistes, son nom de sortie et ses réglages.",
  );
</script>

{#snippet link(id: WinId, label: string, title: string)}
  <Button size="sm" variant="ghost" class="idle-link" {title} onclick={() => void windows.open({ id })}>{label}</Button>
{/snippet}

<div class="idle" role="status">
  <p class="idle-title">Aucun fichier sélectionné</p>
  <p class="idle-hint">{hint}</p>

  <dl class="idle-rows">
    <div class="idle-row">
      <dt>Préréglage</dt>
      <dd><span class="idle-v">{presetText}</span>{#if presetDetail}<span class="idle-d">{presetDetail}</span>{/if}</dd>
      {@render link("encoding-presets", "Modifier", "Ouvrir la bibliothèque des préréglages")}
    </div>
    <div class="idle-row">
      <dt>Sortie</dt>
      <dd>
        <span class="idle-v idle-path select-text" title={encoder.outputDir}>{encoder.outputDir || "Non défini"}</span>
        <span class="idle-d">{existsText}</span>
      </dd>
      {@render link("settings-paths", "Modifier", "Ouvrir Encodage › Sortie")}
    </div>
    <div class="idle-row">
      <dt>Détection</dt>
      <dd><span class="idle-v">{tmdb.value}</span><span class="idle-d">{tmdb.detail}</span></dd>
      {@render link("settings-detection", "Réglages", "Ouvrir Paramètres › Détection")}
    </div>
    <div class="idle-row">
      <dt>Sous-titres</dt>
      <dd><span class="idle-v">{os.value}</span><span class="idle-d">{os.detail}</span></dd>
      {@render link("settings-opensubtitles", "Réglages", "Ouvrir Paramètres › OpenSubtitles")}
    </div>
  </dl>
</div>

<style>
  .idle { display: flex; flex-direction: column; padding: var(--sp-5) var(--sp-5); }
  .idle-title { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); }
  .idle-hint { margin: 2px 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .idle-rows { margin: var(--sp-6) 0 0; display: flex; flex-direction: column; gap: var(--sp-5); }
  .idle-row { display: grid; grid-template-columns: 6rem minmax(0, 1fr) auto; align-items: start; column-gap: var(--sp-4); }
  .idle-row dt { font-size: var(--fs-xs); line-height: 18px; color: var(--color-subtext); }
  .idle-row dd { margin: 0; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
  .idle-v { font-size: var(--fs-xs); line-height: 18px; color: var(--color-text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .idle-d { font-size: var(--fs-xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .idle-path { direction: rtl; text-align: left; }
  /* Lien texte aligné sur la première ligne de la valeur (pas un bouton plein). */
  .idle-row :global(.btn.idle-link) {
    height: 18px; min-height: 0; padding: 0; background-color: transparent;
    font-size: var(--fs-xs); font-weight: 400; color: var(--color-text);
  }
  .idle-row :global(.btn.idle-link:hover) { color: var(--color-accent); text-decoration: underline; text-underline-offset: 2px; }
</style>
