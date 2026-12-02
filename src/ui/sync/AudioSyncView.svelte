<!--
  AudioSyncView — caler une piste audio sur l'image (voix en avance ou en retard sur les lèvres), affiché EN PLACE dans la
  colonne centrale (SyncShell, direction Studio). Logique d'enregistrement inchangée :
  - Le décalage est écrit dans les corrections de pistes du fichier (`audio_delay_ms`) ; le Rust l'applique à
    l'encodage par `-itsoffset` (aussi en mode copie). « Appliquer » l'écrit ; « Annuler » abandonne le brouillon.
  - Aperçu : le son propre de la vidéo est coupé, un `<audio>` compagnon lit la même source, recalé sur
    « position vidéo − décalage » : on entend la piste telle qu'elle sera (ou l'original, pour comparer).
  - Piste ≠ 1ʳᵉ piste audio : l'aperçu passe par le proxy ffmpeg (3 extraits) — voir docs/limitations.md.
  - Outils (#lib/sync/audioMarkers) : mesure par repères image / son, boucle de 5 s, image par image, sous-titre de
    référence affiché sur la vidéo (#lib/sync/referenceSubtitle).
  - ← File d'attente / Échap reviennent à la file sans rien perdre (`audioSyncSessions`).
  - Raccourcis : ceux du calage des sous-titres, actifs seulement quand le focus est dans le calage.
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { Button, MenuItem } from "#components/base";
  import { Ear, Eye, Layers, Volume2, X } from "@lucide/svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { EMPTY_TRACK_EDITS, normalizeTrackEdits, setTrackDelay, trackDelayMs } from "#lib/stores/encoding/trackEdits";
  import { eventKey, shortcutsStore, bindingEquals, SUBTITLE_MODAL_GROUP, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { isEditableTarget, viewKeyTarget } from "#lib/ui/focusZones";
  import { playerVolume, VOLUME_STEP } from "#lib/stores/app/playerVolume.svelte";
  import { audioRankOf, clampDelayMs, describeDelay } from "#lib/audio/audioSyncModel";
  import { audioSessionKey, dropAudioSession, getAudioSession } from "#lib/audio/audioSyncSessions.svelte";
  import { subtitleRankOf } from "#lib/subtitles/trackDelayModel";
  import { useStage } from "#lib/sync/studioStage.svelte";
  import type { SubtitleTrack } from "#lib/subtitles/subtitleModel";
  import { NO_MARKERS, type AudioMarkers } from "#lib/sync/audioMarkers";
  import { loadReferenceSubtitle, type ReferenceSource } from "#lib/sync/referenceSubtitle";
  // Départ : même position que l'aperçu de l'inspecteur (10 % de la durée) ; 0:00 est souvent une image noire.
  import { langName } from "#lib/stores/naming";
  import type { AppFile } from "#lib/stores/types";
  import SyncShell from "./SyncShell.svelte";
  import SeriesDelayModal from "./SeriesDelayModal.svelte";
  import type { SyncRequest } from "#lib/stores/app/syncView.svelte";
  import { displayOrder } from "#lib/stores/app/displayOrder.svelte";
  import { seriesDelayPlan } from "#lib/sync/seriesNav";
  import { filesLabel } from "#lib/stores/files/sessionHistory";
  import StudioPlayer from "./StudioPlayer.svelte";
  import DelayBar from "./DelayBar.svelte";
  import AudioTools from "./AudioTools.svelte";
  import type { TimelineTarget } from "#lib/sync/timelineModel";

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
  const stage = useStage();
  const video = stage.video;

  const dirty = $derived(session.delayMs !== savedMs);
  let markers = $state<AudioMarkers>({ ...NO_MARKERS });
  let listen = $state<"shifted" | "original">("shifted");

  // ── Hôte minimal du lecteur (position + saut) ────────────────────────────────────────────────────
  let currentTimeMs = $state(0);
  let seekFn: ((ms: number) => void) | null = null;
  const host = {
    get currentTimeMs() { return currentTimeMs; },
    attachPlayback(onSeek: ((ms: number) => void) | null) { seekFn = onSeek; },
    setPlaybackTime(ms: number) { currentTimeMs = ms; },
  };
  const stepTime = (deltaMs: number) => seekFn?.(Math.max(0, currentTimeMs + deltaMs));

  onDestroy(() => {
    session.resumeMs = currentTimeMs > 0 ? currentTimeMs : null;
  });

  function setDelay(ms: number) { session.delayMs = clampDelayMs(ms); }

  // ── Sous-titre de référence (sous-titres texte du fichier, internes ou externes) ───────────────────
  const TEXT_CODECS = new Set(["subrip", "srt", "ass", "ssa", "webvtt", "mov_text", "text"]);
  const refSources = $derived.by(() => {
    const out: { value: string; label: string; src: ReferenceSource }[] = [];
    const edits = encoder.trackEdits[file.path];
    let n = 0;
    for (const s of file.streams) {
      if (s.codec_type !== "subtitle") continue;
      n++;
      const r = subtitleRankOf(file.streams, s.index);
      if (!TEXT_CODECS.has(s.codec_name.toLowerCase()) || r === null) continue;
      out.push({
        value: `subtitle:${s.index}`,
        label: [`Sous-titre ${n}`, langName(s.language), s.title?.trim()].filter(Boolean).join(" · "),
        src: { kind: "internal", videoPath: file.path, subRank: r, offsetMs: trackDelayMs(edits?.edits[String(s.index)], "subtitle") },
      });
    }
    for (const x of file.external_subs ?? []) {
      out.push({
        value: `external:${x.path}`,
        label: `Externe · ${langName(x.language)} · ${x.path.split(/[\\/]/).pop() ?? x.path}`,
        src: { kind: "external", path: x.path, offsetMs: x.offset_ms ?? 0 },
      });
    }
    return out;
  });
  let refKey = $state("");
  let refTrack = $state.raw<SubtitleTrack | null>(null);
  let refLoading = $state(false);
  let refError = $state<string | null>(null);
  let refEpoch = 0;
  async function pickRef(k: string) {
    refKey = k;
    refError = null;
    refTrack = null;
    const my = ++refEpoch;
    const src = refSources.find((r) => r.value === k)?.src;
    if (!src) return;
    refLoading = true;
    try {
      const t = await loadReferenceSubtitle(src);
      if (my === refEpoch) refTrack = t;
    } catch (e) {
      if (my === refEpoch) refError = e instanceof Error ? e.message : String(e);
    } finally {
      if (my === refEpoch) refLoading = false;
    }
  }

  const markerList = $derived([
    ...(markers.imageMs !== null ? [{ ms: markers.imageMs, label: "Image" }] : []),
    ...(markers.soundMs !== null ? [{ ms: markers.soundMs, label: "Son" }] : []),
  ]);

  function apply(others = 0) {
    if (!stream) return;
    const base = encoder.trackEdits[file.path] ?? EMPTY_TRACK_EDITS;
    // `setFileTrackEdits` retire l'entrée du fichier si plus rien n'est corrigé (décalage remis à 0 compris).
    encoder.setFileTrackEdits(file.path, normalizeTrackEdits(setTrackDelay(base, streamIndex, "audio", session.delayMs), file.streams));
    notice.show(
      others > 0 ? `Décalage audio appliqué à ${filesLabel(others + 1)} : ${describeDelay(session.delayMs)}.`
        : session.delayMs === 0 ? "Décalage audio retiré." : `Décalage audio appliqué : ${describeDelay(session.delayMs)}.`,
    );
    dropAudioSession(key);
    onclose();
  }

  // ── Série : le décalage recopié sur la piste audio équivalente des autres fichiers (SeriesDelayModal) ──
  const seriesReq = $derived<SyncRequest>({ kind: "audio", path: file.path, streamIndex });
  const seriesCount = $derived(seriesReq ? seriesDelayPlan(encoder.files, displayOrder.paths, file, seriesReq).targets.length : 0);
  let seriesOpen = $state(false);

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

  // ── Raccourcis (mêmes touches que le calage des sous-titres) ─────────────────────────────────────
  function toggleVideo() {
    const el = document.querySelector<HTMLVideoElement>(".studio-frame video");
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  }
  const nudge = (delta: number) => setDelay(session.delayMs + delta);
  const ACTIONS: Partial<Record<ShortcutId, () => void>> = {
    "sub-play-pause": toggleVideo,
    "sub-back-5s": () => stepTime(-5000),
    "sub-forward-5s": () => stepTime(5000),
    "sub-volume-up": () => playerVolume.step(VOLUME_STEP),
    "sub-volume-down": () => playerVolume.step(-VOLUME_STEP),
    "sub-mute": () => playerVolume.toggleMute(),
    "sub-seek-start": () => stepTime(-currentTimeMs),
    "sub-seek-end": () => stepTime(endMs() - currentTimeMs),
    "sub-offset-minus-100": () => nudge(-100),
    "sub-offset-plus-100": () => nudge(100),
    "sub-offset-minus-1s": () => nudge(-1000),
    "sub-offset-plus-1s": () => nudge(1000),
    "sub-add": () => stage.applyAll(),
  };
  const SHORTCUT_IDS: ShortcutId[] = ["sub-play-pause", "sub-back-5s", "sub-forward-5s", "sub-volume-up", "sub-volume-down", "sub-mute", "sub-seek-start", "sub-seek-end", "sub-offset-minus-100", "sub-offset-plus-100", "sub-offset-minus-1s", "sub-offset-plus-1s", "sub-add"];

  const endMs = () => Math.max(0, Math.round(file.duration_secs * 1000) - 2000);

  function onKeydown(e: KeyboardEvent) {
    if (e.repeat && e.key === "Enter") return;
    if (shortcutsStore.capturing) return;
    // Calage ouvert : le clavier est pour lui même si le focus est resté sur la liste ou l'inspecteur (hors saisie).
    const zone = viewKeyTarget(e.target, document.querySelector(".studio-frame"));
    if (!zone.owns) return;
    // Studio sans onglets : seul l’outil qui a la main traite le clavier (sauf ses touches rapides).
    if (!stage.ownsKey("audio", e.key)) return;
    const pressed = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey, key: eventKey(e) };
    const hit = shortcutsStore.shortcuts.find((sc) => sc.group === SUBTITLE_MODAL_GROUP && bindingEquals(sc.binding, pressed));
    if (!hit) return;
    const run = ACTIONS[hit.id];
    if (!run) return;
    const typing = isEditableTarget(e.target);
    if (typing && !pressed.ctrl) return;
    if (typing && (pressed.key === "ArrowLeft" || pressed.key === "ArrowRight")) return;
    if ((e.target as HTMLElement | null)?.closest?.("[role='slider'], [role='listbox']") && (pressed.key === "ArrowLeft" || pressed.key === "ArrowRight")) return;
    if (zone.inside && !pressed.ctrl && (e.target as HTMLElement | null)?.closest?.("button, [role='tab'], [role='switch']") && pressed.key === " ") return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!zone.inside) document.querySelector<HTMLElement>(".studio-frame")?.focus({ preventScroll: true });
    run();
  }
  onMount(() => {
    window.addEventListener("keydown", onKeydown, true);
    return () => window.removeEventListener("keydown", onKeydown, true);
  });

  // ── Studio sans onglets : l'outil Audio se déclare à la scène (rangée Audio, colonne, barre, appliquer) ──
  function discard() { dropAudioSession(key); }
  stage.register(() => ({
    id: "audio",
    label: "Audio",
    side,
    controls: delayBar,
    extra: seriesCount > 0 ? seriesBtn : undefined,
    host,
    help: SHORTCUT_IDS,
    dirty: !!stream && dirty,
    apply: () => apply(),
    discard,
    waveOffsetMs: listen === "original" ? 0 : session.delayMs,
    note: !stream || rank === null ? "Cette piste n'est plus une piste audio du fichier." : null,
    player: {
      resumeMs: session.resumeMs,
      startAtMs: 0,
      overlay: refTrack,
      // Écoute décalée seulement s'il y a un décalage : sinon lecture normale (pas d'audio compagnon).
      audioDelayMs: session.delayMs === 0 ? null : listen === "original" ? 0 : session.delayMs,
      badge: session.delayMs === 0 ? "" : listen === "original" ? "Audio original" : `Audio décalé · ${describeDelay(session.delayMs)}`,
      after: refTrack?.cues ?? null,
      markers: markerList,
      contextItems: markerCtx,
    },
  }));
</script>


  {#snippet seriesBtn()}
    <Button size="md" variant="ghost" disabled={!stream} onclick={() => (seriesOpen = true)} title="Appliquer ce décalage audio à la piste équivalente d'autres fichiers de la file (une saison, par exemple)"><Layers class="ico" aria-hidden="true" />Audio à la série…</Button>
  {/snippet}

  {#snippet side()}
    <div class="tools">
      <AudioTools
        delayMs={session.delayMs}
        positionMs={currentTimeMs}
        bind:markers
        bind:listen
        onapply={setDelay}
        refOptions={refSources.map((r) => ({ value: r.value, label: r.label }))}
        {refKey}
        onpickref={(k) => void pickRef(k)}
        {refLoading}
        {refError}
      />
    </div>
    <p class="hint">Écrit dans les corrections du fichier ; appliqué à l'encodage (copie ou ré-encodage).</p>
  {/snippet}

{#if seriesOpen && seriesReq}
  <SeriesDelayModal {file} request={seriesReq} delayMs={session.delayMs} what="cette piste audio" onclose={() => (seriesOpen = false)}
    onapplied={(n) => { seriesOpen = false; apply(n); }} />
{/if}

{#snippet markerCtx(t: TimelineTarget, act: (fn: () => void) => void)}
  {#if t.kind === "marker"}
    <MenuItem onclick={() => act(() => (markers = t.label === "Image" ? { ...markers, imageMs: null } : { ...markers, soundMs: null }))}>
      <X class="ico-sm shrink-0" /> Supprimer le repère
    </MenuItem>
  {:else}
    <MenuItem title="Instant où l'on VOIT l'événement (lèvres, claquement)" onclick={() => act(() => (markers = { ...markers, imageMs: Math.round(t.ms) }))}>
      <Eye class="ico-sm shrink-0" /> Repère image ici
    </MenuItem>
    <MenuItem title="Instant où l'on ENTEND l'événement" onclick={() => act(() => (markers = { ...markers, soundMs: Math.round(t.ms) }))}>
      <Ear class="ico-sm shrink-0" /> Repère son ici
    </MenuItem>
  {/if}
{/snippet}

{#snippet delayBar()}
  <DelayBar delayMs={session.delayMs} initialMs={savedMs} onchange={setDelay} />
{/snippet}

<style>
  .tools { flex: 1 1 auto; padding: var(--sp-4) var(--sp-5); }
  .hint { flex: none; margin: 0; padding: var(--sp-3) var(--sp-5); border-top: 1px solid var(--color-border); font-size: var(--fs-xs); color: var(--color-subtext2); }
</style>
