<!--
  InspectorIdle — inspecteur sans cible (aucun fichier sélectionné) : au lieu d'un message isolé, les réglages qui
  s'appliqueront aux fichiers (préréglage, dossier de sortie, détection TMDB, OpenSubtitles), chacun avec un raccourci
  vers son réglage. Même grammaire que les onglets (ConfigSection / ConfigRow). Lecture seule : aucune règle métier,
  seulement des libellés tirés des stores existants.
-->
<script lang="ts">
  import { Settings2 } from "@lucide/svelte";
  import { Button } from "#components/base";
  import ConfigSection from "./ConfigSection.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
  import { openSubtitlesSettings as osSettings } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { buildPresetMenuItems, presetButtonLabel } from "#lib/stores/app/presetsMenuModel";

  // Même libellé que le bouton de préréglage de la barre d'état (« Équilibré », ou « Règles · sinon Équilibré »).
  const presetText = $derived.by(() => {
    const all = encoder.allEncodePresets();
    const items = buildPresetMenuItems(all, encoder.activePresetId, null);
    const fallback = encoder.autoFallbackPresetId ? (all.find((p) => p.id === encoder.autoFallbackPresetId)?.label ?? null) : null;
    return presetButtonLabel(encoder.assignMode, items, fallback);
  });
  const tmdbText = $derived(
    detectionSettings.active ? "Activée" : detectionSettings.hasKey ? "Désactivée" : "Clé API manquante",
  );
  const osText = $derived(osSettings.enabled ? (osSettings.configured ? "Activé" : "À configurer") : "Désactivé");
  const hint = $derived(
    encoder.files.length === 0
      ? "Ajoutez des vidéos : ces réglages s'appliqueront à chacune."
      : "Sélectionnez un fichier de la file pour voir ses pistes, son nom de sortie et ses réglages.",
  );
</script>

{#snippet edit(id: "encoding-presets" | "settings-paths" | "settings-detection" | "settings-opensubtitles", label: string)}
  <Button size="sm" variant="ghost" title={label} onclick={() => void windows.open({ id })}>
    <Settings2 class="ico" aria-hidden="true" /> Modifier
  </Button>
{/snippet}
{#snippet editEncoding()}{@render edit("encoding-presets", "Ouvrir la bibliothèque des préréglages")}{/snippet}
{#snippet editOutput()}{@render edit("settings-paths", "Ouvrir Fichier › Dossiers et chemins")}{/snippet}
{#snippet editDetection()}{@render edit("settings-detection", "Ouvrir Paramètres › Détection")}{/snippet}

<div class="idle" role="status">
  <p class="idle-hint">{hint}</p>

  <ConfigSection title="Encodage" actions={editEncoding} flush>
    <ConfigRow label="Préréglage" value={presetText} />
  </ConfigSection>

  <ConfigSection title="Sortie" actions={editOutput} flush>
    <ConfigRow label="Dossier">
      <span class="idle-path select-text" title={encoder.outputDir}>{encoder.outputDir || "Non défini"}</span>
    </ConfigRow>
  </ConfigSection>

  <ConfigSection title="Détection" actions={editDetection} flush>
    <ConfigRow label="TMDB" value={tmdbText} muted={!detectionSettings.active} />
    <ConfigRow label="OpenSubtitles" value={osText} muted={!(osSettings.enabled && osSettings.configured)} />
  </ConfigSection>
</div>

<style>
  .idle { display: flex; flex-direction: column; }
  .idle-hint {
    margin: 0; padding: var(--sp-5) var(--sp-5) var(--sp-4); border-bottom: 1px solid var(--color-border);
    font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext);
  }
  .idle-path { display: block; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; color: var(--color-text); }
</style>
