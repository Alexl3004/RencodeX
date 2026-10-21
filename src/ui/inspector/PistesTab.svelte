<!--
  PistesTab — onglet Pistes de l'inspecteur (lot B2b-3a) : remplace TrackPanel.svelte dans InspectorPanel.
  · Mono (1 cible) : PistesHeader + une PisteCard par piste. Multi (≥ 2) : placeholder (lot B2b-3b).
  · Fichier terminé / en erreur : le résumé du résultat (comme avant), jamais l'édition.
  · Contexte et vues : `pistesContext.ts` (même construction que l'ancien `ctx_` de TrackPanel).
  · Effets : INLINE (≈ 10 lignes, voir `commit` / `changeLang`) — l'historique est tenu par les
    wrappers `recorded()` du store. Mêmes écritures que TrackPanel : corrections de pistes
    (`setFileTrackEdits`) et langues corrigées (`setAudioOverride` / `setSubOverride`).
  · Seuls les callbacks dédiés de PisteCard sont câblés ; `onChange(patch)` (doublon, valeurs
    absolues) est un no-op volontaire pour ne pas écrire deux fois.
  · `inspector.trackFilter` (posé par l'avertissement de l'onglet Infos) : une seule piste est
    affichée, avec un bouton « Tout afficher ».
-->
<script lang="ts">
  import { X } from "@lucide/svelte";
  import { Badge, Button } from "$components/base";
  import SimilarApplyModal from "$components/modals/SimilarApplyModal.svelte";
  import ResultSummary from "$components/fileTable/ResultSummary.svelte";
  import PisteCard from "./PisteCard.svelte";
  import PistesHeader from "./PistesHeader.svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { inspector } from "$lib/stores/app/inspector.store.svelte";
  import { langName, sortedLangs } from "$lib/stores/naming";
  import { resultSummaryKind } from "$lib/stores/encoding/resultSummary";
  import { hasCorrections } from "$lib/stores/files/sameStructure";
  import { normalizeTrackEdits, setVideoLanguage, setVideoTitle } from "$lib/stores/encoding/trackEdits";
  import type { FileTrackEdits } from "$lib/stores/types";
  import type { PisteCardMode, TrackFlag } from "$lib/inspector/pisteCardModel";
  import { buildTrackContext, derivePistesViews, planFlagEdit, trackWarningMessages, type TrackEnv } from "$lib/inspector/pistesContext";
  import { aggregateTracks, trackAutoTitle, trackWarningCount, type TrackView } from "$lib/inspector/tracksModel";
  import { planSetLang, setTitleEdits } from "$lib/inspector/tracksEdits";
  import { applyFilterAndSort, defaultSort, emptyFilter, type TrackFilter } from "$lib/inspector/tracksFilters";
  import { computeDelta } from "$lib/inspector/trackDelta";

  // ── Cible ──
  const multi = $derived(inspector.targets.length > 1);
  const path = $derived(inspector.targets[0] ?? null);
  const file = $derived(path ? (encoder.files.find((f) => f.path === path) ?? null) : null);
  const readonly = $derived(file !== null && file.status !== "ready");

  // ── État local ──
  let mode = $state<PisteCardMode>("after");
  let filter = $state<TrackFilter>(emptyFilter());
  /** Pistes dépliées ; `null` = toutes (défaut en mono). */
  let open = $state<Set<number> | null>(null);
  let similar = $state<{ x: number; y: number } | null>(null);

  // Filtre, dépliage et aperçu repartent de zéro quand le fichier cible change. Le filtre de piste
  // posé par l'onglet Infos n'est effacé qu'au CHANGEMENT de cible (pas au 1er affichage de l'onglet).
  let lastPath: string | null = null;
  $effect(() => {
    const p = path;
    if (p === lastPath) return;
    const hadPrevious = lastPath !== null;
    lastPath = p;
    open = null;
    filter = emptyFilter();
    similar = null;
    if (hadPrevious) inspector.clearTrackFilter();
  });

  // ── Contexte → vues (même construction que l'ancien TrackPanel) ──
  const ctx = $derived.by(() => {
    if (!file) return null;
    const env: TrackEnv = {
      edits: encoder.trackEdits[file.path],
      audioLangOv: encoder.audioOverrides[file.path],
      subLangOv: encoder.subOverrides[file.path],
      audioSel: encoder.fileSelAudio.get(file.path) ?? encoder.selAudio,
      subSel: encoder.fileSelSubs.get(file.path) ?? encoder.selSubs,
      settings: encoder.settingsFor(file.preset_id),
      subtitleCodecRules: encoder.subtitleCodecRules,
      langLabel: langName,
    };
    return buildTrackContext(file, env);
  });
  const views = $derived(ctx ? derivePistesViews(ctx) : null);
  const agg = $derived(views ? aggregateTracks(views.after) : null);

  const focusIndex = $derived(inspector.trackFilter);
  const visible = $derived.by(() => {
    if (!views) return [];
    const list = applyFilterAndSort(views.after, filter, defaultSort());
    return focusIndex === null ? list : list.filter((t) => t.index === focusIndex);
  });
  const filterLangs = $derived(agg ? sortedLangs(Object.keys(agg.byLang)) : []);

  // ── Dépliage (contrôlé : PisteCard n'a pas d'état) ──
  const isOpen = (index: number) => open === null || open.has(index);
  function toggle(index: number) {
    const next = new Set(open ?? views?.after.map((t) => t.index) ?? []);
    if (!next.delete(index)) next.add(index);
    open = next;
  }

  // ── Même structure ──
  const similarCount = $derived(file ? encoder.similarFiles(file.path).length : 0);
  const corrected = $derived(file ? hasCorrections(encoder.correctionsOf(file.path)) : false);
  const sameAvailable = $derived(!encoder.encoding && corrected && similarCount > 0);
  const sameTitle = $derived.by(() => {
    if (encoder.encoding) return "Indisponible pendant un encodage";
    if (!corrected) return "Ce fichier n'a aucune correction à recopier";
    if (similarCount === 0) return "Aucun autre fichier prêt n'a exactement les mêmes pistes audio / sous-titres";
    return `Ouvre un aperçu des ${similarCount} fichier${similarCount > 1 ? "s" : ""} de même structure. Rien n'est modifié avant votre confirmation.`;
  });

  // ── Effets : écriture dans le store (mêmes appels que TrackPanel) ──
  function commit(next: FileTrackEdits) {
    if (!file) return;
    // `setFileTrackEdits` retire l'entrée du fichier si plus rien n'est corrigé.
    encoder.setFileTrackEdits(file.path, normalizeTrackEdits(next, file.streams));
  }

  function changeLang(t: TrackView, lang: string) {
    if (!file || !ctx || readonly) return;
    const s = file.streams.find((x) => x.index === t.index);
    if (!s) return;
    if (s.codec_type === "video") {
      commit(setVideoLanguage(ctx.edits, s, lang));
      return;
    }
    const plan = planSetLang(ctx, s, lang, t.included);
    if (!plan) return;
    for (const c of plan.langChanges) {
      if (c.kind === "audio") encoder.setAudioOverride(file.path, c.index, c.lang);
      else encoder.setSubOverride(file.path, c.index, c.lang);
    }
    if (plan.changed) commit(plan.edits);
  }

  function changeName(t: TrackView, name: string) {
    if (!file || !ctx || readonly) return;
    const s = file.streams.find((x) => x.index === t.index);
    if (!s) return;
    if (s.codec_type === "video") commit(setVideoTitle(ctx.edits, s, name.trim(), trackAutoTitle(s, ctx)));
    else commit(setTitleEdits(ctx, s, name));
  }

  function changeFlag(t: TrackView, flag: TrackFlag, value: boolean) {
    if (!file || !ctx || !views || readonly) return;
    const s = file.streams.find((x) => x.index === t.index);
    const next = s ? planFlagEdit(ctx, views.model, s, flag, value) : null;
    if (next) commit(next);
  }
</script>

{#if multi}
  <p class="m-0 p-4 text-center text-meta text-subtext">Vue multi-fichiers — Lot B2b-3b</p>
{:else if file && ctx && views && agg}
  <div class="p-2">
    {#if resultSummaryKind(file)}
      <ResultSummary {file} />
    {:else}
      <div class="flex flex-col gap-2">
        <PistesHeader
          {mode}
          onModeChange={(m) => (mode = m)}
          trackCount={agg.count}
          langCount={agg.languages.length}
          warningCount={trackWarningCount(views.model)}
          onExpandAll={() => (open = null)}
          onCollapseAll={() => (open = new Set())}
          {filter}
          onFilterChange={(f) => (filter = f)}
          languages={filterLangs}
          mono={true}
          sameStructureAvailable={sameAvailable}
          sameStructureTitle={sameTitle}
          onApplySameStructure={(pos) => (similar = pos)}
        />

        {#if focusIndex !== null}
          <div class="flex items-center gap-2">
            <Badge tone="muted">Piste #{focusIndex} seulement</Badge>
            <Button size="sm" variant="ghost" onclick={() => inspector.clearTrackFilter()}>
              <X size={12} aria-hidden="true" /> Tout afficher
            </Button>
          </div>
        {/if}

        {#key file.path}
          <div class="flex flex-col gap-2">
            {#each visible as t (t.index)}
              {@const before = views.before.get(t.index)}
              <PisteCard
                track={mode === "before" ? (before ?? t) : t}
                {mode}
                delta={mode === "diff" && before ? computeDelta(before, t) : undefined}
                editable={!readonly}
                expanded={isOpen(t.index)}
                onToggle={() => toggle(t.index)}
                onChange={() => {}}
                onLangChange={(lang) => changeLang(t, lang)}
                onNameChange={(name) => changeName(t, name)}
                onFlagChange={(flag, value) => changeFlag(t, flag, value)}
                warnings={mode === "before" ? undefined : trackWarningMessages(views.model, t)}
              />
            {:else}
              <p class="m-0 py-4 text-center text-meta text-subtext">Aucune piste ne correspond au filtre.</p>
            {/each}
          </div>
        {/key}
      </div>
    {/if}
  </div>

  {#if similar}
    <SimilarApplyModal {file} position={similar} onclose={() => (similar = null)} />
  {/if}
{/if}
