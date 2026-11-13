<!--
  SubtitleDelayView — caler un sous-titre du fichier sur la parole : sous-titre INTERNE (`streamIndex`) ou EXTERNE déjà
  ajouté (`externalPath`). Affiché EN PLACE dans la colonne centrale (SyncShell, direction Studio).
  - Décalage seul (cas courant) : interne → corrections de pistes (`sub_delay_ms`) ; externe → `offset_ms`
    (`updateExternalSubOffset`). Le Rust l'applique à l'encodage par `-itsoffset`. « Appliquer » l'écrit.
  - Méthodes (SubtitleTools) : caler sur une réplique (décalage), deux points et cadence (échelle).
  - Échelle ≠ 1 : `-itsoffset` ne sait pas étirer une piste. « Créer un sous-titre externe calé » enregistre le SRT corrigé
    (`saveToDisk`, comme pour un sous-titre téléchargé) et l'ajoute au fichier comme sous-titre externe
    (`addExternalSub`) ; un externe calé ainsi REMPLACE l'ancien. Pour une piste interne, l'originale reste cochée :
    à décocher dans Pistes.
  - Aperçu : interne extrait en SRT (`extract_embedded_subtitle`, cache disque), externe lu tel quel ; texte en surimpression,
    frise « origine / calé ». Sous-titre image (PGS, VobSub) : réglage du décalage à l'aveugle (valeur numérique).
  - ← File d'attente / Échap reviennent à la file sans rien perdre (`audioSyncSessions`).
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { Button, Note } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { Captions } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { settingsConfig } from "#lib/stores/app/settingsConfig.svelte";
  import { EMPTY_TRACK_EDITS, normalizeTrackEdits, setTrackDelay, trackDelayMs } from "#lib/stores/encoding/trackEdits";
  import { eventKey, shortcutsStore, bindingEquals, SUBTITLE_MODAL_GROUP, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import { clampDelayMs, describeDelay, subtitleRankOf } from "#lib/subtitles/trackDelayModel";
  import { dropAudioSession, externalSubDelaySessionKey, getAudioSession, subtitleDelaySessionKey } from "#lib/audio/audioSyncSessions.svelte";
  import { createSyncStore } from "#lib/subtitles/syncStore.svelte";
  import { createVideoStore, webViewCanPlay } from "#lib/subtitles/videoStore.svelte";
  import { buildSaveOptions } from "#lib/subtitles/syncModel";
  import { fileNameOf, type SaveOutputPath } from "#lib/subtitles/saveModel";
  import { defaultSubTitle } from "#lib/stores/files/externalSub";
  import type { AppFile } from "#lib/stores/types";
  import SyncShell from "./SyncShell.svelte";
  import SyncSection from "./SyncSection.svelte";
  import StudioPlayer from "./StudioPlayer.svelte";
  import DelayControl from "./DelayControl.svelte";
  import SubtitleTools from "./SubtitleTools.svelte";
  import SubtitleFileForm from "./SubtitleFileForm.svelte";
  import CueBrowser from "./CueBrowser.svelte";
  import PreviewDisplay from "./PreviewDisplay.svelte";
  import SyncShortcuts from "./SyncShortcuts.svelte";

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
  /** Valeur actuellement écrite (corrections du fichier, ou `offset_ms` de l'externe) : point de retour. */
  const savedMs = untrack(() =>
    isExternal ? (ext?.offset_ms ?? 0) : trackDelayMs(encoder.trackEdits[file.path]?.edits[String(streamIndex)], "subtitle"),
  );
  const trackKey = untrack(() => (isExternal ? `external:${externalPath}` : `subtitle:${streamIndex}`));

  const key = untrack(() => (isExternal ? externalSubDelaySessionKey(file.path, externalPath ?? "") : subtitleDelaySessionKey(file.path, streamIndex)));
  const session = untrack(() => getAudioSession(key, savedMs));
  const sync = createSyncStore();
  const video = createVideoStore();

  /** Message quand l'aperçu du texte est impossible (sous-titre image, ffmpeg…). */
  let previewError = $state<string | null>(null);
  let extracting = $state(true);
  const textReady = $derived(sync.status === "ready" && !previewError);
  const scaled = $derived(textReady && sync.scale !== 1);
  const dirty = $derived(session.delayMs !== savedMs || scaled);

  onMount(() => {
    void video.open(file.path, webViewCanPlay);
    if (!target) { extracting = false; return; }
    void (async () => {
      try {
        const srtPath = ext ? ext.path : await invoke<string>("extract_embedded_subtitle", { sourcePath: file.path, subRank: rank });
        await sync.open({ videoPath: file.path, fileId: 0, knownPath: srtPath });
        if (sync.status === "error") previewError = sync.error ?? "Sous-titre illisible.";
      } catch (e) {
        previewError = e instanceof Error ? e.message : String(e);
      } finally {
        extracting = false;
      }
    })();
  });
  onDestroy(() => {
    session.resumeMs = sync.currentTimeMs > 0 ? sync.currentTimeMs : null;
    sync.close();
    void video.close();
  });

  // Le texte affiché suit le décalage en cours (le chargement remet le calage à zéro : on le réapplique une fois prêt).
  $effect(() => {
    if (sync.status !== "ready") return;
    const ms = session.delayMs;
    untrack(() => { if (sync.offsetMs !== ms) sync.setOffset(ms); });
  });

  function setDelay(ms: number) { session.delayMs = clampDelayMs(ms); }
  /** Une méthode de calage a fixé le décalage dans le store : le brouillon le reprend. */
  function fromTools() { session.delayMs = clampDelayMs(sync.offsetMs); }

  function apply() {
    if (!target || scaled) return;
    if (ext) {
      filesStore.updateExternalSubOffset(file.path, ext.path, session.delayMs);
    } else {
      const base = encoder.trackEdits[file.path] ?? EMPTY_TRACK_EDITS;
      // `setFileTrackEdits` retire l'entrée du fichier si plus rien n'est corrigé (décalage remis à 0 compris).
      encoder.setFileTrackEdits(file.path, normalizeTrackEdits(setTrackDelay(base, streamIndex, "subtitle", session.delayMs), file.streams));
    }
    notice.show(session.delayMs === 0 ? "Décalage du sous-titre retiré." : `Décalage du sous-titre appliqué : ${describeDelay(session.delayMs)}.`);
    dropAudioSession(key);
    onclose();
  }

  // ── Conversion en sous-titre externe calé (échelle ≠ 1) ──────────────────────────────────────────
  const initLang = untrack(() => ext?.language || stream?.language || "und");
  const initForced = untrack(() => !!extra?.forced_flag);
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
      return await ask(text, { title: "Créer un sous-titre calé", kind: "warning", okLabel: "Remplacer", cancelLabel: "Garder les deux" });
    } catch {
      return window.confirm(text);
    }
  }
  async function convert() {
    if (!textReady || converting) return;
    converting = true;
    try {
      const r = await sync.saveToDisk(buildSaveOptions(form), { outputDir, outputName: file.output_name, confirmReplace });
      if (!r.ok) { notice.show(`Création impossible : ${r.error}`, { ms: 8000 }); return; }
      if (ext) filesStore.removeExternalSub(file.path, ext.path);
      filesStore.addExternalSub(file.path, { path: r.path, language: form.lang, title: form.title.trim(), codec: "subrip", offset_ms: 0 });
      const current = filesStore.fileSelSubs.get(file.path) ?? filesStore.selSubs;
      if (!current.has(form.lang)) filesStore.setFileLangSel(file.path, null, new Set([...current, form.lang]));
      dropAudioSession(key);
      notice.show(
        ext ? `Sous-titre calé : ${fileNameOf(r.path)} remplace l'ancien.` : `Sous-titre calé ajouté : ${fileNameOf(r.path)}. Décochez la piste d'origine dans Pistes.`,
        ext ? undefined : { action: { label: "Ouvrir Pistes", run: () => inspector.setActiveTab("pistes") }, ms: 8000 },
      );
      onclose();
    } finally {
      converting = false;
    }
  }

  async function confirmDiscard(): Promise<boolean> {
    const text = "Abandonner les modifications ? Le calage en cours sera perdu.";
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(text, { title: "Caler le sous-titre", kind: "warning" });
    } catch {
      return window.confirm(text);
    }
  }
  async function cancel() {
    if (dirty && !(await confirmDiscard())) return;
    dropAudioSession(key);
    onclose();
  }

  // ── Raccourcis (mêmes touches que le calage des sous-titres) ─────────────────────────────────────
  function toggleVideo() {
    const el = document.querySelector<HTMLVideoElement>(".sub-delay-view video");
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  }
  const nudge = (delta: number) => setDelay(session.delayMs + delta);
  const ACTIONS: Partial<Record<ShortcutId, () => void>> = {
    "sub-play-pause": toggleVideo,
    "sub-back-5s": () => sync.stepTime(-5000),
    "sub-forward-5s": () => sync.stepTime(5000),
    "sub-offset-minus-100": () => nudge(-100),
    "sub-offset-plus-100": () => nudge(100),
    "sub-offset-minus-1s": () => nudge(-1000),
    "sub-offset-plus-1s": () => nudge(1000),
    "sub-add": apply,
  };
  const SHORTCUT_IDS: ShortcutId[] = ["sub-play-pause", "sub-back-5s", "sub-forward-5s", "sub-offset-minus-100", "sub-offset-plus-100", "sub-offset-minus-1s", "sub-offset-plus-1s", "sub-add"];

  function onKeydown(e: KeyboardEvent) {
    if (e.repeat && e.key === "Enter") return;
    if (shortcutsStore.capturing) return;
    if (!(e.target as Element | null)?.closest?.(".sub-delay-view")) return;
    const pressed = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey, key: eventKey(e) };
    const hit = shortcutsStore.shortcuts.find((sc) => sc.group === SUBTITLE_MODAL_GROUP && bindingEquals(sc.binding, pressed));
    if (!hit) return;
    const run = ACTIONS[hit.id];
    if (!run) return;
    const typing = isEditableTarget(e.target);
    if (typing && !pressed.ctrl) return;
    if (typing && (pressed.key === "ArrowLeft" || pressed.key === "ArrowRight")) return;
    if ((e.target as HTMLElement | null)?.closest?.("[role='slider'], [role='listbox']") && (pressed.key === "ArrowLeft" || pressed.key === "ArrowRight")) return;
    if (!pressed.ctrl && (e.target as HTMLElement | null)?.closest?.("button, [role='tab'], [role='switch']") && pressed.key === " ") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    run();
  }
  onMount(() => {
    window.addEventListener("keydown", onKeydown, true);
    return () => window.removeEventListener("keydown", onKeydown, true);
  });

  const firstCueMs = $derived(sync.originalTrack.cues[0]?.startMs ?? 0);
