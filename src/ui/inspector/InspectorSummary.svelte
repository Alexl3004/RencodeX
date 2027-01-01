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
  `fiche` : panneau du résultat de la fiche détaillée (taille prévue, avancement ou bilan ; type et préréglage).
-->
<script lang="ts">
  import { AUTO_TYPE, autoMediaTypeOf, isMediaTypeId, isTypeForced, mediaTypeName, mediaTypeOf, mediaTypeOptions } from "#lib/stores/files/personalVideo";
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
  import { fileFacts, langCounts, longClock } from "#lib/inspector/inspectorSummary";
  import { crfEffect } from "#lib/stores/encoding/crfScale";
  import { encodeSummary } from "#lib/stores/encoding/profileRecap";
  import { outputTrackViews } from "#lib/inspector/outputTrackViews";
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
  import { LOW_GAIN_LABEL, estimateNote, formatGain } from "#lib/fileTable/outputEstimate";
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

  let { files, fiche = false }: {
    /** Fichiers ciblés (1 = résumé du fichier, plusieurs = valeurs agrégées). */
    files: AppFile[];
    /** Panneau du résultat de la fiche détaillée : taille, avancement ou bilan, type et préréglage ; le reste est dans ses onglets. */
    fiche?: boolean;
  } = $props();

  const single = $derived(files.length === 1 ? files[0] : null);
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

  function verifyOf(f: AppFile): string | null {
    if (f.status !== "done") return null;
    const v = f.result?.verify;
    return v ? VERIFY_STATUS_LABEL[v.status] : "Non vérifié";
  }

  // Préréglage : nom seulement (même cellule que la file).
  const globalLabel = $derived(presetLabel(encoder.activePresetId, encoder.customPresets) ?? "Personnalisé");
  const presetOf = (f: AppFile): string => filePresetCell(encoder.filePresetState(f), globalLabel, null).text;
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

  // ── Ce que vous obtenez ──
  const targetOf = (f: AppFile) => f.result?.size_guard?.video_kept ? null : presetCodecBadge(encoder.fileSettings(f));
  /** « H.264 → H.265 », « H.264, copie ». */
  const codecChange = $derived.by(() => {
    if (!single) return "";
    const from = codecShortLabel(single) || "—", to = targetOf(single);
    return to ? `${from} → ${to}` : `${from}, copie`;
  });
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

{#snippet bar(ratio: number, label: string)}
  <span class="fr-bar" role="progressbar" aria-label={label} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(Math.min(1, ratio) * 100)}><span style:width="{Math.min(1, Math.max(0, ratio)) * 100}%"></span></span>
{/snippet}

