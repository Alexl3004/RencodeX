<!--
  AudioSyncModal — caler une piste audio d'un fichier sur l'image (voix en avance ou en retard sur les lèvres).
  Équivalent audio de `SubtitleSyncModal` : mêmes lecteur, mêmes raccourcis, même fenêtre non modale.
  - Le décalage est écrit dans les corrections de pistes du fichier (`audio_delay_ms`) ; le Rust l'applique à
    l'encodage par `-itsoffset` (aussi en mode copie). « Appliquer » l'écrit ; « Annuler » abandonne le brouillon.
  - Aperçu : le son propre de la vidéo est coupé, un `<audio>` compagnon lit la même source, recalé sur
    « position vidéo − décalage » (voir `VideoPlayer`, prop `audioDelayMs`). On entend donc la piste telle qu'elle sera.
  - Piste choisie ≠ 1ʳᵉ piste audio : la lecture directe ne sait pas la sélectionner, l'aperçu passe par le proxy ffmpeg
    (3 extraits de 2 min 30 : début, milieu, fin) — voir docs/limitations.md.
  - × / Échap ferment sans rien perdre (`audioSyncSessions`) ; la vidéo reprend là où elle s'était arrêtée.
  - Raccourcis : ceux de la modale de calage des sous-titres (lecture, ±5 s, ±100 ms, ±1 s, Ctrl+Entrée = Appliquer),
    actifs seulement quand le focus est dans la fenêtre. Ctrl+S n'a pas de sens ici (rien n'est écrit sur disque).
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { Button, Modal, Note } from "#components/base";
  import { Volume2 } from "@lucide/svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { EMPTY_TRACK_EDITS, normalizeTrackEdits, setTrackDelay, trackDelayMs } from "#lib/stores/encoding/trackEdits";
  import { eventKey, shortcutsStore, bindingEquals, SUBTITLE_MODAL_GROUP, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import { audioRankOf, clampDelayMs, describeDelay } from "#lib/audio/audioSyncModel";
  import { audioSessionKey, dropAudioSession, getAudioSession } from "#lib/audio/audioSyncSessions.svelte";
  import { createVideoStore, webViewCanPlay } from "#lib/subtitles/videoStore.svelte";
  import { langName } from "#lib/stores/naming";
  import type { AppFile } from "#lib/stores/types";
  import VideoPlayer from "./subtitleSync/VideoPlayer.svelte";
  import AudioDelayPanel from "./audioSync/AudioDelayPanel.svelte";

  interface Props {
    file: AppFile;
    /** Index de flux SOURCE de la piste audio à caler (même clé que `track_edits`). */
    streamIndex: number;
    onclose: () => void;
  }
  let { file, streamIndex, onclose }: Props = $props();

  const stream = untrack(() => file.streams.find((s) => s.index === streamIndex && s.codec_type === "audio") ?? null);
  const rank = untrack(() => audioRankOf(file.streams, streamIndex));
  /** Valeur actuellement écrite dans les corrections du fichier (point de retour). */
  const savedMs = untrack(() => trackDelayMs(encoder.trackEdits[file.path]?.edits[String(streamIndex)], "audio"));

  const key = untrack(() => audioSessionKey(file.path, streamIndex));
  const session = untrack(() => getAudioSession(key, savedMs));
  const video = createVideoStore();

  const dirty = $derived(session.delayMs !== savedMs);
  const trackLabel = $derived(
    stream
      ? `Piste ${rank !== null ? rank + 1 : "?"} · ${langName(stream.language)} · ${stream.codec_name.toUpperCase()}${stream.title ? ` · ${stream.title}` : ""}`
      : `Piste ${streamIndex}`,
  );

  // ── Hôte minimal du lecteur (position + saut) ────────────────────────────────────────────────────
  let currentTimeMs = $state(0);
  let seekFn: ((ms: number) => void) | null = null;
  const host = {
    get currentTimeMs() { return currentTimeMs; },
    attachPlayback(onSeek: ((ms: number) => void) | null) { seekFn = onSeek; },
    setPlaybackTime(ms: number) { currentTimeMs = ms; },
  };
  const stepTime = (deltaMs: number) => seekFn?.(Math.max(0, currentTimeMs + deltaMs));

  onMount(() => {
    void video.open(file.path, webViewCanPlay, { audioIndex: rank ?? 0 });
  });
  onDestroy(() => {
    session.resumeMs = currentTimeMs > 0 ? currentTimeMs : null;
    void video.close();
  });

  function setDelay(ms: number) { session.delayMs = clampDelayMs(ms); }

  function apply() {
    if (!stream) return;
    const base = encoder.trackEdits[file.path] ?? EMPTY_TRACK_EDITS;
    // `setFileTrackEdits` retire l'entrée du fichier si plus rien n'est corrigé (décalage remis à 0 compris).
    encoder.setFileTrackEdits(file.path, normalizeTrackEdits(setTrackDelay(base, streamIndex, "audio", session.delayMs), file.streams));
    notice.show(session.delayMs === 0 ? "Décalage audio retiré." : `Décalage audio appliqué : ${describeDelay(session.delayMs)}.`);
    dropAudioSession(key);
    onclose();
  }

  async function confirmDiscard(): Promise<boolean> {
    const text = "Abandonner les modifications ? Le décalage en cours sera perdu.";
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(text, { title: "Caler l'audio", kind: "warning" });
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
    const el = document.querySelector<HTMLVideoElement>(".audio-sync-modal video");
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  }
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
    if (!(e.target as Element | null)?.closest?.(".audio-sync-modal")) return;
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

<Modal title="Caler l'audio" subtitle={file.filename} icon={Volume2} width={760} modeless class="audio-sync-modal" onclose={onclose}>
  {#if !stream || rank === null}
    <Note tone="warn">Cette piste n'est plus une piste audio du fichier.</Note>
  {:else}
    <div class="body">
      <p class="track">{trackLabel}</p>
      <VideoPlayer {host} {video} path={file.path} resumeMs={session.resumeMs} audioPicker={false} audioDelayMs={session.delayMs} />
      {#if video.mode === "proxy" && rank > 0}
        <Note tone="info">Aperçu converti pour cette piste : le calage se vérifie sur 3 extraits (début, milieu, fin).</Note>
      {/if}
      <AudioDelayPanel delayMs={session.delayMs} initialMs={savedMs} onchange={setDelay} />
    </div>
  {/if}

  {#snippet footer()}
    <div class="foot">
      <span class="hint">Écrit dans les corrections du fichier ; appliqué à l'encodage (copie ou ré-encodage).</span>
      <div class="btns">
        <Button variant="ghost" onclick={() => void cancel()}>Annuler</Button>
        <Button variant="primary" disabled={!stream || !dirty} onclick={apply} title="Appliquer au fichier (Ctrl+Entrée)">Appliquer</Button>
      </div>
    </div>
  {/snippet}
</Modal>

<style>
  .body { display: flex; flex-direction: column; gap: var(--sp-4, 16px); }
  .track { margin: 0; font-size: var(--fs-sm); color: var(--color-text); }
  .foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-3, 12px); width: 100%; }
  .hint { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .btns { display: flex; gap: var(--sp-2, 8px); }
</style>
