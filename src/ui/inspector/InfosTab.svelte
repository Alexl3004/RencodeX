<!--
  InfosTab — onglet « Infos » de l'inspecteur (lecture seule).
  Mono : une fiche (chemin, taille, durée, conteneur, vidéo, débit, type, préréglage effectif,
  avertissement cliquable → onglet Pistes filtré sur la piste vidéo).
  Multi : agrégat (taille / durée totales, codecs, types, préréglages, avertissements) puis liste
  compacte des fichiers. Aucune cible : rien (l'invite est dans l'en-tête de l'inspecteur).
  Toute la logique est dans $lib/inspector/infosModel (pure, testée).
-->
<script lang="ts">
  import { Check, Copy, TriangleAlert } from "@lucide/svelte";
  import { Badge, Button } from "$components/base";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { appearance } from "$lib/stores/appearance/appearance.svelte";
  import { inspector } from "$lib/stores/app/inspector.store.svelte";
  import { computeCopyAlert, NO_COPY_HINT } from "$lib/stores/files/copyHint";
  import { detectProfileKey, PROFILE_LABELS } from "$lib/stores/encoding/contentProfiles";
  import { filePresetCell } from "$lib/stores/encoding/filePreset";
  import { presetLabel } from "$lib/stores/encoding/progressView";
  import { mediaKindBadge } from "$lib/fileTable/rowSignals";
  import type { AppFile } from "$lib/stores/types";
  import {
    aggregateInfos, aggregateRows, copyWarningMessage, formatFileInfo, infosToPlainText,
    type FileInfoView, type InfoContext,
  } from "$lib/inspector/infosModel";

  let globalPresetLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Custom");

  function contextFor(file: AppFile): InfoContext {
    const settings = encoder.settingsFor(file.preset_id);
    const key = detectProfileKey(file);
    // Même avertissement que la bannière de FileInfoModal (« copie recommandée »), mêmes réglages.
    const alert = appearance.codecAlert.infoBanner
      ? computeCopyAlert(file, appearance.codecAlert, settings.videoCodec)
      : NO_COPY_HINT;
    const warn = alert.codec && alert.suggest && settings.videoMode !== "copy";
    return {
      kindBadge: mediaKindBadge(key).label,
      kindLabel: PROFILE_LABELS[key],
      presetLabel: filePresetCell(encoder.filePresetState(file), globalPresetLabel, null).text,
      warning: warn ? copyWarningMessage(alert.codec as string, settings.videoCodec) : null,
    };
  }

  let views = $derived.by<FileInfoView[]>(() => {
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    const out: FileInfoView[] = [];
    for (const p of inspector.targets) {
      const f = byPath.get(p);
      if (f) out.push(formatFileInfo(f, contextFor(f)));
    }
    return out;
  });

  let single = $derived(views.length === 1 ? views[0] : null);
  let agg = $derived(views.length > 1 ? aggregateInfos(views) : null);

  let copied = $state(false);
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  async function copyAll() {
    try {
      await navigator.clipboard.writeText(infosToPlainText(views));
      copied = true;
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => (copied = false), 1200);
    } catch {
      // presse-papiers indisponible — ignoré silencieusement (comme ailleurs dans l'app)
    }
  }
</script>

{#snippet row(label: string, value: string)}
  <div class="flex gap-3">
    <span class="w-24 shrink-0 text-subtext text-meta">{label}</span>
    <span class="min-w-0 break-all text-text text-body select-text">{value}</span>
  </div>
{/snippet}

{#snippet warningLine(v: FileInfoView)}
  {#if v.warning}
    <Button
      variant="warn"
      size="sm"
      class="self-start"
      title="Afficher la piste vidéo dans l'onglet Pistes"
      onclick={() => inspector.showTracks(v.videoStreamIndex)}
    >
      <TriangleAlert class="w-3 h-3" /> {v.warning}
    </Button>
  {/if}
{/snippet}

{#if views.length > 0}
  <div class="flex flex-col gap-2 p-3">
    <div class="flex items-center justify-end">
      <Button size="sm" variant="secondary" onclick={copyAll} title="Copier toutes les informations (texte brut)">
        {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier{/if}
      </Button>
    </div>

    {#if single}
      <div class="flex flex-col gap-2">
        {#each single.rows as r (r.key)}
          {@render row(r.label, r.value)}
        {/each}
        <div class="flex items-center gap-3">
          <span class="w-24 shrink-0 text-subtext text-meta">Type</span>
          <span class="flex min-w-0 items-center gap-2 text-text text-body">
            <Badge tone="muted">{single.kindBadge}</Badge>
            {#if single.kindLabel !== single.kindBadge}<span>{single.kindLabel}</span>{/if}
          </span>
        </div>
        {@render row("Préréglage", single.presetLabel)}
        {@render warningLine(single)}
      </div>
    {:else if agg}
      <div class="flex flex-col gap-2">
        {#each aggregateRows(agg) as r (r.key)}
          {@render row(r.label, r.value)}
        {/each}
      </div>

      <div class="mt-1 flex flex-col gap-1 border-t border-border pt-2">
        {#each views as v (v.path)}
          <div class="flex items-center gap-2 text-meta">
            <span class="min-w-0 flex-1 truncate text-text" title={v.path}>{v.filename}</span>
            <span class="shrink-0 text-subtext">{v.size}</span>
            <span class="shrink-0 text-subtext">{v.videoCodec}</span>
            {#if v.warning}
              <Badge tone="warn" title={v.warning}><TriangleAlert class="w-3 h-3" /></Badge>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </div>
{/if}
