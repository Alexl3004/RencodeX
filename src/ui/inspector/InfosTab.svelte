<!--
  InfosTab — onglet « Infos » de l'inspecteur (lecture seule).
  Mono : une fiche (chemin, taille, durée, conteneur, vidéo, débit, type, préréglage effectif,
  avertissement cliquable → onglet Pistes filtré sur la piste vidéo).
  Multi (C1, lecture seule) : en-tête « N fichiers · taille · durée » + Copier, lignes « distincts »
  (codec, type, préréglage + tag ; tronquées + infobulle au-delà de 3), ligne d'avertissements cliquable
  (→ onglet Pistes, mode multi conservé), puis une ligne par fichier (nom, taille, codec, type, statut).
  Clic sur une ligne → `inspector.focusSingle` (la cible devient ce fichier, l'onglet Infos reste actif).
  Mono + fichier terminé / en erreur : le rapport de fin (ResultReport) passe EN TÊTE, la fiche du fichier
  source suit. Le lot reste dans BatchSummaryModal ; ici, vue fichier uniquement.
  Mono + fichier en cours d'encodage : bloc « Progression » (EncodingProgress, lecture seule) en tête.
  La détection du type de contenu (TMDB) a son propre onglet : voir DetectionTab.
  Aucune cible : fantôme (prop `ghost`), même structure que le mono (verdict, fiche, action, détails), valeurs « — ».
  Toute la logique est dans #lib/inspector/infosModel (pure, testée).
-->
<script lang="ts">
  import { Check, Copy, TriangleAlert } from "@lucide/svelte";
  import { Badge, Button } from "#components/base";
  import ResultReport from "./ResultReport.svelte";
  import VerdictStrip from "./VerdictStrip.svelte";
  import DetailsFold from "./DetailsFold.svelte";
  import EncodingProgress from "./EncodingProgress.svelte";
  import { resultSummaryKind } from "#lib/stores/encoding/resultSummary";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { computeCopyAlert, NO_COPY_HINT } from "#lib/stores/files/copyHint";
  import { detectProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { filePresetCell } from "#lib/stores/encoding/filePreset";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { codecShortLabel, mediaKindBadge } from "#lib/fileTable/rowSignals";
  import { getStatusLabel, getStatusTone } from "#lib/fileTable/statusView";
  import type { AppFile } from "#lib/stores/types";
  import {
    INFO_KIND_LABEL, INFO_PRESET_LABEL,
    aggregateDistinctRows, aggregateHeadline, aggregateInfos, copyWarningMessage, warningsText, formatFileInfo, infosToPlainText,
    type FileInfoView, type InfoContext,
  } from "#lib/inspector/infosModel";

  // `ghost` : aucune cible → même structure (barre + 8 lignes), valeurs « — », rien d'actif ni d'éditable.
  let { ghost = false }: { ghost?: boolean } = $props();

  /** Dossier du fichier (chemin sans le nom). */
  const dirOf = (v: FileInfoView) => (v.path.endsWith(v.filename) ? v.path.slice(0, v.path.length - v.filename.length) : v.path);
  const rowValue = (v: FileInfoView, key: string) => v.rows.find((r) => r.key === key)?.value ?? "";

  let globalPresetLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Custom");

  function contextFor(file: AppFile): InfoContext {
    const settings = encoder.settingsFor(file.preset_id);
    const key = detectProfileKey(file);
    // Même avertissement que la bannière de FileInfoModal (« copie recommandée »), mêmes réglages.
    const alert = appearance.codecAlert.infoBanner
      ? computeCopyAlert(file, appearance.codecAlert, settings.videoCodec)
      : NO_COPY_HINT;
    const warn = alert.codec && alert.suggest && settings.videoMode !== "copy";
    const presetState = encoder.filePresetState(file);
    const tone = getStatusTone(file.status, encoder.paused, false);
    return {
      kindBadge: mediaKindBadge(key).label,
      kindLabel: PROFILE_LABELS[key],
      presetLabel: filePresetCell(presetState, globalPresetLabel, null).text,
      presetTag: presetState.kind !== "preset" ? "Par défaut" : file.preset_auto ? "Auto" : "Personnalisé",
      warning: warn ? copyWarningMessage(alert.codec as string, settings.videoCodec) : null,
      statusLabel: getStatusLabel(file.status, encoder.paused, false),
      statusTone: tone === "accent" ? "on" : tone,
      codecShort: codecShortLabel(file),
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
  // Fichier terminé / en erreur (mono) : le rapport de fin s'affiche au-dessus de la fiche.
  let reportFile = $derived.by<AppFile | null>(() => {
    if (!single) return null;
    const f = encoder.files.find((x) => x.path === single.path);
    return f && resultSummaryKind(f) ? f : null;
  });
  // Fichier en cours d'encodage (mono) : le bloc « Progression » passe en tête (remplacé par le rapport à la fin).
  let encodingFile = $derived.by<AppFile | null>(() => {
    if (!single) return null;
    const f = encoder.files.find((x) => x.path === single.path);
    return f?.status === "encoding" ? f : null;
  });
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
  <div class="irow">
    <span class="ilabel">{label}</span>
    <span class="min-w-0 break-all text-body select-text" class:text-text={!ghost} class:text-subtext2={ghost}>{value}</span>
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
  <div class="flex flex-col">
    {#if agg}
      <div class="ibar">
        <span class="min-w-0 truncate text-text text-body" title={aggregateHeadline(agg)}>{aggregateHeadline(agg)}</span>
        <Button size="sm" variant="secondary" onclick={copyAll} title="Copier toutes les informations (texte brut)">
          {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier{/if}
        </Button>
      </div>
    {/if}

    {#if single}
      {#if encodingFile}
        <EncodingProgress file={encodingFile} />
        <h3 class="m-0 px-3 pt-2 pb-1 text-meta font-semibold uppercase tracking-wide text-subtext2">Fichier source</h3>
      {:else if reportFile}
        <ResultReport file={reportFile} />
        <h3 class="m-0 px-3 pt-1 pb-1 text-meta font-semibold uppercase tracking-wide text-subtext2">Fichier source</h3>
      {/if}
      <!-- 1. Verdict -->
      <VerdictStrip items={[
        { label: "Durée", value: single.duration },
        { label: "Taille", value: single.size },
        { label: "Conteneur", value: single.container },
      ]} />
      <!-- 2. Fichier : nom, dossier, pastilles, ligne vidéo -->
      <div class="icard">
        <div class="ititle select-text" title={single.path}>{single.filename}</div>
        <div class="isub select-text">{dirOf(single)}</div>
        <div class="ichips">
          <Badge tone="muted">{single.codecShort}</Badge>
          <Badge tone="muted" title={single.kindLabel}>{single.kindBadge}</Badge>
          <Badge tone="muted" title={INFO_PRESET_LABEL}>{single.presetLabel}</Badge>
        </div>
        <div class="isub select-text">{[rowValue(single, "video"), rowValue(single, "bitrate")].filter(Boolean).join(" · ")}</div>
      </div>
      <!-- 3. État -->
      {#if single.warning}<div class="iwarn">{@render warningLine(single)}</div>{/if}
      <!-- 4. Actions -->
      <div class="iact">
        <Button size="sm" variant="secondary" onclick={copyAll} title="Copier toutes les informations (texte brut)">
          {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier les infos{/if}
        </Button>
      </div>
      <!-- 5. Détails repliés -->
      <DetailsFold title="Détails du fichier">
        {#each single.rows as r (r.key)}
          {@render row(r.label, r.value)}
        {/each}
        <div class="irow">
          <span class="ilabel">{INFO_KIND_LABEL}</span>
          <span class="flex min-w-0 items-center gap-2 text-text text-body">
            <Badge tone="muted">{single.kindBadge}</Badge>
            {#if single.kindLabel !== single.kindBadge}<span>{single.kindLabel}</span>{/if}
          </span>
        </div>
        {@render row(INFO_PRESET_LABEL, `${single.presetLabel} · ${single.presetTag}`)}
      </DetailsFold>

    {:else if agg}
      <div class="flex flex-col">
        {#each aggregateDistinctRows(agg) as r (r.key)}
          <div class="irow" title={r.title}>
            <span class="ilabel">{r.label}</span>
            <span class="min-w-0 break-words text-text text-body select-text">{r.value}</span>
          </div>
        {/each}
        {#if agg.warningCount > 0}
          <div class="irow"><Button
            variant="warn"
            size="sm"
            class="self-start"
            title="Afficher l'onglet Pistes"
            onclick={() => inspector.showTracks(null)}
          >
            <TriangleAlert class="w-3 h-3" /> {warningsText(agg)}
          </Button></div>
        {/if}
      </div>


      <div class="flex flex-col gap-1 border-t border-border p-2">
        {#each views as v (v.path)}
          <Button
            variant="ghost"
            size="sm"
            class="h-auto w-full flex-col items-stretch gap-0 py-1 text-left"
            title="Inspecter ce fichier seul"
            onclick={() => inspector.focusSingle(v.path)}
          >
            <span class="truncate text-text text-body" title={v.path}>{v.filename}</span>
            <span class="flex items-center gap-2 text-meta text-subtext">
              <span class="shrink-0">{v.size}</span>
              <span class="shrink-0">{v.codecShort}</span>
              <Badge tone="muted" title={v.kindLabel}>{v.kindBadge}</Badge>
              <span class="flex-1"></span>
              {#if v.warning}
                <Badge tone="warn" title={v.warning}><TriangleAlert class="w-3 h-3" /></Badge>
              {/if}
              {#if v.statusLabel}<Badge pill tone={v.statusTone}>{v.statusLabel}</Badge>{/if}
            </span>
          </Button>
        {/each}
      </div>
    {/if}
  </div>
{:else if ghost}
  <!-- Même structure que le mono : verdict · fiche · action · détails repliés. Rien d'actif. -->
  <div class="flex flex-col">
    <VerdictStrip items={[
      { label: "Durée", value: "—", tone: "muted" },
      { label: "Taille", value: "—", tone: "muted" },
      { label: "Conteneur", value: "—", tone: "muted" },
    ]} />
    <div class="icard">
      <div class="ititle text-subtext2">—</div>
      <div class="isub">—</div>
      <div class="ichips">
        <Badge tone="muted">—</Badge>
        <Badge tone="muted">—</Badge>
        <Badge tone="muted">—</Badge>
      </div>
      <div class="isub">—</div>
    </div>
    <div class="iact">
      <Button size="sm" variant="secondary" disabled><Copy class="w-3 h-3" /> Copier les infos</Button>
    </div>
    <DetailsFold title="Détails du fichier" />
  </div>
{/if}

<style>
  /* Mêmes gabarits que le tableau et les autres onglets : barre d'actions, puis lignes à filet fin. */
  .ibar {
    display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4);
    padding: var(--sp-3) var(--sp-5); border-bottom: 1px solid var(--color-border);
  }
  .irow {
    display: flex; align-items: baseline; gap: var(--sp-5); min-width: 0;
    padding: var(--sp-2) var(--sp-5);
    border-bottom: 1px solid color-mix(in srgb, var(--color-border) 55%, transparent);
  }
  .icard { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-4) var(--sp-5); border-bottom: 1px solid color-mix(in srgb, var(--color-border) 55%, transparent); min-width: 0; }
  .ititle { font-size: var(--fs-sm); font-weight: 500; color: var(--color-text); overflow-wrap: anywhere; }
  .isub { font-size: var(--fs-xs); color: var(--color-subtext); overflow-wrap: anywhere; }
  .ichips { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
  .iwarn { padding: var(--sp-4) var(--sp-5) 0; }
  .iact { display: flex; flex-wrap: wrap; gap: var(--sp-3); padding: var(--sp-4) var(--sp-5); }
  .ilabel { flex: 0 0 6rem; font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