</script>

<SyncShell title="Caler le sous-titre" {file} {trackKey} icon={Captions} class="sub-delay-view" {onclose}>
  {#snippet actions()}
    <Button size="sm" variant="ghost" onclick={() => void cancel()}>Annuler</Button>
    {#if scaled}
      <Button size="sm" variant="primary" busy={converting} onclick={() => void convert()} title="Enregistrer le sous-titre corrigé et l'ajouter au fichier comme sous-titre externe">Créer un sous-titre externe calé</Button>
    {:else}
      <Button size="sm" variant="primary" disabled={!target || !dirty} onclick={apply} title="Écrire le décalage (Ctrl+Entrée)">Appliquer</Button>
    {/if}
  {/snippet}

  {#if !target}
    <div class="gone"><Note tone="warn">{isExternal ? "Ce sous-titre externe n'est plus associé au fichier." : "Cette piste n'est plus un sous-titre du fichier."}</Note></div>
  {:else}
    <StudioPlayer
      host={sync}
      {video}
      path={file.path}
      resumeMs={session.resumeMs}
      startAtMs={firstCueMs > 0 ? Math.max(0, firstCueMs - 500) : null}
      durationMs={Math.round(file.duration_secs * 1000)}
      fps={file.fps}
      overlay={textReady ? sync.currentTrack : null}
      display={sync.display}
      badge={scaled ? `Échelle ${sync.scale.toFixed(4)} · ${describeDelay(sync.offsetMs)}` : `Décalé · ${describeDelay(session.delayMs)}`}
      before={textReady ? sync.originalTrack.cues : null}
      after={textReady ? sync.currentTrack.cues : null}
      selected={sync.selectedCueIndex}
      onpick={(i) => { sync.selectCue(i); sync.setTimeMs(sync.currentTrack.cues[i].startMs); }}
    />
  {/if}

  {#snippet panel()}
    {#if extracting}
      <p class="state" role="status"><Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} /> Lecture du sous-titre…</p>
    {/if}
    <SyncSection title="Décalage" aside={dirty ? "Modifié" : ""}>
      <DelayControl kind="subtitle" delayMs={session.delayMs} initialMs={savedMs} onchange={setDelay} />
    </SyncSection>
    {#if previewError}
      <SyncSection title="Calage">
        <Note tone="warn">{previewError} Le décalage reste réglable (valeur numérique) et sera appliqué à l'encodage.</Note>
      </SyncSection>
    {:else if textReady}
      <SyncSection title="Calage">
        <SubtitleTools {sync} onapplied={fromTools}>
          {#snippet scaleNote()}
            <Note tone="info">Une échelle ne peut pas s'appliquer à {isExternal ? "ce sous-titre" : "une piste interne"} à l'encodage : « Créer un sous-titre externe calé » enregistre le SRT corrigé et l'ajoute au fichier{isExternal ? " à la place de l'ancien" : " (décochez ensuite la piste d'origine)"}.</Note>
          {/snippet}
        </SubtitleTools>
      </SyncSection>
      {#if scaled}
        <SyncSection title="Sous-titre externe calé">
          <SubtitleFileForm bind:lang={form.lang} bind:title={form.title} bind:forced={form.forced} bind:sdh={form.sdh} bind:outputPath={form.outputPath} customDir={form.customDir} {outputDir} onpickdir={pickDir} />
        </SyncSection>
      {/if}
      <SyncSection title="Répliques" aside={`${sync.currentTrack.cues.length}`}><CueBrowser {sync} /></SyncSection>
      <SyncSection title="Aperçu du texte"><PreviewDisplay display={sync.display} onchange={(p) => sync.setDisplay(p)} /></SyncSection>
    {/if}
    <SyncSection title="Raccourcis"><SyncShortcuts ids={SHORTCUT_IDS} /></SyncSection>
    <p class="hint">{isExternal ? "Enregistré avec le sous-titre externe ; appliqué à l'encodage." : "Écrit dans les corrections du fichier ; appliqué à l'encodage (copie ou ré-encodage)."}</p>
  {/snippet}
</SyncShell>

<style>
  .gone { padding: var(--sp-6); }
  .state { display: flex; align-items: center; gap: var(--sp-3); margin: 0; padding: var(--sp-4) var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); border-bottom: 1px solid var(--color-border); }
  .hint { margin: 0; padding: var(--sp-4) var(--sp-5) var(--sp-6); font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>
