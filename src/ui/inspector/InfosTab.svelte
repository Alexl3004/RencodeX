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
  Mono : bloc « Détection » sous la fiche (type retenu, source, confiance, œuvre reconnue + lien TMDB, raisons,
  Actualiser / Revenir à la détection ; grisé si la détection distante est désactivée). Multi : résumé des sources + Actualiser (N).
  Aucune cible : fantôme (prop `ghost`).
  Toute la logique est dans #lib/inspector/infosModel (pure, testée).
-->
<script lang="ts">
  import { Check, Copy, ExternalLink, RefreshCw, TriangleAlert, Undo2 } from "@lucide/svelte";
  import { Badge, Button } from "#components/base";
  import ResultReport from "./ResultReport.svelte";
  import EncodingProgress from "./EncodingProgress.svelte";
  import ConfigSection from "./ConfigSection.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";
  import {
    DETECTION_DISABLED_TEXT, DETECTION_OVERRIDE_TEXT, DETECTION_UNREACHABLE_TEXT,
    detectionMixSummary, detectionView, detectLabel, refreshLabel, refreshableFiles, requestView,
  } from "#lib/inspector/detectionView";
  import { detectNow, openTmdbPage, refreshMetadata, revertDetection } from "#lib/inspector/detectionActions";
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
    INFO_GHOST_LABELS, INFO_KIND_LABEL, INFO_PRESET_LABEL,
    aggregateDistinctRows, aggregateHeadline, aggregateInfos, copyWarningMessage, warningsText, formatFileInfo, infosToPlainText,
    type FileInfoView, type InfoContext,
  } from "#lib/inspector/infosModel";

  // `ghost` : aucune cible → même structure (barre + 8 lignes), valeurs « — », rien d'actif ni d'éditable.
  let { ghost = false }: { ghost?: boolean } = $props();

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

  // ── Détection du type de contenu ──
  // Fichier de la fiche (mono) : pas de bloc tant qu'il n'est pas analysé (sans pistes, tout passerait pour un film).
  let singleFile = $derived.by<AppFile | null>(() => {
    if (!single) return null;
    const f = encoder.files.find((x) => x.path === single.path);
    return f && f.status !== "pending" && f.status !== "analysing" ? f : null;
  });
  let det = $derived(singleFile ? detectionView(singleFile, detectionSettings.active) : null);
  let req = $derived(singleFile ? requestView(singleFile, detectionSettings.active, encoder.isKindPending(singleFile.path)) : null);
  let singleRefreshing = $derived(singleFile ? encoder.isKindRefreshing(singleFile.path) : false);
  let singleEditable = $derived(singleFile !== null && !encoder.encoding && encoder.canSetContentKind(singleFile));

  // Sélection multiple : fichiers analysés visés, et ceux dont la recherche peut être relancée.
  let multiFiles = $derived.by<AppFile[]>(() => {
    if (!agg) return [];
    const byPath = new Map(encoder.files.map((f) => [f.path, f]));
    return views
      .map((v) => byPath.get(v.path))
      .filter((f): f is AppFile => !!f && f.status !== "pending" && f.status !== "analysing");
  });
  let multiMix = $derived(detectionMixSummary(multiFiles, detectionSettings.active));
  let multiRefreshable = $derived(encoder.encoding ? [] : refreshableFiles(multiFiles, encoder.canSetContentKind));
  let multiRefreshing = $derived(multiRefreshable.some((f) => encoder.isKindRefreshing(f.path)));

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
    <div class="ibar">
      {#if agg}<span class="min-w-0 truncate text-text text-body" title={aggregateHeadline(agg)}>{aggregateHeadline(agg)}</span>{:else}<span></span>{/if}
      <Button size="sm" variant="secondary" onclick={copyAll} title="Copier toutes les informations (texte brut)">
        {#if copied}<Check class="w-3 h-3" /> Copié{:else}<Copy class="w-3 h-3" /> Copier{/if}
      </Button>
    </div>

    {#if single}
      {#if encodingFile}
        <EncodingProgress file={encodingFile} />
        <h3 class="m-0 px-3 pt-2 pb-1 text-meta font-semibold uppercase tracking-wide text-subtext2">Fichier source</h3>
      {:else if reportFile}
        <ResultReport file={reportFile} />
        <h3 class="m-0 px-3 pt-1 pb-1 text-meta font-semibold uppercase tracking-wide text-subtext2">Fichier source</h3>
      {/if}
      <div class="flex flex-col">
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
        {@render row(INFO_PRESET_LABEL, single.presetLabel)}
        {#if single.warning}<div class="irow">{@render warningLine(single)}</div>{/if}
      </div>

      {#if singleFile && det}
        {@const sf = singleFile}
        <ConfigSection title="Détection" flush>
          <div class="det" class:det--off={det.disabled}>
            <ConfigRow label="Type" value={det.typeLabel} />
            <ConfigRow label="Source" value={det.sourceLabel} />
            {#if det.confidenceLabel}
              <ConfigRow label="Confiance" value={det.ambiguousNote ?? det.confidenceLabel} />
            {/if}
            {#if det.work}
              <ConfigRow label="Œuvre">
                <span class="min-w-0 break-words text-text text-body select-text">
                  {det.work.title}{det.work.year ? ` (${det.work.year})` : ""} · {det.work.kindLabel}{det.work.id && !det.work.url ? ` · TMDB #${det.work.id}` : ""}
                </span>
              </ConfigRow>
              {#if det.work.url}
                {@const url = det.work.url}
                <ConfigRow label="Lien">
                  <span class="inline-flex items-center gap-2 min-w-0">
                    <Button variant="ghost" size="sm" title={url} onclick={() => void openTmdbPage(url)}>
                      <ExternalLink class="w-3 h-3" /> Ouvrir sur TMDB
                    </Button>
                    {#if det.work.id}
                      <span class="text-subtext text-body font-mono select-text" title="Identifiant TMDB">#{det.work.id}</span>
                    {/if}
                  </span>
                </ConfigRow>
              {/if}
            {/if}
            {#if det.reasons.length > 0}
              <ConfigRow label="Raisons">
                <ul class="dreasons select-text">
                  {#each det.reasons as reason, i (i)}<li>{reason}</li>{/each}
                </ul>
              </ConfigRow>
            {/if}
          </div>
          {#if req}
            <ConfigRow label="Requête" value={req.statusLabel} muted={req.state === "disabled" || req.state === "no-title" || req.state === "idle"} />
            {#if req.sent}<ConfigRow label="Envoyé" value={req.sent} />{/if}
            {#if req.answer}<ConfigRow label="Réponse" value={req.answer} />{/if}
          {/if}
          {#if det.disabled}
            <ConfigRow label="État" value={DETECTION_DISABLED_TEXT} muted />
          {:else if det.unreachable}
            <ConfigRow label="État" value={DETECTION_UNREACHABLE_TEXT} />
          {/if}
          {#if det.overridden}
            <ConfigRow label="État" value={DETECTION_OVERRIDE_TEXT} />
          {/if}
          <div class="dact">
            {#if det.disabled}
              <Button
                size="sm"
                variant="secondary"
                disabled={!singleEditable || singleRefreshing || !detectionSettings.hasKey}
                title={!detectionSettings.hasKey
                  ? "Il faut une clé API TMDB (Paramètres › Détection)"
                  : singleEditable
                    ? "Interroger TMDB pour ce fichier seulement, même si la détection automatique est désactivée"
                    : "Indisponible : fichier en file, en cours d'encodage ou terminé"}
                onclick={() => void detectNow([sf.path])}
              >
                <RefreshCw class="w-3 h-3" /> {singleRefreshing ? "Détection…" : detectLabel(1)}
              </Button>
              <Button size="sm" variant="secondary" onclick={() => void windows.open({ id: "settings-detection" })}>
                Ouvrir les paramètres
              </Button>
            {:else}
              <Button
                size="sm"
                variant="secondary"
                disabled={!singleEditable || singleRefreshing}
                title={singleEditable ? "Relancer la recherche sur TMDB (ignore le cache)" : "Indisponible : fichier en file, en cours d'encodage ou terminé"}
                onclick={() => void refreshMetadata([sf.path])}
              >
                <RefreshCw class="w-3 h-3" /> {singleRefreshing ? "Actualisation…" : refreshLabel(1)}
              </Button>
            {/if}
            {#if det.overridden}
              <Button
                size="sm"
                variant="secondary"
                disabled={!singleEditable}
                title="Retirer la correction manuelle du type"
                onclick={() => revertDetection([sf.path])}
              >
                <Undo2 class="w-3 h-3" /> Revenir à la détection
              </Button>
            {/if}
          </div>
        </ConfigSection>
      {/if}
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

      {#if multiMix}
        <ConfigSection title="Détection" flush>
          <ConfigRow label="Sources" value={multiMix} />
          <div class="dact">
            {#if detectionSettings.active}
              <Button
                size="sm"
                variant="secondary"
                disabled={multiRefreshable.length === 0 || multiRefreshing}
                title={multiRefreshable.length === 0 ? "Aucun fichier actualisable (en file, en cours d'encodage ou terminé)" : "Relancer la recherche sur TMDB (ignore le cache)"}
                onclick={() => void refreshMetadata(multiRefreshable.map((f) => f.path))}
              >
                <RefreshCw class="w-3 h-3" /> {multiRefreshing ? "Actualisation…" : refreshLabel(multiRefreshable.length)}
              </Button>
            {:else}
              <Button
                size="sm"
                variant="secondary"
                disabled={multiRefreshable.length === 0 || multiRefreshing || !detectionSettings.hasKey}
                title={!detectionSettings.hasKey
                  ? "Il faut une clé API TMDB (Paramètres › Détection)"
                  : multiRefreshable.length === 0
                    ? "Aucun fichier détectable (en file, en cours d'encodage ou terminé)"
                    : "Interroger TMDB pour la sélection seulement, même si la détection automatique est désactivée"}
                onclick={() => void detectNow(multiRefreshable.map((f) => f.path))}
              >
                <RefreshCw class="w-3 h-3" /> {multiRefreshing ? "Détection…" : detectLabel(multiRefreshable.length)}
              </Button>
              <Button size="sm" variant="secondary" onclick={() => void windows.open({ id: "settings-detection" })}>
                Ouvrir les paramètres
              </Button>
            {/if}
          </div>
        </ConfigSection>
      {/if}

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
  <div class="flex flex-col">
    <div class="ibar">
      <span></span>
      <Button size="sm" variant="secondary" disabled><Copy class="w-3 h-3" /> Copier</Button>
    </div>
    <div class="flex flex-col">
      {#each INFO_GHOST_LABELS as label (label)}
        {@render row(label, "—")}
      {/each}
    </div>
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
  .ilabel { flex: 0 0 6rem; font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Bloc « Détection » : grisé quand la détection distante est désactivée (seul le lien vers les paramètres agit). */
  .det--off { opacity: 0.55; }
  .dreasons { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--sp-1); min-width: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .dreasons li { overflow-wrap: anywhere; }
  .dact { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); padding: var(--sp-3) var(--sp-5); }
</style>
