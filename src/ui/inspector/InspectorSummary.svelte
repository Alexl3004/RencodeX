<!--
  InspectorSummary — onglet Résumé de l'inspecteur (fiche média, maquette 5) : ce que vous obtenez, puis ce que vous
  pouvez changer. Le titre, l'année et la durée sont dans la tête de l'inspecteur (InspectorHeader).
  Premier bloc, selon l'étape du fichier :
  · à encoder : taille prévue en grand, vidéo, audio et sous-titres de la sortie, puis les points à vérifier ;
  · en cours : avancement en grand à la même place, vitesse, taille écrite, place dans le lot ;
  · terminé : taille obtenue, gain, durée, vérification, et les actions sur le résultat ;
  · échec : le rapport court (ResultReport), cause comprise ;
  · plusieurs fichiers : les totaux.
  Puis les valeurs modifiables sur place, avec les mêmes actions qu'ailleurs :
  · Préréglage (`encoder.setFilePreset`) et réglages du fichier (`fileSettingsUi`) ;
  · Type : « Auto (détecté) » + types (`encoder.setContentKind` + `setAnimation`, comme Configuration) ;
  · Nom de sortie (fichier unique) : Entrée ou sortie du champ = valider, Échap = annuler (`encoder.renameFile` ;
    verrouillé pendant l'encodage et une fois terminé : `isNameLocked`).
  Destination : la bibliothèque si le tri range le fichier (`preview_library_path`, calculé par Rust), sinon le dossier de
  sortie ; indicateur « nouveau » (`dirs_exist`), Ctrl+clic ouvre le dossier, double-clic le crée d'abord au besoin.
  `fiche` : case Sortie de la fiche détaillée (sections compactes de `summarySections`, blocs du nom, source du titre).
-->
<script lang="ts">
  import { AUTO_TYPE, autoMediaTypeOf, isMediaTypeId, isTypeForced, mediaTypeLabel, mediaTypeName, mediaTypeOf, mediaTypeOptions } from "#lib/stores/files/personalVideo";
  import { invoke } from "@tauri-apps/api/core";
  import { Folder, FolderPlus, Settings2 } from "@lucide/svelte";
  import { Button, Field, FolderLink, Select } from "#components/base";
  import { revealPath } from "#lib/revealPath";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { isOptimized, isSuspect, isTruncated, TRUNCATED_HINT } from "#lib/stores/encoding/resultVerdict";
  import { VIDEO_KEPT_LABEL, videoKeptReason } from "#lib/stores/encoding/sizeGuard";
  import { lighterCrf, reencodeBlockedReason } from "#lib/stores/encoding/reencode";
  import { libraryJobFor } from "#lib/stores/encoding/librarySort";
  import type { LibraryPreview } from "#lib/stores/types";
  import { isNameLocked } from "#lib/stores/files/outputName";
  import { isProfileKey } from "#lib/stores/encoding/contentProfiles";
  import { overridesFromProfileKey, profileSelectOptions } from "#lib/inspector/profileOverrides";
  import type { AppFile } from "#lib/stores/types";
  import { fileFacts, infoBlock, langCounts, longClock, summarySections } from "#lib/inspector/inspectorSummary";
  import { encodeSummary } from "#lib/stores/encoding/profileRecap";
  import { outputTrackViews } from "#lib/inspector/outputTrackViews";
  import { detectionMarker } from "#lib/fileTable/rowSignals";
  import { codecShortLabel } from "#lib/fileTable/rowSignals";
  import { formatSize, formatTime } from "#lib/utils";
  import { resolutionCell } from "#lib/fileTable/rowModel";
  import Num from "#components/Num.svelte";
  import { appLog } from "#lib/stores/app/appLog";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { sortAlerts } from "#lib/inspector/apercuModel";
  import { externalSubRows } from "#lib/inspector/externalSubsModel";
  import { fileAlerts } from "#lib/inspector/fileAlerts";
  import { liveProgress } from "#lib/inspector/liveModel";
  import { reportActions } from "#lib/inspector/resultReportModel";
  import { keptText, roughClock, sizeTotal, videoCounts, videoText } from "#lib/inspector/summaryText";
  import { clock } from "#lib/encoding/batchTimeline";
  import { doneRatio, encodedSoFar } from "#lib/encoding/renderModel";
  import { LOW_GAIN_LABEL, estimateNote } from "#lib/fileTable/outputEstimate";
  import { batchRun } from "#lib/stores/encoding/batchRun.svelte";
  import { fileEstimates } from "#lib/stores/encoding/fileEstimates.svelte";
  import { formatQualityShort } from "#lib/stores/encoding/qualityMetric";
  import { sizeSummary } from "#lib/stores/encoding/resultSummary";
  import { open as openDialog } from "@tauri-apps/plugin-dialog";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { settingsConfig } from "#lib/stores/app/settingsConfig.svelte";
  import { CUSTOM_LABEL, CUSTOM_PRESET } from "#lib/stores/encoding/filePreset";
  import { fileSettingsUi } from "#lib/stores/encoding/fileSettingsUi.svelte";
  import { rowFlash } from "#lib/stores/app/rowFlash.svelte";
  import { startRecapUi } from "#lib/stores/encoding/startRecapUi.svelte";
  import { activeLangs, effectiveLangs } from "#lib/fileTable/langs";
  import { detectProfileKey, PROFILE_LABELS } from "#lib/stores/encoding/contentProfiles";
  import { presetLabel } from "#lib/stores/encoding/progressView";
  import { filePresetCell, presetCodecBadge, presetSelectOptions } from "#lib/stores/encoding/filePreset";
  import { effectiveOutputDir } from "#lib/stores/files/outputDir";
  import { VERIFY_STATUS_LABEL, verifyHeadline } from "#lib/stores/encoding/verify";
  import { langName } from "#lib/stores/naming";
  import ConfigSection from "./ConfigSection.svelte";
  import OutputNameField from "./OutputNameField.svelte";
  import ResultReport from "./ResultReport.svelte";
  import ConfigRow from "./ConfigRow.svelte";
  import { Segmented } from "#components/base";
  import { nameTokens } from "#lib/inspector/nameTokens";
  import { TITLE_SOURCE_CHOICES } from "#lib/stores/tmdbNaming";
  import { namingSourceView } from "#lib/inspector/namingTmdbView";
  import { detectionSettings } from "#lib/stores/prefs/detectionSettings.svelte";

  let { files, detectionVisible, fiche = false }: {
    /** Fichiers ciblés (1 = résumé du fichier, plusieurs = valeurs agrégées). */
    files: AppFile[];
    detectionVisible: boolean;
    /** Case « Sortie » de la fiche détaillée : ni taille prévue ni pistes conservées (la fiche
     *  les montre ailleurs) ; sous le nom de sortie, ses blocs (origine de chaque bloc) et la source du titre. */
    fiche?: boolean;
  } = $props();

  const single = $derived(files.length === 1 ? files[0] : null);
  // Fiche : blocs du nom et source du titre (mêmes calculs que l'onglet Nom de sortie).
  const sourceOptions = TITLE_SOURCE_CHOICES.map((c) => ({
    id: c.value,
    label: c.value === "file" ? "Fichier" : c.value === "tmdb_exact" ? "TMDB exacte" : "TMDB proche",
  }));
  const tokens = $derived.by(() => {
    if (!fiche || !single?.output_name) return [];
    const src = namingSourceView(single, encoder.titleSource, detectionSettings.active);
    return nameTokens(single.output_name, { seasonEpisode: single.cleaned?.season_episode, titleFromTmdb: src?.state === "used", separator: encoder.tagSeparator });
  });
  /** Valeur commune à tous les fichiers, sinon « Mixte ». */
  const common = (values: string[]) => (new Set(values).size === 1 ? values[0] : "Mixte");
  const analysed = (f: AppFile) => f.status !== "pending" && f.status !== "analysing" && f.status !== "error";

  /** Langues conservées d'un type (même règle que la colonne Langues de la file). */
  function keptLangs(f: AppFile, type: "audio" | "subtitle"): string[] {
    const all = effectiveLangs(f, type, encoder.audioOverrides, encoder.subOverrides);
    const sel = type === "audio" ? (encoder.audioSelFor(f)) : (encoder.subSelFor(f));
    const overrides = type === "audio" ? encoder.audioOverrides[f.path] : encoder.subOverrides[f.path];
    const kept = activeLangs(f, type, sel, overrides, encoder.trackEdits[f.path]);
    return all.filter((l) => kept.has(l));
  }
  /** Vues des pistes de la sortie : même contexte que l'onglet Pistes. */
  const trackViews = outputTrackViews;

  const kindOf = (f: AppFile): string => mediaTypeLabel(f);
  const CONFIDENCE: Record<string, string> = { exact: "fiche exacte", close: "fiche proche", ambiguous: "fiche ambiguë" };
  /** Origine du type détecté : base TMDB (et fiabilité), correction manuelle, ou estimation d'après le nom et les pistes. */
  function detectionOf(f: AppFile): string {
    const m = detectionMarker(f);
    if (m?.icon === "confirmed") return ["TMDB", CONFIDENCE[f.remote_kind?.confidence ?? ""] ?? ""].filter(Boolean).join(" · ");
    if (m?.icon === "edited") return "Corrigé à la main";
    if (m?.icon === "unverified") return "Non vérifié · TMDB injoignable";
    return "Estimé d'après le nom et les pistes";
  }
  function verifyOf(f: AppFile): string | null {
    if (f.status !== "done") return null;
    const v = f.result?.verify;
    return v ? VERIFY_STATUS_LABEL[v.status] : "Non vérifié";
  }

  // Préréglage : nom seulement (même cellule que la file).
  const globalLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Personnalisé");
  const presetOf = (f: AppFile): string => filePresetCell(encoder.filePresetState(f), globalLabel, null).text;
  /** Origine déjà lisible dans le bloc d'infos (ligne « TMDB · … · fiche exacte ») : pas de ligne Origine en double. */
  const originInInfo = (f: AppFile) => !!info?.tmdb && detectionMarker(f)?.icon === "confirmed";

  // ── Destination : tri en bibliothèque (aperçu Rust, même appel que l'onglet Sortie) ──
  let libPreview = $state<LibraryPreview | null>(null);
  let libSeq = 0;
  $effect(() => {
    const f = single;
    if (!f || !analysed(f)) { libPreview = null; return; }
    const job = libraryJobFor($state.snapshot(f), $state.snapshot(encoder.librarySort));
    const mine = ++libSeq;
    invoke<LibraryPreview>("preview_library_path", { job, fileName: f.output_name || f.filename })
      .then((r) => { if (mine === libSeq) libPreview = r; })
      .catch(() => { if (mine === libSeq) libPreview = null; });
  });
  /** Dossier de rangement (le dossier, pas le fichier) ; `null` = la sortie reste dans le dossier de sortie. */
  const libraryDir = $derived.by(() => {
    if (libPreview?.status !== "ok") return null;
    if (libPreview.dir) return libPreview.dir;
    const p = libPreview.path ?? "";
    const i = Math.max(p.lastIndexOf("\\"), p.lastIndexOf("/"));
    return i > 0 ? p.slice(0, i) : null;
  });
  const libraryNote = $derived(
    libPreview?.status === "kept" && encoder.librarySort.enabled ? `Non trié : ${libPreview.reason ?? "réglage incomplet"}` : null,
  );
  // Fichier terminé : le dossier où la sortie a réellement été écrite (ou rangée).
  const doneDir = $derived(single?.status === "done" ? (single.result?.output_path?.replace(/[\\/][^\\/]*$/, "") ?? null) : null);
  /** Dossier où la sortie arrivera (bibliothèque si rangée, sinon dossier de sortie) ; terminé : là où elle est. */
  const dest = $derived(single ? (doneDir ?? libraryDir ?? effectiveOutputDir(single, encoder.outputDir)) : "");
  /** Existence du dossier de destination ; `null` = pas encore connue (aucun indicateur). */
  let destExists = $state<boolean | null>(null);
  $effect(() => {
    const d = dest;
    destExists = null;
    if (!d) return;
    let stale = false;
    void invoke<boolean[]>("dirs_exist", { paths: [d] })
      .then((r) => { if (!stale) destExists = !!r[0]; })
      .catch(() => {});
    return () => { stale = true; };
  });
  /** Menu du chemin : changer le dossier, tant que la sortie n'est ni faite ni rangée ailleurs par la bibliothèque. */
  const destItems = $derived.by(() => {
    const f = single;
    if (!f || libraryDir || encoder.encoding || !encoder.canSetFileOutputDir(f)) return [];
    return [
      { label: "Changer pour ce fichier…", onclick: () => void pickFileDir(f) },
      { label: "Changer pour toutes les prochaines vidéos…", onclick: () => void settingsConfig.pickOutputDir() },
    ];
  });
  async function pickFileDir(f: AppFile) {
    const dir = await openDialog({ directory: true, title: "Dossier de cette vidéo", defaultPath: dest || undefined });
    if (typeof dir !== "string" || !dir) return;
    encoder.recordHistory(`Dossier de sortie de « ${f.filename} »`);
    encoder.setFileOutputDir([f.path], dir);
    encoder.log(`Dossier de sortie de « ${f.filename} » : ${dir}`, "success");
  }
  /** Ouvrir le dossier, en le créant d'abord s'il n'existe pas encore (comme la revue avant encodage). */
  async function openDest() {
    if (!dest) return;
    if (destExists === false) {
      try {
        await invoke("create_dir", { path: dest });
        destExists = true;
      } catch (e) {
        notice.show(`Dossier non créé : ${String(e)}`);
        return;
      }
    }
    void revealPath(dest);
  }

  const sections = $derived(
    summarySections(
      single
        ? {
            kind: kindOf(single),
            detection: detectionVisible && !originInInfo(single) ? detectionOf(single) : null,
            tracks: analysed(single) && single.streams.length > 0 ? trackViews(single) : null,
            outputName: single.output_name ? single.output_name + single.output_ext : null,
            outputEditable: true,
            outputDir: effectiveOutputDir(single, encoder.outputDir) || null,
            libraryDir,
            libraryNote,
            preset: presetOf(single),
            encode: encodeSummary(encoder.fileSettings(single)),
            verify: verifyOf(single),
            finished: single.status === "done" ? { outputPath: single.result?.output_path ?? null } : null,
          }
        : {
            kind: common(files.map(kindOf)),
            detection: detectionVisible ? common(files.map(detectionOf)) : null,
            tracks: null,
            tracksAggregate: files.some(analysed)
              ? {
                  audio: langCounts(files.filter(analysed).map((f) => keptLangs(f, "audio"))),
                  subs: langCounts(files.filter(analysed).map((f) => keptLangs(f, "subtitle"))),
                }
              : null,
            outputName: "Propre à chaque fichier",
            outputDir: common(files.map((f) => effectiveOutputDir(f, encoder.outputDir) || "—")),
            preset: common(files.map(presetOf)),
            verify: files.some((f) => f.status === "done") ? common(files.map((f) => verifyOf(f) ?? "Pas terminé")) : null,
          },
    ),
  );

  const info = $derived(
    single && single.status !== "pending" && single.status !== "analysing"
      ? infoBlock({
          remote: single.remote_kind ?? null,
          cleanedTitle: single.cleaned?.title ?? "",
          cleanedYear: single.cleaned?.year ?? "",
          seasonEpisode: single.cleaned?.season_episode ?? "",
          outputName: single.output_name,
          general: [],
        })
      : null,
  );

  // ── Ce que vous obtenez ──
  const targetOf = (f: AppFile) => f.result?.size_guard?.video_kept ? null : presetCodecBadge(encoder.fileSettings(f));
  const estimate = $derived(single ? fileEstimates.forFile(single) : null);
  const eta = $derived(single ? batchRun.eta.get(single.path) : undefined);
  const views = $derived(single && analysed(single) && single.streams.length > 0 ? trackViews(single) : null);
  /** Vidéo, audio et sous-titres de la sortie, en clair ; l'infobulle donne la source et les réglages exacts. */
  const media = $derived.by(() => {
    if (!single || !views) return null;
    const enc = encodeSummary(encoder.fileSettings(single));
    const source = fileFacts(single).map((x) => `${x.label} : ${x.value}`).join("\n");
    return {
      video: videoText(targetOf(single), codecShortLabel(single), resolutionCell(single)),
      videoTitle: [`Source\n${source}`, `Encodage\n${[enc.line, enc.sub].filter(Boolean).join(" · ")}`].join("\n\n"),
      audio: keptText(views, "audio"),
      subs: keptText(views, "subtitle", externalSubRows(single.external_subs, langName).map((r) => (r.lang === "—" ? "Langue inconnue" : r.lang))),
    };
  });
  const alerts = $derived(single && !fiche ? sortAlerts(fileAlerts(single)).filter((a) => a.id !== "error") : []);

  // En cours : mêmes sources que la ligne de la file et la carte du lot en cours.
  const live = $derived(single?.status === "encoding" ? liveProgress(single, encoder.progress) : null);
  const written = $derived(live && single ? encodedSoFar(encoder.progress, single.size_mb, doneRatio(encoder.files)) : null);

  // Terminé : tailles réelles et actions sur le résultat.
  const result = $derived(single?.status === "done" ? (single.result ?? null) : null);
  const sizes = $derived(single && result ? sizeSummary(single) : null);
  const quality = $derived(result ? formatQualityShort(result.quality_metric, result.quality_score) : "");
  const actions = $derived(single && result ? reportActions(single, { encoding: encoder.encoding, outputDir: encoder.outputDir }) : null);
  async function copyOutputPath(path: string) {
    try {
      await navigator.clipboard.writeText(path);
      notice.show("Chemin copié");
    } catch {
      appLog("Impossible d'accéder au presse-papiers", "warn");
      notice.show("Copie impossible : presse-papiers indisponible");
    }
  }

  // Plusieurs fichiers : totaux.
  const totals = $derived.by(() => {
    if (single || fiche) return null;
    const ok = files.filter(analysed);
    const count = (type: "audio" | "subtitle") => langCounts(ok.map((f) => keptLangs(f, type).map(langName)));
    return {
      size: sizeTotal(files.map((f) => {
        const done = f.status === "done" && (f.result?.encoded_mb ?? 0) > 0;
        const e = done ? null : fileEstimates.forFile(f);
        return { sourceMb: f.result?.original_mb || f.size_mb, done, outMb: done ? f.result!.encoded_mb : !e ? null : e.kind === "encode" ? e.expectedMb : e.sourceMb };
      })),
      video: videoCounts(ok.map(targetOf)),
      audio: count("audio") || "Aucune",
      subs: count("subtitle") || "Aucun",
    };
  });
  /** Lecture seule : l'encodage est lancé ou fini, les réglages du fichier ne changent plus. */
  const frozen = $derived(!!single && (single.status === "encoding" || single.status === "done"));
  /** Nom réel de la sortie d'un fichier terminé (peut avoir été numéroté), sinon le nom prévu. */
  const frozenName = $derived(single?.result?.output_path?.split(/[\\/]/).pop() || (single ? single.output_name + single.output_ext : ""));

  // ── Type (sélecteur ; setMediaType) ──
  const AUTO = AUTO_TYPE;
  const kindEditable = $derived(files.filter((f) => encoder.canSetContentKind(f)));
  const kindValues = $derived(files.map((f) => (isTypeForced(f) ? mediaTypeOf(f) : AUTO)));
  const kindValue = $derived(new Set(kindValues).size === 1 ? kindValues[0] : null);
  /** Lot en cours ; pendant la revue rien n'est lancé : type et préréglage s'y changent encore. */
  const running = $derived(encoder.encoding && !startRecapUi.current);
  const kindLocked = $derived(running || kindEditable.length === 0);
  const autoLabel = $derived(single ? mediaTypeName(autoMediaTypeOf(single)) : "détecté");
  function onKind(v: string | null) {
    if (kindLocked || v === null) return;
    const paths = kindEditable.map((f) => f.path);
    if (v !== AUTO && !isMediaTypeId(v)) return;
    encoder.setMediaType(paths, v);
    // Sélection multiple : les lignes touchées s'éclairent un instant dans la file.
    if (paths.length > 1) rowFlash.mark(paths);
  }

  // ── Préréglage (sélecteur, nom seulement) ──
  const DEFAULT_PRESET = "";
  const allPresets = $derived(encoder.allEncodePresets());
  // Indication à droite de chaque option : ce que fait le préréglage (« H.265 · CQ 28 · P5 », « copie vidéo »).
  const presetOptions = $derived(presetSelectOptions(allPresets, globalLabel));
  const presetEditable = $derived(files.filter((f) => encoder.canSetFilePreset(f)));
  const presetIds = $derived(files.map((f) => { const st = encoder.filePresetState(f); return st.kind === "preset" ? st.preset.id : st.kind === "custom" ? CUSTOM_PRESET : DEFAULT_PRESET; }));
  const presetValue = $derived(new Set(presetIds).size === 1 ? presetIds[0] : null);
  const settingsReason = $derived(fileSettingsUi.blockedReason(files));
  const presetLocked = $derived(running || presetEditable.length === 0);
  function onPreset(v: string | null) {
    if (presetLocked || v === null) return;
    const id = v === DEFAULT_PRESET ? null : v;
    const n = encoder.setFilePreset(presetEditable.map((f) => f.path), id);
    if (presetEditable.length > 1) rowFlash.mark(presetEditable.map((f) => f.path));
    const label = id ? (allPresets.find((p) => p.id === id)?.label ?? id) : `Par défaut (${globalLabel})`;
    encoder.log(`Préréglage « ${label} » appliqué${files.length > 1 ? ` à ${n} fichier${n > 1 ? "s" : ""}` : ""}`, "success");
  }
</script>

{#snippet kindCtl()}
  <Select
    class="sum-select"
    aria-label="Type de média"
    title={kindLocked ? (running ? "Indisponible pendant un encodage" : "Fichier en file, en cours, terminé ou pas encore analysé") : undefined}
    value={kindValue}
    placeholder="Mixte"
    disabled={kindLocked}
    onchange={onKind}
    options={[{ value: AUTO, label: `Auto (${autoLabel})` }, ...mediaTypeOptions()]}
  />
{/snippet}

{#snippet presetCtl()}
  <span class="sum-preset">
  <Select
    class="sum-select"
    aria-label="Préréglage"
    title={presetLocked ? (running ? "Indisponible pendant un encodage" : "Fichier en file, en cours ou terminé") : undefined}
    value={presetValue}
    placeholder={presetValue === CUSTOM_PRESET ? CUSTOM_LABEL : "Mixte"}
    disabled={presetLocked}
    onchange={onPreset}
    options={presetOptions}
  />
  <Button variant="ghost" size="sm" class="sum-tune" aria-label="Paramètres d'encodage" disabled={!!settingsReason}
    title={settingsReason ?? "Modifier les paramètres d'encodage sans créer de préréglage"} onclick={() => fileSettingsUi.open(files)}>
    <Settings2 class="ico-sm" aria-hidden="true" />
  </Button>
  </span>
{/snippet}

{#snippet nameCtl()}
  {#if single}<OutputNameField file={single} />{/if}
{/snippet}

{#snippet destCtl()}
  <span class="dest">
    {#if destExists === false}
      <span class="dir dir--new" title="Le dossier n'existe pas encore : il sera créé au lancement"><FolderPlus class="ico-sm" aria-hidden="true" /><span>nouveau</span></span>
    {:else}
      <span class="dir dir--ok" role="img" aria-label={destExists ? "Dossier existant" : "Dossier"} title={destExists ? "Le dossier existe déjà" : undefined}><Folder class="ico-sm" /></span>
    {/if}
    <span class="dest-path">
      <FolderLink class="dest-link" path={dest} items={destItems} onopen={() => void openDest()} title={destExists === false ? `${dest}\nSera créé au lancement` : dest}>{@const cut = Math.max(dest.lastIndexOf("\\"), dest.lastIndexOf("/"))}<span class="dest-head">{cut > 0 ? dest.slice(0, cut) : dest}</span>{#if cut > 0}<span class="dest-tail">{dest.slice(cut)}</span>{/if}</FolderLink>
    </span>
  </span>
{/snippet}

{#snippet mediaRows()}
  {#if media}
    <ConfigRow label="Vidéo" title={media.videoTitle}>{media.video.text}{#if media.video.note}<span class="dim">, {media.video.note}</span>{/if}</ConfigRow>
    <ConfigRow label="Audio">{media.audio.kept}{#if media.audio.removed}{" "}<span class="dim">({media.audio.removed})</span>{/if}</ConfigRow>
    <ConfigRow label="Sous-titres">{media.subs.kept}{#if media.subs.removed}{" "}<span class="dim">({media.subs.removed})</span>{/if}</ConfigRow>
  {/if}
{/snippet}

{#if fiche}
<div class="sum sum--fiche" aria-label="Résumé">
  {#if single && (single.status === "done" || single.status === "error")}
    <section class="sum-report" aria-label="Résultat"><ResultReport file={single} compact /></section>
  {/if}
  {#each sections.filter((x) => !x.tracks) as s (s.id)}
    <ConfigSection title={s.title} aside={s.aside} flush>
      {#each s.rows as r (r.label)}
        {#if r.edit === "kind"}
          <ConfigRow label={r.label}>
            {@render kindCtl()}
          </ConfigRow>
        {:else if r.edit === "preset"}
          <ConfigRow label={r.label}>
            {@render presetCtl()}
          </ConfigRow>
        {:else if r.edit === "output" && single?.output_name}
          <ConfigRow label={r.label}>
            {@render nameCtl()}
          </ConfigRow>
          {#if tokens.length > 0}
            <ConfigRow label="">
              <span class="tokens" aria-label="Blocs du nom de sortie">
                {#each tokens as t, i (i)}<span class="token" title="{t.text} · {t.origin}">{t.label}<span class="token-src">{t.origin}</span></span>{/each}
              </span>
            </ConfigRow>
          {/if}
          <ConfigRow label="Titre retenu">
            <Segmented options={sourceOptions} value={encoder.titleSource} label="Source du titre du nom de sortie" fill onchange={(v) => encoder.setTitleSource(v)} />
          </ConfigRow>
        {:else if r.dir && single && dest}
          <ConfigRow label={r.label}>
            {@render destCtl()}
          </ConfigRow>
        {:else if r.oneLine}
          <ConfigRow label={r.label} title={r.value}><span class="sum-one-line">{r.value}</span></ConfigRow>
        {:else if r.sub}
          <ConfigRow label={r.label}><span class="sum-val">{r.value}</span><span class="sum-sub">{r.sub}</span></ConfigRow>
        {:else}
          <ConfigRow label={r.label} value={r.value} muted={r.muted} />
        {/if}
      {/each}
    </ConfigSection>
  {/each}
</div>
{:else}
<div class="sum" aria-label="Résumé">
  {#if single?.status === "encoding"}
    <ConfigSection flush>
      <ConfigRow label="Encodage">
        <span class="big">{#if live}<Num value={live.percent} decimals={0} suffix=" %" />{:else}—{/if}</span>
        {#if encoder.paused}<span class="warn">en pause</span>{:else if live?.remainingFile != null}<span class="dim">{longClock(live.remainingFile)} restantes</span>{/if}
      </ConfigRow>
      <ConfigRow label="Vitesse">{#if live?.speedKnown}<Num value={live.speed} decimals={1} suffix="×" locales="fr-FR" />{:else}<span class="dim">Mesure en cours</span>{/if}</ConfigRow>
      {#if written?.doneMb != null}
        <ConfigRow label="Écrit">{formatSize(written.doneMb, 0)}{#if written.totalMb != null}{" "}<span class="dim">sur ≈ {formatSize(written.totalMb, 0)}</span>{/if}
          {#if written.totalMb != null && encoder.sizeGuardMode === "keep" && written.totalMb >= single.size_mb && encoder.fileSettings(single).videoMode !== "copy"}
            <span class="size-note dim">Plus lourd que l'original : la vidéo d'origine sera sans doute gardée.</span>
          {/if}
        </ConfigRow>
      {/if}
      {#if live?.position}
        <ConfigRow label="Lot">{live.position.replace(" / ", " sur ")}{#if live.remainingTotal != null}{" "}<span class="dim">{roughClock(live.remainingTotal)} restantes</span>{/if}</ConfigRow>
      {/if}
    </ConfigSection>
    {#if media}<ConfigSection flush>{@render mediaRows()}</ConfigSection>{/if}
  {:else if single && result && sizes}
    <ConfigSection flush>
      <ConfigRow label="Taille"><span class="big">{sizes.after || "—"}</span> <span class="dim">au lieu de {sizes.before}</span></ConfigRow>
      {#if result.original_mb > 0 && result.encoded_mb > 0}
        {#if isSuspect(result)}
        <ConfigRow label="À vérifier"><span class="warn">{isTruncated(result) ? `${TRUNCATED_HINT}. Gardez-la tant que vous n'avez pas regardé la nouvelle.` : "La vérification a échoué. Voir l'onglet Vérification."}</span></ConfigRow>
        {:else if isOptimized(result)}
        <ConfigRow label="Gain">{VIDEO_KEPT_LABEL}<span class="size-note dim">{videoKeptReason(result.size_guard!)}.</span></ConfigRow>
        {:else}
        <ConfigRow label="Gain"><span class={sizes.heavier ? "warn" : "good"}>{sizes.delta}</span>{#if sizes.heavier}{" "}<span class="dim">plus lourd que la source</span>{/if}</ConfigRow>
        {/if}
      {/if}
      {#if (result.encode_secs ?? 0) > 0}<ConfigRow label="Encodé en" value={(result.encode_secs ?? 0) < 1 ? "moins d'une seconde" : longClock(result.encode_secs ?? 0)} />{/if}
      <ConfigRow label="Vérification">
        {#if result.verify}
          <span class={result.verify.status === "ok" ? "good" : result.verify.status === "warning" ? "warn" : "bad"}>{verifyHeadline(result.verify)}</span>
        {:else}<span class="dim">Non demandée</span>{/if}
      </ConfigRow>
      {#if quality}<ConfigRow label="Qualité" value={quality} />{/if}
      <div class="acts" role="group" aria-label="Actions sur le résultat">
        {#if actions?.openDestination.visible}
          <Button size="sm" variant="secondary" disabled={!actions.openDestination.path} title={actions.openDestination.title}
            onclick={() => { const p = actions?.openDestination.path; if (p) void revealPath(p); }}>Ouvrir le dossier</Button>
        {/if}
        {#if actions?.copyPath.visible}
          <Button size="sm" variant="ghost" disabled={!actions.copyPath.path} title={actions.copyPath.title}
            onclick={() => { const p = actions?.copyPath.path; if (p) void copyOutputPath(p); }}>Copier le chemin</Button>
        {/if}
        {#if single && isOptimized(result) && !reencodeBlockedReason(result, encoder.encoding)}
          <Button size="sm" variant="ghost" title={`Relance ce fichier avec une qualité plus basse (CQ ${lighterCrf(encoder.fileSettings(single).crf)}), après la revue`}
            onclick={() => { if (single) void encoder.reencodeFile(single.path, { crf: lighterCrf(encoder.fileSettings(single).crf) }); }}>Réduire quand même (qualité plus basse)</Button>
        {/if}
        <Button size="sm" variant="ghost" title="Débits, durées et sort de la source (Avancé › Rapport et fichier source)" onclick={() => inspector.setActiveTab("infos")}>Rapport complet</Button>
      </div>
    </ConfigSection>
    {#if media}<ConfigSection flush>{@render mediaRows()}</ConfigSection>{/if}
  {:else if single}
    {#if single.status === "error"}<section class="sum-report" aria-label="Résultat"><ResultReport file={single} compact /></section>{/if}
    <ConfigSection flush>
      <ConfigRow label="Taille" title={estimate?.kind === "encode" ? `Estimation : ${estimate.basis}` : undefined}>
        {#if estimate?.kind === "encode"}
          <span class="big">≈ {formatSize(estimate.expectedMb, 0)}</span> <span class={estimate.gainPct > 0 ? "warn" : "dim"}>au lieu de {formatSize(estimate.sourceMb)}</span>
        {:else}
          <span class="big">{single.size_mb > 0 ? formatSize(single.size_mb) : "—"}</span>
          <span class="dim">{estimate?.kind === "copy" ? "quasi inchangée" : estimate?.kind === "lowGain" ? LOW_GAIN_LABEL : "aujourd'hui"}</span>
        {/if}
        {#if estimateNote(estimate)}<span class="size-note dim">{estimateNote(estimate)}</span>{/if}
      </ConfigRow>
      {@render mediaRows()}
      {#if eta !== undefined && encoder.encoding && !encoder.paused}<ConfigRow label="Départ prévu" value="vers {clock(eta)}" />{/if}
      <!-- Pourquoi la taille ne bouge pas, et comment la réduire (sinon « Lancer » semble ne rien faire). -->
      {#if estimate?.kind === "copy"}
        <p class="note">La vidéo est copiée sans réencodage. Choisissez un préréglage d'encodage pour gagner de la place.</p>
      {:else if !estimate && single.status === "ready"}
        <p class="note">La taille prévue s'affichera après un premier encodage comparable.</p>
      {/if}
      {#each alerts as a (a.id)}
        {#if a.trackIndex != null}
          <Button variant="bare" class="alert alert--{a.tone}" title="Ouvrir l'onglet Pistes" onclick={() => inspector.setActiveTab("pistes")}>{a.text}</Button>
        {:else}<p class="alert alert--{a.tone}">{a.text}</p>{/if}
      {/each}
    </ConfigSection>
  {:else if totals}
    <ConfigSection flush>
      <ConfigRow label="Taille">
        {#if totals.size.outMb !== null && !totals.size.real && Math.abs(totals.size.outMb - totals.size.sourceMb) < totals.size.sourceMb * 0.01}
          <span class="big">{formatSize(totals.size.sourceMb)}</span> <span class="dim">quasi inchangée</span>
        {:else if totals.size.outMb !== null}
          <span class="big">{totals.size.real ? "" : "≈ "}{formatSize(totals.size.outMb, totals.size.outMb < 1024 ? 0 : undefined)}</span> <span class="dim">au lieu de {formatSize(totals.size.sourceMb)}</span>
        {:else}
          <span class="big">{formatSize(totals.size.sourceMb)}</span> <span class="dim">aujourd'hui</span>
        {/if}
      </ConfigRow>
      {#if totals.video}<ConfigRow label="Vidéo" value={totals.video} />{/if}
      <ConfigRow label="Audio" value={totals.audio} />
      <ConfigRow label="Sous-titres" value={totals.subs} />
      {#if files.some((f) => f.status === "done")}<ConfigRow label="Vérification" value={common(files.map((f) => verifyOf(f) ?? "Pas terminé"))} />{/if}
    </ConfigSection>
  {/if}

  {#if frozen && single}
    <ConfigSection flush>
      <ConfigRow label="Préréglage" value={presetOf(single)} />
      <ConfigRow label="Nom" title={frozenName}><span class="one-line">{frozenName}</span></ConfigRow>
      <ConfigRow label={libraryDir && !doneDir ? "Bibliothèque" : "Dossier"}>{@render destCtl()}</ConfigRow>
    </ConfigSection>
  {:else}
    <ConfigSection title={single ? undefined : `Pour les ${files.length} fichiers`} flush>
      <ConfigRow label="Préréglage">{@render presetCtl()}</ConfigRow>
      <ConfigRow label="Type">{@render kindCtl()}</ConfigRow>
      {#if !single}<ConfigRow label="Dossier" value={common(files.map((f) => effectiveOutputDir(f, encoder.outputDir) || "Non défini"))} />{/if}
    </ConfigSection>
    {#if single}
      <ConfigSection flush>
        {#if single.output_name}<ConfigRow label="Nom">{@render nameCtl()}</ConfigRow>{/if}
        {#if dest}<ConfigRow label={libraryDir ? "Bibliothèque" : "Dossier"}>{@render destCtl()}</ConfigRow>
        {:else}<ConfigRow label="Dossier" value="Non défini" muted />{/if}
        {#if !libraryDir && libraryNote}<ConfigRow label="Bibliothèque" value={libraryNote} muted />{/if}
      </ConfigSection>
    {/if}
  {/if}
</div>
{/if}

<style>
  /* Chiffre à retenir (taille, avancement) : seul élément de grande taille du Résumé. */
  .big { font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.2; font-variant-numeric: tabular-nums; }
  .dim { color: var(--color-subtext); }
  .good { color: var(--color-success); }
  .warn { color: var(--color-warning); }
  .bad { color: var(--color-danger); }
  .one-line { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; user-select: text; }
  .size-note { display: block; font-size: var(--fs-xs); }
  .note { margin: 0; padding: var(--sp-2) var(--sp-6); font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  /* Point à vérifier : une phrase sur toute la largeur ; cliquable quand il porte sur une piste. */
  .alert, .sum :global(.btn-bare.alert) { margin: 0; padding: var(--sp-2) var(--sp-6); font-size: var(--fs-xs); line-height: 1.5; text-align: left; white-space: normal; color: var(--color-warning); }
  .sum :global(.btn-bare.alert) { display: block; width: 100%; }
  .sum :global(.btn-bare.alert:hover) { background: var(--row-hover); }
  .alert--info { color: var(--color-subtext); }
  .alert--error, .sum :global(.btn-bare.alert--error) { color: var(--color-danger); }
  .acts { display: flex; flex-wrap: wrap; gap: var(--sp-3); padding: var(--sp-3) var(--sp-6) var(--sp-2); }
  /* Rapport d'échec en tête du Résumé : même filet que les blocs qui suivent. */
  .sum-report { padding-bottom: var(--sp-4); border-bottom: 1px solid var(--color-border); }
  /* La dernière section ne garde pas de filet : rien ne suit. */
  .sum :global(.csec:last-child) { border-bottom: 0; }

  /* Case Sortie de la fiche détaillée : rangées serrées (elle ne défile pas). */
  .sum--fiche { --irow-label: 6rem; }
  .sum--fiche :global(.chead) { min-height: 0; padding: var(--sp-6) var(--sp-6) var(--sp-3); color: var(--color-subtext); }
  .sum--fiche :global(.cbody--flush) { padding: 0 0 var(--sp-5); }
  .sum--fiche :global(.irow) { padding: var(--sp-1) var(--sp-6); }
  .sum--fiche :global(.irow .ival) { font-size: var(--fs-xs); line-height: 1.42; }
  .sum-val { display: block; }
  .sum-sub { display: block; color: var(--color-subtext); }

  /* Valeurs modifiables : le contrôle occupe la colonne de valeur ; la ligne se centre sur lui (pas sur la ligne de base). */
  .sum :global(.irow:has(.sum-select, .out-field, .dest)) { align-items: center; padding-block: var(--sp-2); }
  .sum :global(.sum-select) { width: 100%; min-width: 0; }
  .sum-preset { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }
  .sum-preset :global(.sum-select) { flex: 1 1 0; }
  .sum-preset :global(.sum-tune) { flex: none; }
  /* Destination (maquette) : icône de dossier puis le chemin ; « nouveau » si le dossier sera créé au lancement. */
  .dest { display: flex; align-items: center; gap: var(--sp-3); min-width: 0; }
  .dir { flex: none; display: inline-flex; align-items: center; gap: var(--sp-1); }
  .dir--ok { color: var(--color-subtext); }
  .dir--new { color: var(--color-accent); font-size: var(--fs-2xs); font-weight: 600; }
  .dest-path { flex: 1 1 auto; min-width: 0; }
  /* Une seule ligne, coupée au milieu : début du chemin en « … », dernier dossier toujours visible (« D:\Anime\…\S01 »).
     Chemin complet au survol ; la copie (sélection) reste entière, les deux morceaux se suivent sans espace. */
  .dest :global(.dest-link) { display: flex; min-width: 0; white-space: nowrap; color: var(--color-text); user-select: text; outline: none; }
  /* Le début rétrécit bien avant le dernier dossier : celui-ci n'est coupé que s'il ne tient pas seul. */
  .dest-head { flex: 0 1000 auto; min-width: 2ch; overflow: hidden; text-overflow: ellipsis; }
  .dest-tail { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .dest :global(.dest-link:focus-visible) { box-shadow: var(--sh-focus-ring); border-radius: var(--r-ctl); }

  /* Valeur longue d'un fichier terminé (nom de sortie) : une ligne, le nom entier en infobulle. */
  .sum-one-line { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; user-select: text; }
  /* Fiche : blocs du nom sous le champ (texte du bloc, puis son origine en atténué). */
  .tokens { display: flex; flex-wrap: wrap; gap: var(--sp-2); }
  .token { display: inline-flex; align-items: center; gap: var(--sp-2); height: calc(var(--ctl-h-sm) - var(--sp-2)); padding: 0 var(--sp-3); border-radius: var(--r-ctl); background: var(--color-layer-2); font-size: var(--fs-2xs); font-weight: 600; color: var(--color-text); }
  .token-src { font-weight: 400; color: var(--color-subtext2); }
</style>