{#snippet fact(label: string, value: string, tone = "")}
  <div><dt>{label}</dt><dd class={tone} title={value}>{value}</dd></div>
{/snippet}

{#if fiche}
{#if single}
<div class="fr">
  <div class="fr-main">
    {#if single.status === "encoding"}
      <p><span class="fr-big">{#if live}<Num value={live.percent} decimals={0} suffix=" %" />{:else}—{/if}</span>
        {#if encoder.paused}<span class="warn">en pause</span>{:else if live?.remainingFile != null}<span class="dim">{longClock(live.remainingFile)} restantes</span>{/if}</p>
      {@render bar(live ? live.percent / 100 : 0, "Avancement du fichier")}
      <p class="fr-note">{written?.doneMb != null ? `${formatSize(written.doneMb, 0)} écrits${written.totalMb != null ? ` sur ≈ ${formatSize(written.totalMb, 0)}` : ""}` : "Mesure en cours"}</p>
      <dl>
        {@render fact("Vitesse", live?.speedKnown ? `${live.speed.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}×` : "—")}
        {@render fact("Vidéo", codecChange)}
        {@render fact("Lot", live?.position ? live.position.replace(" / ", " sur ") : "—")}
      </dl>
    {:else if result && sizes}
      <p><span class="fr-big">{sizes.after || "—"}</span> <span class="dim">au lieu de {sizes.before}</span></p>
      {@render bar(result.original_mb > 0 ? result.encoded_mb / result.original_mb : 1, "Taille obtenue, par rapport à l'original")}
      <p class={["fr-note", isSuspect(result) ? "warn" : isOptimized(result) ? "" : sizes.heavier ? "warn" : "good"]}>{isSuspect(result)
        ? isTruncated(result) ? `${TRUNCATED_HINT}.` : "La vérification a échoué. Voir l'onglet Vérification."
        : isOptimized(result) ? `${VIDEO_KEPT_LABEL} : ${videoKeptReason(result.size_guard!)}.` : sizes.delta}</p>
      <dl>
        {@render fact("Encodé en", (result.encode_secs ?? 0) <= 0 ? "—" : (result.encode_secs ?? 0) < 1 ? "moins d'une seconde" : longClock(result.encode_secs ?? 0))}
        {@render fact("Vérification", result.verify ? VERIFY_STATUS_LABEL[result.verify.status] : "Non demandée", result.verify ? (result.verify.status === "ok" ? "good" : result.verify.status === "warning" ? "warn" : "bad") : "")}
        {@render fact("Qualité", quality || "Non mesurée")}
      </dl>
    {:else}
      <p title={estimate?.kind === "encode" ? `Estimation : ${estimate.basis}` : undefined}>
        {#if estimate?.kind === "encode"}<span class="fr-big">≈ {formatSize(estimate.expectedMb)}</span> <span class="dim">au lieu de {formatSize(estimate.sourceMb)}</span>
        {:else}<span class="fr-big">{single.size_mb > 0 ? formatSize(single.size_mb) : "—"}</span>
          <span class="dim">{single.status === "error" ? "original intact" : estimate?.kind === "copy" ? "quasi inchangée" : estimate?.kind === "lowGain" ? LOW_GAIN_LABEL : "aujourd'hui"}</span>{/if}</p>
      {#if estimate?.kind === "encode"}
        {@render bar(estimate.sourceMb > 0 ? estimate.expectedMb / estimate.sourceMb : 1, "Taille prévue, par rapport à l'original")}
        <p class={["fr-note", estimate.gainPct > 0 && "warn"]}>{estimate.gainPct > 0
          ? `Plus lourd de ${formatSize(estimate.expectedMb - estimate.sourceMb)}`
          : `${formatSize(estimate.sourceMb - estimate.expectedMb)} à gagner, soit ${formatGain(estimate.gainPct)}`}</p>
      {:else if single.status !== "error"}
        <p class="fr-note">{estimateNote(estimate) || (estimate?.kind === "copy" ? "La vidéo est copiée : choisissez un préréglage d'encodage pour gagner de la place."
          : single.status === "ready" ? "La taille prévue s'affichera après un premier encodage comparable." : "")}</p>
      {/if}
      <dl>
        {@render fact("Vidéo", codecChange)}
        {@render fact("Qualité", single && targetOf(single) ? `CQ ${encoder.fileSettings(single).crf} · ${crfEffect(encoder.fileSettings(single).crf, encoder.fileSettings(single).videoCodec)}` : "D'origine")}
        {#if eta !== undefined && encoder.encoding && !encoder.paused}{@render fact("Départ prévu", `vers ${clock(eta)}`)}
        {:else}{@render fact("Durée", single.duration_secs > 0 ? longClock(single.duration_secs) : "—")}{/if}
      </dl>
    {/if}
  </div>
  <div class="fr-set">
    <div><span class="fr-l">Type</span>{@render kindCtl()}</div>
    <div><span class="fr-l">Préréglage</span>{@render presetCtl()}</div>
  </div>
</div>
{/if}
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


  /* Fiche détaillée : résultat prévu, en cours ou obtenu, puis type et préréglage ; toujours visible, aussi court que possible. */
  .fr { display: flex; flex-direction: column; font-size: var(--fs-body); font-variant-numeric: tabular-nums; color: var(--color-text); }
  .fr-main, .fr-set { padding: var(--sp-5) var(--sp-6); }
  .fr-main p { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fr-big { font-family: var(--font-display); font-size: var(--fs-display); font-weight: 600; line-height: 1.25; }
  .fr-bar { display: block; height: var(--sp-3); margin: var(--sp-3) 0; border-radius: var(--radius-full); background: var(--color-track); overflow: hidden; }
  .fr-bar > span { display: block; height: 100%; border-radius: inherit; background: var(--color-accent-fill); box-shadow: var(--sh-fill-edge); }
  .fr-main p.fr-note { min-height: calc(var(--fs-xs) * 1.42); font-size: var(--fs-xs); line-height: 1.42; }
  .fr-note:not(.warn, .good) { color: var(--color-subtext); }
  .fr dl { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--sp-5); margin: var(--sp-4) 0 0; }
  .fr dt, .fr-l { font-size: var(--fs-xs); line-height: 1.42; color: var(--color-subtext); }
  .fr dd { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .fr-set { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: var(--sp-5); border-top: 1px solid var(--color-border); }
  .fr-l { display: block; margin-bottom: var(--sp-1); }
  .fr :global(.sum-select) { width: 100%; min-width: 0; }
  @container fiche (height <= 740px) { .fr-main, .fr-set { padding-block: var(--sp-4); } .fr-bar { margin-block: var(--sp-2); } .fr dl { margin-top: var(--sp-3); } }
</style>
