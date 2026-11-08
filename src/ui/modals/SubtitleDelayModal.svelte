<!--
  SubtitleDelayModal — caler un sous-titre d'un fichier sur la parole (répliques en avance ou en retard) : sous-titre
  INTERNE (`streamIndex`) ou sous-titre EXTERNE déjà ajouté au fichier (`externalPath`, .srt / .ass).
  Équivalent sous-titre de `AudioSyncModal` : même lecteur, mêmes raccourcis, même fenêtre non modale, même panneau de réglage.
  - Interne : le décalage est écrit dans les corrections de pistes du fichier (`sub_delay_ms`). Externe : dans `offset_ms`
    du sous-titre (`updateExternalSubOffset`). Dans les deux cas le Rust l'applique à l'encodage par `-itsoffset`
    (aussi en mode copie). « Appliquer » l'écrit ; « Annuler » abandonne le brouillon.
  - Aperçu : le sous-titre interne est extrait en SRT (`extract_embedded_subtitle`, cache disque), l'externe est lu tel quel ;
    le texte est affiché par-dessus la vidéo, décalé de la valeur en cours (même `syncStore` que le calage d'un sous-titre
    téléchargé : surimpression et miniatures).
  - Sous-titre image (PGS, VobSub) : pas de texte à afficher ; le décalage se règle à l'aveugle (valeur numérique) et
    reste appliqué à l'encodage.
  - Liste des répliques (`CueList`, piste DÉJÀ décalée) : recherche, réplique active en surbrillance, clic = la vidéo saute à
    cette réplique, Maj + clic = la sélectionner sans bouger l'image. Absente quand le texte n'est pas lisible (image).
  - × / Échap ferment sans rien perdre (`audioSyncSessions`, clé propre aux sous-titres) ; la vidéo reprend où elle s'était arrêtée.
  - Raccourcis : ceux de la modale de calage des sous-titres (lecture, ±5 s, ±100 ms, ±1 s, Ctrl+Entrée = Appliquer),
    actifs seulement quand le focus est dans la fenêtre. Ctrl+S n'a pas de sens ici (rien n'est écrit sur disque).
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { Button, Modal, Note } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { Captions } from "@lucide/svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { EMPTY_TRACK_EDITS, normalizeTrackEdits, setTrackDelay, trackDelayMs } from "#lib/stores/encoding/trackEdits";
  import { eventKey, shortcutsStore, bindingEquals, SUBTITLE_MODAL_GROUP, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import { clampDelayMs, describeDelay, subtitleRankOf } from "#lib/subtitles/trackDelayModel";
  import { dropAudioSession, externalSubDelaySessionKey, getAudioSession, subtitleDelaySessionKey } from "#lib/audio/audioSyncSessions.svelte";
  import { createSyncStore } from "#lib/subtitles/syncStore.svelte";
  import { createVideoStore, webViewCanPlay } from "#lib/subtitles/videoStore.svelte";
  import { langName } from "#lib/stores/naming";
  import type { AppFile } from "#lib/stores/types";
  import VideoPlayer from "./subtitleSync/VideoPlayer.svelte";
  import AudioDelayPanel from "./audioSync/AudioDelayPanel.svelte";
  import CueList from "./subtitleSync/CueList.svelte";
  import DisplaySettings from "./subtitleSync/DisplaySettings.svelte";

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
  /** La cible existe encore (flux du fichier, ou sous-titre externe toujours associé). */
  const target = isExternal ? ext !== null : stream !== null && rank !== null;
  /** Valeur actuellement écrite (corrections du fichier, ou `offset_ms` de l'externe) : point de retour. */
  const savedMs = untrack(() =>
    isExternal ? (ext?.offset_ms ?? 0) : trackDelayMs(encoder.trackEdits[file.path]?.edits[String(streamIndex)], "subtitle"),
  );

  const key = untrack(() => (isExternal ? externalSubDelaySessionKey(file.path, externalPath ?? "") : subtitleDelaySessionKey(file.path, streamIndex)));
  const session = untrack(() => getAudioSession(key, savedMs));
  const sync = createSyncStore();
  const video = createVideoStore();

  /** `null` = extraction en cours ; sinon message (sous-titre image, ffmpeg…) quand l'aperçu du texte est impossible. */
  let previewError = $state<string | null>(null);
  let extracting = $state(true);

  const dirty = $derived(session.delayMs !== savedMs);
  const trackLabel = $derived(
    ext
      ? `Sous-titre externe · ${langName(ext.language)} · ${ext.codec === "ass" ? "ASS" : "SRT"} · ${(ext.path.split(/[\\/]/).pop() ?? ext.path)}`
      : stream
      ? `Sous-titre ${rank !== null ? rank + 1 : "?"} · ${langName(stream.language)} · ${stream.codec_name.toUpperCase()}${stream.title ? ` · ${stream.title}` : ""}`
      : `Piste ${streamIndex}`,
  );

  // La vidéo et l'extraction du texte se préparent EN MÊME TEMPS.
  onMount(() => {
    void video.open(file.path, webViewCanPlay);
    if (!target) { extracting = false; return; }
    void (async () => {
      try {
        // Externe : le fichier est lu tel quel ; interne : extrait en SRT dans le cache.
        const srtPath = ext
          ? ext.path
          : await invoke<string>("extract_embedded_subtitle", { sourcePath: file.path, subRank: rank });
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
    untrack(() => { sync.setOffset(ms); });
  });

  function setDelay(ms: number) { session.delayMs = clampDelayMs(ms); }

  function apply() {
    if (!target) return;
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

  async function confirmDiscard(): Promise<boolean> {
    const text = "Abandonner les modifications ? Le décalage en cours sera perdu.";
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

  // ── Raccourcis (mêmes touches que la modale de calage des sous-titres) ───────────────────────────
  function toggleVideo() {
    const el = document.querySelector<HTMLVideoElement>(".sub-delay-modal video");
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  }
  const stepTime = (deltaMs: number) => sync.stepTime(deltaMs);
  const nudge = (delta: number) => setDelay(session.delayMs + delta);

  const ACTIONS: Partial<Record<ShortcutId, () => void>> = {
    "sub-play-pause": toggleVideo,
    "sub-back-5s": () => stepTime(-5000),
    "sub-forward-5s": () => stepTime(5000),
    "sub-offset-minus-100": () => nudge(-100),
    "sub-offset-plus-100": () => nudge(100),
    "sub-offset-minus-1s": () => nudge(-1000),
    "sub-offset-plus-1s": () => nudge(1000),
    "sub-add": apply,
  };

  function onKeydown(e: KeyboardEvent) {
    if (e.repeat && e.key === "Enter") return;
    if (shortcutsStore.capturing) return;
    if (!(e.target as Element | null)?.closest?.(".sub-delay-modal")) return;
    const pressed = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey, key: eventKey(e) };
    const hit = shortcutsStore.shortcuts.find((sc) => sc.group === SUBTITLE_MODAL_GROUP && bindingEquals(sc.binding, pressed));
    if (!hit) return;
    const run = ACTIONS[hit.id];
    if (!run) return;
    const typing = isEditableTarget(e.target);
    if (typing && !pressed.ctrl) return;
    if (typing && (pressed.key === "ArrowLeft" || pressed.key === "ArrowRight")) return;
    if (!pressed.ctrl && (e.target as HTMLElement | null)?.closest?.("button, [role='tab'], [role='switch']") && pressed.key === " ") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    run();
  }

  onMount(() => {
    window.addEventListener("keydown", onKeydown, true);
    return () => window.removeEventListener("keydown", onKeydown, true);
  });
</script>

<Modal title="Caler le sous-titre" subtitle={file.filename} icon={Captions} width={760} modeless class="sub-delay-modal" onclose={onclose}>
  {#if !target}
    <Note tone="warn">{isExternal ? "Ce sous-titre externe n'est plus associé au fichier." : "Cette piste n'est plus un sous-titre du fichier."}</Note>
  {:else}
    <div class="body">
      <p class="track">{trackLabel}</p>
      {#if extracting}
        <p class="state" role="status"><Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} /> Lecture du sous-titre…</p>
      {/if}
      {#if previewError}
        <Note tone="warn">{previewError} Le décalage reste réglable (valeur numérique) et sera appliqué à l'encodage.</Note>
      {/if}
      <VideoPlayer host={sync} sync={previewError ? null : sync} {video} path={file.path} resumeMs={session.resumeMs} />
      <AudioDelayPanel kind="subtitle" delayMs={session.delayMs} initialMs={savedMs} onchange={setDelay} />
      {#if sync.status === "ready" && !previewError}
        <CueList {sync} />
        <DisplaySettings {sync} />
      {/if}
    </div>
  {/if}

  {#snippet footer()}
    <div class="foot">
      <span class="hint">{isExternal ? "Enregistré avec le sous-titre externe ; appliqué à l'encodage." : "Écrit dans les corrections du fichier ; appliqué à l'encodage (copie ou ré-encodage)."}</span>
      <div class="btns">
        <Button variant="ghost" onclick={() => void cancel()}>Annuler</Button>
        <Button variant="primary" disabled={!target || !dirty} onclick={apply} title="Appliquer au fichier (Ctrl+Entrée)">Appliquer</Button>
      </div>
    </div>
  {/snippet}
</Modal>

<style>
  .body { display: flex; flex-direction: column; gap: var(--sp-4, 16px); }
  .track { margin: 0; font-size: var(--fs-sm); color: var(--color-text); }
  .state { display: flex; align-items: center; gap: var(--sp-2, 8px); margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-3, 12px); width: 100%; }
  .hint { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .btns { display: flex; gap: var(--sp-2, 8px); }
</style>
