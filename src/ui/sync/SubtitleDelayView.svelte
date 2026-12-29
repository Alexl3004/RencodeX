<!--
  SubtitleDelayView — sous-titre du fichier dans le Studio : INTERNE (`streamIndex`) ou EXTERNE déjà ajouté
  (`externalPath`). Affichage et réglages : SubtitleStage. Ici, la lecture de la piste et l'enregistrement :
  - Décalage seul (cas courant) : interne → corrections de pistes (`sub_delay_ms`) ; externe → `offset_ms`
    (`updateExternalSubOffset`). Le Rust l'applique à l'encodage par `-itsoffset`.
  - Échelle (deux points, cadence) ou répliques modifiées : `-itsoffset` ne sait pas les porter. « Appliquer » demande où
    enregistrer le sous-titre corrigé (`saveToDisk`) et l'ajoute au fichier (`addExternalSub`) ; un externe calé ainsi
    REMPLACE l'ancien. Pour une piste interne, l'originale reste cochée : à décocher dans Pistes.
  - Interne extrait en SRT (`extract_embedded_subtitle`, cache disque), externe lu tel quel. Sous-titre image (PGS,
    VobSub) : seul le décalage se règle.
  - Le brouillon (décalage, répliques) est conservé si l'on quitte le Studio sans annuler (`audioSyncSessions`).
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { Note } from "#components/base";
  import { invoke } from "@tauri-apps/api/core";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { attachSubtitle } from "#lib/subtitles/subtitleActions";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { settingsConfig } from "#lib/stores/app/settingsConfig.svelte";
  import { EMPTY_TRACK_EDITS, normalizeTrackEdits, setTrackDelay, trackDelayMs } from "#lib/stores/encoding/trackEdits";
  import { clampDelayMs, describeDelay, subtitleRankOf } from "#lib/subtitles/trackDelayModel";
  import { dropAudioSession, externalSubDelaySessionKey, getAudioSession, getSubtitleEdits, setSubtitleEdits, subtitleDelaySessionKey } from "#lib/audio/audioSyncSessions.svelte";
  import { createSyncStore } from "#lib/subtitles/syncStore.svelte";
  import { buildSaveOptions } from "#lib/subtitles/syncModel";
  import { fileNameOf, type SaveOutputPath } from "#lib/subtitles/saveModel";
  import { defaultSubTitle } from "#lib/stores/files/externalSub";
  import type { AppFile } from "#lib/stores/types";
  import SeriesDelayModal from "./SeriesDelayModal.svelte";
  import type { SyncRequest } from "#lib/stores/app/syncView.svelte";
  import { displayOrder } from "#lib/stores/app/displayOrder.svelte";
  import { seriesDelayPlan } from "#lib/sync/seriesNav";
  import { filesLabel } from "#lib/stores/files/sessionHistory";
  import SubtitleFileForm from "./SubtitleFileForm.svelte";
  import SubtitleStage from "./SubtitleStage.svelte";

  interface Props {
    file: AppFile;
    /** Index de flux SOURCE du sous-titre interne à caler (même clé que `track_edits`). Ignoré si `externalPath` est fourni. */
    streamIndex?: number;
    /** Chemin du sous-titre EXTERNE (déjà ajouté au fichier) à caler ; absent = sous-titre interne `streamIndex`. */
    externalPath?: string;
    onclose: () => void;
  }
  let { file, streamIndex = -1, externalPath, onclose }: Props = $props();

  const ext = untrack(() => (externalPath ? (file.external_subs?.find((s) => s.path === externalPath) ?? null) : null));
  const isExternal = untrack(() => externalPath !== undefined);
  const stream = untrack(() => (isExternal ? null : (file.streams.find((s) => s.index === streamIndex && s.codec_type === "subtitle") ?? null)));
  const rank = untrack(() => (isExternal ? null : subtitleRankOf(file.streams, streamIndex)));
  const extra = untrack(() => (stream ? (file.stream_extras?.find((x) => x.index === streamIndex) ?? null) : null));
  /** La cible existe encore (flux du fichier, ou sous-titre externe toujours associé). */
  const target = isExternal ? ext !== null : stream !== null && rank !== null;
  const image = /pgs|dvd_?sub|dvb_?sub|xsub|vobsub/i.test(stream?.codec_name ?? "");
  /** Valeur actuellement écrite (corrections du fichier, ou `offset_ms` de l'externe) : point de retour. */
  const savedMs = untrack(() =>
    isExternal ? (ext?.offset_ms ?? 0) : trackDelayMs(encoder.trackEdits[file.path]?.edits[String(streamIndex)], "subtitle"),
  );
  const key = untrack(() => (isExternal ? externalSubDelaySessionKey(file.path, externalPath ?? "") : subtitleDelaySessionKey(file.path, streamIndex)));
  const session = untrack(() => getAudioSession(key, savedMs));
  const sync = createSyncStore();

  /** Message quand l'aperçu du texte est impossible (sous-titre image, ffmpeg…). */
  let previewError = $state<string | null>(null);
  let extracting = $state(true);
  const textReady = $derived(sync.status === "ready" && !previewError);
  const scaled = $derived(textReady && sync.scale !== 1);
  const edited = $derived(textReady && sync.edited);
  /** Échelle ou répliques modifiées : il faut un nouveau fichier de sous-titre (externe). */
  const needsFile = $derived(scaled || edited);
  const dirty = $derived(session.delayMs !== savedMs || needsFile);

  onMount(() => {
    if (!target) { extracting = false; return; }
    void (async () => {
      try {
        // Piste ASS/SSA : extraite telle quelle (styles conservés, éditables) ; les autres en SRT.
        const keepAss = /^(ass|ssa)$/i.test(stream?.codec_name ?? "");
        const srtPath = ext ? ext.path : await invoke<string>("extract_embedded_subtitle", { sourcePath: file.path, subRank: rank, keepAss });
        await sync.open({ videoPath: file.path, fileId: 0, knownPath: srtPath });
        if (sync.status === "error") previewError = sync.error ?? "Sous-titre illisible.";
        else sync.restoreEdits(getSubtitleEdits(key));
      } catch (e) {
        previewError = e instanceof Error ? e.message : String(e);
      } finally {
        extracting = false;
      }
    })();
  });
  onDestroy(() => {
    session.resumeMs = sync.currentTimeMs > 0 ? sync.currentTimeMs : null;
    if (!finished) setSubtitleEdits(key, sync.editSnapshot());
    sync.close();
  });
  // Le texte affiché suit le décalage en cours (le chargement remet le calage à zéro : on le réapplique une fois prêt).
  $effect(() => {
    if (sync.status !== "ready") return;
    const ms = session.delayMs;
    untrack(() => { if (sync.offsetMs !== ms) sync.setOffset(ms); });
  });

  /** Vrai après Appliquer / Annuler / Créer : la session est close, aucun brouillon d'édition à garder. */
  let finished = false;

  function setDelay(ms: number) { session.delayMs = clampDelayMs(ms); }
  async function apply(others = 0): Promise<boolean> {
    if (!target) return false;
    if (needsFile) return convert();
    if (ext) {
      filesStore.updateExternalSubOffset(file.path, ext.path, session.delayMs);
    } else {
      const base = encoder.trackEdits[file.path] ?? EMPTY_TRACK_EDITS;
      // `setFileTrackEdits` retire l'entrée du fichier si plus rien n'est corrigé (décalage remis à 0 compris).
      encoder.setFileTrackEdits(file.path, normalizeTrackEdits(setTrackDelay(base, streamIndex, "subtitle", session.delayMs), file.streams));
    }
    if (others > 0 || session.delayMs !== savedMs) notice.show(
      others > 0 ? `Décalage du sous-titre appliqué à ${filesLabel(others + 1)} : ${describeDelay(session.delayMs)}.`
        : session.delayMs === 0 ? "Décalage du sous-titre retiré." : `Décalage du sous-titre appliqué : ${describeDelay(session.delayMs)}.`,
    );
    finished = true;
    dropAudioSession(key);
    return true;
  }

  // ── Série : le décalage global recopié sur le sous-titre équivalent des autres fichiers (SeriesDelayModal) ──
  const seriesReq = $derived<SyncRequest>(isExternal ? { kind: "external", path: file.path, externalPath: externalPath ?? "" } : { kind: "subtitle", path: file.path, streamIndex: streamIndex ?? -1 });
  const seriesCount = $derived(seriesReq ? seriesDelayPlan(encoder.files, displayOrder.paths, file, seriesReq).targets.length : 0);
  let seriesOpen = $state(false);

  // ── Nouveau fichier de sous-titre (échelle ou répliques modifiées) ──────────────────────────────────────────
  const initLang = untrack(() => ext?.language || stream?.language || "und");
  const initForced = untrack(() => ext?.forced ?? !!extra?.forced_flag);
  const initSdh = untrack(() => !!extra?.hearing_impaired_flag);
  const form = $state<{ lang: string; title: string; forced: boolean; sdh: boolean; outputPath: SaveOutputPath; customDir: string }>({
    lang: initLang,
    title: untrack(() => ext?.title?.trim() || stream?.title?.trim() || defaultSubTitle(initLang, { forced: initForced, sdh: initSdh })),
    forced: initForced,
    sdh: initSdh,
    outputPath: "next-to-video",
    customDir: "",
  });
  const outputDir = $derived((settingsConfig.form.default_output_dir ?? "").trim());
  let converting = $state(false);

  async function pickDir(): Promise<boolean> {
    try {
      const dir = await invoke<string | null>("choose_subtitle_dir");
      if (!dir) return false;
      form.customDir = dir;
      return true;
    } catch (e) {
      notice.show(`Dossier inaccessible : ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }
  async function confirmReplace(name: string): Promise<boolean> {
    const text = `Le fichier ${name} existe déjà. Remplacer ?`;
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(text, { title: "Enregistrer le sous-titre", kind: "warning", okLabel: "Remplacer", cancelLabel: "Garder les deux" });
    } catch {
      return window.confirm(text);
    }
  }
  async function convert(): Promise<boolean> {
    if (!textReady || converting) return false;
    converting = true;
    try {
      const r = await sync.saveToDisk(buildSaveOptions(form), { outputDir, outputName: file.output_name, confirmReplace });
      if (!r.ok) { notice.show(`Enregistrement impossible : ${r.error}`, { ms: 8000 }); return false; }
      if (ext) filesStore.removeExternalSub(file.path, ext.path);
      attachSubtitle(file.path, { path: r.path, language: form.lang, title: form.title.trim(), codec: /\.ass$/i.test(r.path) ? "ass" : "subrip", offset_ms: 0, default: ext?.default, ...(form.forced ? { forced: true } : {}) });
      finished = true;
      dropAudioSession(key);
      notice.show(
        ext ? `Sous-titre calé : ${fileNameOf(r.path)} remplace l'ancien.` : `Sous-titre calé ajouté : ${fileNameOf(r.path)}. Décochez la piste d'origine dans Pistes.`,
        ext ? undefined : { action: { label: "Ouvrir Pistes", run: () => inspector.setActiveTab("pistes") }, ms: 8000 },
      );
      return true;
    } finally {
      converting = false;
    }
  }

  function discard() { finished = true; dropAudioSession(key); }

  const note = $derived.by(() => {
    if (!target) return isExternal ? "Ce sous-titre externe n'est plus associé au fichier." : "Cette piste n'est plus un sous-titre du fichier.";
    if (!previewError) return null;
    return image ? "Sous-titres image : leurs répliques ne se lisent pas. Leur décalage se règle à gauche de la frise." : `${previewError} Le décalage reste réglable à gauche de la frise.`;
  });
</script>

<SubtitleStage {file} {sync} token={key} ready={textReady} delayMs={session.delayMs} {savedMs} onset={setDelay} resumeMs={session.resumeMs}
  series={seriesCount > 0 && !needsFile && target ? () => (seriesOpen = true) : null}
  decl={{
    label: "Sous-titres", loading: extracting, note, dirty: target && dirty, apply, discard,
    form: needsFile ? { title: edited ? "Enregistrer les répliques modifiées" : "Enregistrer le sous-titre calé", action: "Enregistrer et appliquer", body: form_ } : undefined,
  }} />

{#snippet form_()}
  <Note tone="info">{isExternal ? "RencodeX enregistre le sous-titre corrigé et l'ajoute au fichier à la place de l'ancien." : "Le fichier d'origine n'est pas touché : RencodeX enregistre un nouveau sous-titre et l'ajoute. Décochez ensuite la piste d'origine dans Pistes."}</Note>
  <SubtitleFileForm bind:lang={form.lang} bind:title={form.title} bind:forced={form.forced} bind:sdh={form.sdh} bind:outputPath={form.outputPath} customDir={form.customDir} {outputDir} onpickdir={pickDir} />
{/snippet}

{#if seriesOpen && seriesReq}
  <SeriesDelayModal {file} request={seriesReq} delayMs={session.delayMs} what="ce sous-titre" onclose={() => (seriesOpen = false)}
    onapplied={(n) => { seriesOpen = false; void apply(n).then((ok) => { if (ok) onclose(); }); }} />
{/if}
