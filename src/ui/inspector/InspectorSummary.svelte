<!--
  InspectorSummary — fiche résumée de l'inspecteur « Résumé + détail » (direction Studio).
  Une propriété par ligne : libellé atténué à gauche, valeur à droite, chevron › ; un clic ouvre le DÉTAIL (un onglet
  existant, voir InspectorPanel). Le préréglage se choisit directement dans sa ligne (même écriture que l'ancienne
  barre d'actions : `encoder.setFilePreset`).
  En tête (fichier unique) : bloc d'infos compact — titre (TMDB s'il est connu), année · épisode, infos générales en une
  ligne, infos TMDB en une ligne (type, VO, pays, fiabilité de la fiche).
  Valeurs : mêmes fonctions que la file (langues conservées, ligne technique, vérification) ; ordre et libellés :
  #lib/inspector/inspectorSummary. Multi-sélection : valeurs agrégées (« Mixte », « 3 fichiers »…).
  Nom de sortie (fichier unique) : champ sous son libellé, sur toute la largeur et sur plusieurs lignes (le nom entier
  reste lisible), extension fixe à côté ; Entrée ou sortie du champ = valider, Échap =
  annuler. Même action que le renommage du tableau (`encoder.renameFile` : le nom manuel survit aux changements de
  réglages) ; tout ce qui affiche le nom (tableau, grille, bloc d'infos, onglet Nom de sortie, doublons) lit ce même
  `output_name`. Verrouillé pendant l'encodage du fichier et une fois terminé (`isNameLocked`). › ouvre le détail.
-->
<script lang="ts">
  import { ChevronRight } from "@lucide/svelte";
  import { Button, Field, Select } from "#components/base";
  import { isNameLocked } from "#lib/stores/files/outputName";
  import type { AppFile } from "#lib/stores/types";
  import type { InspectorTab } from "#lib/inspector/inspectorModel";
  import { fileFacts, infoBlock, summaryRows, tracksValue } from "#lib/inspector/inspectorSummary";
  import { detectionMarker } from "#lib/fileTable/rowSignals";
  import { frNum } from "#lib/utils";
  import { audioCodecLabel } from "#lib/fileTable/rowModel";
  import WorkPoster from "#components/WorkPoster.svelte";
  import { copyOnDblClick } from "#lib/actions/copyOnDblClick";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { formatSize } from "#lib/utils";
  import { fileTechLine } from "#lib/fileTable/techLine";
  import { activeLangs, effectiveLangs } from "#lib/fileTable/langs";
  import { detectProfileKey, isProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { overridesFromProfileKey, profileSelectOptions } from "#lib/inspector/profileOverrides";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { VERIFY_STATUS_LABEL } from "#lib/stores/encoding/verify";
  import { delaysSummary, syncEntries } from "#lib/inspector/syncEntries";
  import { langName } from "#lib/stores/naming";
  import { presetHint } from "#lib/inspector/presetHint";

  let { files, detectionVisible, onopen, showInfo = true }: {
    /** Fichiers ciblés (1 = fiche du fichier, plusieurs = valeurs agrégées). */
    files: AppFile[];
    detectionVisible: boolean;
    onopen: (tab: InspectorTab, rowId: string) => void;
    /** Bloc d'infos (affiche, titre, faits) : masqué dans la fiche détaillée, qui l'a déjà dans son en-tête. */
    showInfo?: boolean;
  } = $props();

  const single = $derived(files.length === 1 ? files[0] : null);
  /** Valeur commune à tous les fichiers, sinon « Mixte ». */
  const common = (values: string[]) => (new Set(values).size === 1 ? values[0] : "Mixte");

  function langs(f: AppFile, type: "audio" | "subtitle"): string {
    const all = effectiveLangs(f, type, encoder.audioOverrides, encoder.subOverrides);
    const sel = type === "audio"
      ? (encoder.fileSelAudio.get(f.path) ?? encoder.selAudio)
      : (encoder.fileSelSubs.get(f.path) ?? encoder.selSubs);
    const overrides = type === "audio" ? encoder.audioOverrides[f.path] : encoder.subOverrides[f.path];
    const kept = activeLangs(f, type, sel, overrides, encoder.trackEdits[f.path]);
    const list = all.filter((l) => kept.has(l));
    if (all.length === 0) return "";
    return list.length === 0 ? "Aucune" : list.join(", ");
  }
  const kindOf = (f: AppFile): string => PROFILE_LABELS[detectProfileKey(f)];
  /** Pistes conservées + décalages de synchronisation en cours (« eng, fre · ST fre · Audio 2 +120 ms »). */
  function tracksOf(f: AppFile): string {
    const delays = delaysSummary(syncEntries(f, encoder.trackEdits[f.path], langName));
    return [tracksValue(langs(f, "audio"), langs(f, "subtitle")), delays].filter(Boolean).join(" · ");
  }
  const CONFIDENCE: Record<string, string> = { exact: "fiche exacte", close: "fiche proche", ambiguous: "fiche ambiguë" };
  /** Origine du type détecté : base TMDB (et fiabilité), correction manuelle, ou estimation d'après le nom et les pistes. */
  function detectionOf(f: AppFile): string {
    const m = detectionMarker(f);
    if (m?.icon === "confirmed") return ["TMDB", CONFIDENCE[f.remote_kind?.confidence ?? ""] ?? ""].filter(Boolean).join(" · ");
    if (m?.icon === "edited") return "Corrigé à la main";
    if (m?.icon === "unverified") return "Non vérifié · TMDB injoignable";
    return "Estimé d'après le nom et les pistes";
  }
  const fpsOf = (f: AppFile) => (f.fps > 0 ? `${frNum(f.fps, Number.isInteger(f.fps) ? 0 : 3)} i/s` : "");
  function verifyOf(f: AppFile): string | null {
    if (f.status !== "done") return null;
    const v = f.result?.verify;
    return v ? VERIFY_STATUS_LABEL[v.status] : "Non vérifié";
  }

  const rows = $derived(
    summaryRows(
      single
        ? {
            kind: kindOf(single),
            detection: detectionVisible ? detectionOf(single) : null,
            tracks: tracksOf(single),
            output: single.output_name ? single.output_name + single.output_ext : null,
            verify: verifyOf(single),
          }
        : {
            kind: `${common(files.map(kindOf))} · ${files.length} fichiers · ${formatSize(files.reduce((n, f) => n + (f.size_mb || 0), 0))}`,
            detection: detectionVisible ? common(files.map(detectionOf)) : null,
            tracks: common(files.map((f) => tracksValue(langs(f, "audio"), langs(f, "subtitle")))),
            output: "Propre à chaque fichier",
            verify: files.some((f) => f.status === "done") ? common(files.map((f) => verifyOf(f) ?? "Pas terminé")) : null,
          },
    ),
  );

  // Bloc d'infos compact (fichier unique analysé).
  const info = $derived(
    single && single.status !== "pending" && single.status !== "analysing"
      ? infoBlock({
          remote: single.remote_kind ?? null,
          cleanedTitle: single.cleaned?.title ?? "",
          cleanedYear: single.cleaned?.year ?? "",
          seasonEpisode: single.cleaned?.season_episode ?? "",
          outputName: single.output_name,
          outputFile: single.output_name ? single.output_name + single.output_ext : "",
          general: [fileTechLine(single), fpsOf(single), single.size_mb > 0 ? formatSize(single.size_mb) : "", audioCodecLabel(single)],
        })
      : null,
  );

  /** Faits du fichier (grille libellé / valeur) : tout ce que l'app connaît, valeurs inconnues omises. */
  const facts = $derived(info && single ? fileFacts(single) : []);

  // ── Type (ligne avec sélecteur ; même écriture que l'onglet Configuration : setContentKind + setAnimation) ──
  const AUTO = "auto";
  const hasKindOverride = (f: AppFile) => !!f.content_kind_override || typeof f.animation_override === "boolean";
  const autoKindOf = (f: AppFile) => detectProfileKey({ ...f, content_kind_override: null, animation_override: null });
  const kindEditable = $derived(files.filter((f) => encoder.canSetContentKind(f)));
  const kindValues = $derived(files.map((f) => (hasKindOverride(f) ? detectProfileKey(f) : AUTO)));
  const kindValue = $derived(new Set(kindValues).size === 1 ? kindValues[0] : null);
  const kindLocked = $derived(encoder.encoding || kindEditable.length === 0);
  const autoLabel = $derived(single ? PROFILE_LABELS[autoKindOf(single)] : "détecté");
  function onKind(v: string | null) {
    if (kindLocked || v === null) return;
    const paths = kindEditable.map((f) => f.path);
    if (v === AUTO) {
      encoder.setContentKind(paths, null);
      encoder.setAnimation(paths, null);
      encoder.log("Détection automatique du type rétablie", "success");
    } else if (isProfileKey(v)) {
      const o = overridesFromProfileKey(v);
      encoder.setContentKind(paths, o.content_kind_override);
      encoder.setAnimation(paths, o.animation_override);
      encoder.log(`Type de média « ${PROFILE_LABELS[v]} » appliqué`, "success");
    }
  }

  // ── Nom de sortie (fichier unique : champ modifiable, même action que le renommage du tableau) ──
  const outLocked = $derived(!single || !single.output_name || isNameLocked(single));
  const outExt = $derived(single?.output_ext ?? "");
  let outDraft = $state("");
  let outEditing = $state(false);
  // Hors édition, le champ suit le nom du store (réglages, détection, renommage depuis le tableau…).
  $effect(() => { const n = single?.output_name ?? ""; if (!outEditing) outDraft = n; });
  function commitOut() {
    outEditing = false;
    if (!single || outLocked) return;
    // Le champ est multiligne pour l'affichage : un retour à la ligne collé n'a pas sa place dans un nom de fichier.
    let next = outDraft.replace(/\s*[\r\n]+\s*/g, " ").trim();
    // Extension retapée à la main : on la retire (elle est fixe, affichée à côté).
    if (outExt && next.toLowerCase().endsWith(outExt.toLowerCase())) next = next.slice(0, -outExt.length).trim();
    if (next && next !== single.output_name) encoder.renameFile(single.path, next);
    outDraft = single.output_name;
  }
  function onOutKey(e: KeyboardEvent) {
    const input = e.currentTarget as HTMLTextAreaElement;
    if (e.key === "Enter") { e.preventDefault(); input.blur(); }
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      outDraft = single?.output_name ?? "";
      outEditing = false;
      input.blur();
    }
  }

  // ── Préréglage (ligne avec sélecteur ; même écriture que l'ancienne barre d'actions) ──
  const DEFAULT_PRESET = "";
  const allPresets = $derived(encoder.allEncodePresets());
  const globalLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Personnalisé");
  const editable = $derived(files.filter((f) => encoder.canSetFilePreset(f)));
  const presetIds = $derived(files.map((f) => { const st = encoder.filePresetState(f); return st.kind === "preset" ? st.preset.id : DEFAULT_PRESET; }));
  const presetValue = $derived(new Set(presetIds).size === 1 ? presetIds[0] : null);
  const presetLocked = $derived(encoder.encoding || editable.length === 0);
  function onPreset(v: string | null) {
    if (presetLocked || v === null) return;
    const id = v === DEFAULT_PRESET ? null : v;
    const n = encoder.setFilePreset(editable.map((f) => f.path), id);
    const label = id ? (allPresets.find((p) => p.id === id)?.label ?? id) : `Par défaut (${globalLabel})`;
    encoder.log(`Préréglage « ${label} » appliqué${files.length > 1 ? ` à ${n} fichier${n > 1 ? "s" : ""}` : ""}`, "success");
  }
</script>

{#if info && showInfo}
  <div class="info">
    <!-- En-tête : affiche TMDB (monogramme en repli) et identité de l'œuvre. -->
    <div class="info-top">
      {#if single}<WorkPoster title={info.title} files={[single]} size="lg" />{/if}
      <div class="info-text">
        <span class="info-title" title="{info.title} · double-clic pour copier" use:copyOnDblClick={{ text: () => info?.title ?? "", done: "Titre copié" }}>{info.title}</span>
        {#if info.sub}<span class="info-sub">{info.sub}</span>{/if}
        {#if info.tmdb}<p class="info-line" title={info.tmdb}><span class="info-tag">TMDB</span>{info.tmdb}</p>{/if}
        {#if info.output}<p class="info-line info-out" title={info.output}><span class="info-arrow" aria-hidden="true">→</span>{info.output}</p>{/if}
      </div>
    </div>
    <!-- Faits du fichier : grille libellé / valeur (deux paires par ligne si l'inspecteur est assez large). -->
    {#if facts.length > 0}
      <dl class="facts">
        {#each facts as fact (fact.label)}
          <div class="fact"><dt>{fact.label}</dt><dd title={fact.value}>{fact.value}</dd></div>
        {/each}
      </dl>
    {/if}
  </div>
{/if}

<div class="sum" role="list" aria-label="Résumé du fichier">
  {#each rows as r (r.id)}
    <div class="sum-item" role="listitem">
      {#if r.id === "kind"}
        <div class="sum-row sum-row--static">
          <span class="sum-label">{r.label}</span>
          <Select
            size="sm"
            class="sum-select"
            aria-label="Type de média"
            title={kindLocked ? (encoder.encoding ? "Indisponible pendant un encodage" : "Fichier en file, en cours, terminé ou pas encore analysé") : undefined}
            value={kindValue}
            placeholder="Mixte"
            disabled={kindLocked}
            onchange={onKind}
            options={[{ value: AUTO, label: `Auto (${autoLabel})` }, ...profileSelectOptions()]}
          />
        </div>
      {:else if r.id === "preset"}
        <div class="sum-row sum-row--static">
          <span class="sum-label">{r.label}</span>
          <Select
            size="sm"
            class="sum-select"
            aria-label="Préréglage"
            title={presetLocked ? (encoder.encoding ? "Indisponible pendant un encodage" : "Fichier en file, en cours ou terminé") : undefined}
            value={presetValue}
            placeholder="Mixte"
            disabled={presetLocked}
            onchange={onPreset}
            options={[{ value: DEFAULT_PRESET, label: `Par défaut (${globalLabel})` }, ...allPresets.map((p) => ({ value: p.id, label: p.label, hint: presetHint(p) }))]}
          />
        </div>
      {:else if r.id === "output" && single && r.tab}
        {@const tab = r.tab}
        <div class="sum-row sum-row--static sum-row--out">
          <div class="out-head">
            <span class="sum-label">{r.label}</span>
            <Button variant="ghost" size="sm" class="out-more" data-summary-row={r.id} aria-label="Détails du nom de sortie" title="Détails du nom de sortie (doublons, titre TMDB)" onclick={() => onopen(tab, r.id)}>
              <ChevronRight class="ico-sm" aria-hidden="true" />
            </Button>
          </div>
          <span class="out-field" class:out-field--locked={outLocked}>
            <Field
              size="sm"
              multiline
              rows={1}
              class="out-input"
              aria-label="Nom du fichier de sortie"
              title={outLocked ? (single.output_name ? "Nom verrouillé : fichier en cours d'encodage ou terminé" : "Disponible après l'analyse") : single.output_name + outExt}
              readonly={outLocked}
              spellcheck={false}
              autocomplete="off"
              bind:value={outDraft}
              onfocus={() => { if (!outLocked) outEditing = true; }}
              onblur={commitOut}
              onkeydown={onOutKey}
            />
            {#if outExt}<span class="out-ext">{outExt}</span>{/if}
          </span>
        </div>
      {:else if r.tab}
        {@const tab = r.tab}
        <Button variant="ghost" class="sum-row" data-summary-row={r.id} onclick={() => onopen(tab, r.id)}>
          <span class="sum-label">{r.label}</span>
          <span class="sum-value" class:sum-value--muted={r.muted} title={r.value}>{r.value}</span>
          <ChevronRight class="ico-sm sum-chev" aria-hidden="true" />
        </Button>
      {/if}
    </div>
  {/each}
</div>

<style>
  /* Bloc d'infos : en-tête (affiche + identité) puis grille de faits ; typographie et filets, pas de carte. */
  .info { display: flex; flex-direction: column; gap: var(--sp-5); padding: var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .info-top { display: flex; align-items: flex-start; gap: var(--sp-5); min-width: 0; }
  .info-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: var(--sp-2); padding-top: var(--sp-1); }
  .info-title {
    min-width: 0; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; line-clamp: 2;
    font-family: var(--font-display); font-size: var(--fs-md); font-weight: 600; line-height: 1.3; color: var(--color-text);
  }
  .facts { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-3) var(--sp-6); margin: 0; }
  .fact { display: grid; grid-template-columns: 4.5rem minmax(0, 1fr); align-items: baseline; gap: var(--sp-4); min-width: 0; }
  .fact dt { font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Valeurs groupées (4 lignes) : elles passent à la ligne plutôt que d'être coupées. */
  .fact dd { margin: 0; min-width: 0; overflow-wrap: anywhere; font-size: var(--fs-sm); line-height: 1.35; color: var(--color-text); font-variant-numeric: tabular-nums; }
  /* Inspecteur large : deux paires par ligne. */
  @container inspector (min-width: 460px) { .facts { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  .info-sub { flex: none; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .info-line { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-xs); color: var(--color-subtext); font-variant-numeric: tabular-nums; }
  .info-out { color: var(--color-text); }
  .info-arrow { margin-right: var(--sp-2); color: var(--color-subtext); }
  /* Source de l'info : libellé en texte (comme les badges de app.css), sans cadre. */
  .info-tag { margin-right: var(--sp-3); font-size: var(--fs-2xs); font-weight: 600; letter-spacing: 0.04em; color: var(--color-subtext2); }
  .sum { display: flex; flex-direction: column; padding: var(--sp-2) 0; }
  .sum-item { border-bottom: 1px solid var(--row-line); }
  .sum-item:last-child { border-bottom: 0; }
  .sum :global(.btn.sum-row),
  .sum-row--static {
    display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-4);
    width: 100%; min-height: 40px; height: auto; padding: var(--sp-2) var(--sp-4) var(--sp-2) var(--sp-5);
    border: 0; border-radius: 0; text-align: left; font-weight: 400; font-size: var(--fs-sm);
  }
  .sum-label { flex: none; width: 7.5rem; font-size: var(--fs-xs); color: var(--color-subtext); }
  .sum-value { flex: 1 1 auto; min-width: 0; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-text); font-variant-numeric: tabular-nums; }
  .sum-value--muted { color: var(--color-subtext); }
  .sum :global(.sum-chev) { flex: none; color: var(--color-subtext2); }
  .sum-row--static :global(.sum-select) { flex: 1 1 auto; min-width: 0; }
  /* Nom de sortie : libellé et › sur une ligne, puis le champ sur toute la largeur ; il grandit avec le nom (plusieurs
     lignes) pour que le nom entier reste lisible. Extension fixe alignée sur la dernière ligne. */
  .sum-row--out { flex-direction: column; align-items: stretch; gap: var(--sp-2); padding-top: var(--sp-3); padding-bottom: var(--sp-4); }
  .out-head { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); }
  /* Champ « plein » : le conteneur porte le voile, les coins et la bordure d'accent en saisie ; le texte (Field) est
     transparent dedans et l'extension, fixe, est une étiquette en bas à droite. */
  .out-field {
    min-width: 0; display: flex; align-items: flex-end; gap: var(--sp-3);
    padding: var(--sp-1) var(--sp-2) var(--sp-1) 0;
    background-color: var(--hover-veil); border: 1px solid transparent; border-radius: var(--radius-md);
    transition: background-color calc(0.12s * var(--motion-scale, 1)) var(--ease), border-color calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .out-field:not(.out-field--locked):hover { background-color: var(--pressed-veil); }
  .out-field:focus-within { background-color: var(--color-layer-0); border-color: var(--color-accent); }
  .out-field :global(.out-input) {
    flex: 1 1 auto; min-width: 0; min-height: var(--ctl-h-sm); resize: none; field-sizing: content;
    overflow-wrap: anywhere; font-variant-numeric: tabular-nums;
    background-color: transparent; border-color: transparent;
  }
  .out-field :global(.out-input:hover), .out-field :global(.out-input:focus) { background-color: transparent; border-color: transparent; box-shadow: none; }
  .out-field--locked :global(.out-input) { color: var(--color-subtext); }
  .out-ext {
    flex: none; margin-bottom: var(--sp-1); padding: 0 var(--sp-2); border-radius: var(--radius-sm);
    background: var(--pressed-veil); font-size: var(--fs-xs); line-height: 1.6; color: var(--color-subtext); font-variant-numeric: tabular-nums;
  }
  .sum-row--out :global(.out-more) { flex: none; margin-right: calc(-1 * var(--sp-2)); padding-inline: var(--sp-2); color: var(--color-subtext2); }
</style>
