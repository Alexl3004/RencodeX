<!--
  AudioSyncView — piste audio écoutée dans le Studio : la caler sur l'image (voix en avance ou en retard sur les lèvres).
  - Le décalage est écrit dans les corrections de pistes du fichier (`audio_delay_ms`) ; le Rust l'applique à
    l'encodage par `-itsoffset` (aussi en mode copie). « Appliquer » l'écrit ; « Annuler » abandonne le brouillon.
  - Aperçu : le son propre de la vidéo est coupé, un `<audio>` compagnon lit la même source, recalé sur
    « position vidéo − décalage » : on entend la piste telle qu'elle sera (ou l'original, pour comparer).
  - Piste ≠ 1ʳᵉ piste audio : l'aperçu passe par le proxy ffmpeg (3 extraits) — voir docs/limitations.md.
  - Décalage : à gauche de la frise ; « Caler » (AudioTune) : mesure par repères image et son, comparaison, série.
  - Quitter le Studio garde le brouillon (`audioSyncSessions`).
-->
<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import { MenuItem } from "#components/base";
  import { Ear, Eye, X } from "@lucide/svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { EMPTY_TRACK_EDITS, normalizeTrackEdits, setTrackDelay, trackDelayMs } from "#lib/stores/encoding/trackEdits";
  import { audioRankOf, clampDelayMs, describeDelay } from "#lib/audio/audioSyncModel";
  import { audioSessionKey, dropAudioSession, getAudioSession } from "#lib/audio/audioSyncSessions.svelte";
  import { useStage } from "#lib/sync/studioStage.svelte";
  import { recorder } from "#lib/sync/studioHistory.svelte";
  import { NO_MARKERS, type AudioMarkers } from "#lib/sync/audioMarkers";
  import type { AppFile } from "#lib/stores/types";
  import SeriesDelayModal from "./SeriesDelayModal.svelte";
  import type { SyncRequest } from "#lib/stores/app/syncView.svelte";
  import { displayOrder } from "#lib/stores/app/displayOrder.svelte";
  import { seriesDelayPlan } from "#lib/sync/seriesNav";
  import { filesLabel } from "#lib/stores/files/sessionHistory";
  import AudioTune from "./AudioTune.svelte";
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

  const dirty = $derived(session.delayMs !== savedMs);
  let markers = $state<AudioMarkers>({ ...NO_MARKERS });
  let listen = $state<"shifted" | "original">("shifted");

  onDestroy(() => {
    session.resumeMs = stage.host.currentTimeMs > 0 ? stage.host.currentTimeMs : null;
    stage.history.drop(key);
  });

  const record = recorder(stage.history, key, () => session.delayMs, (ms) => { session.delayMs = ms; });
  const setDelay = (ms: number) => record(() => { session.delayMs = clampDelayMs(ms); }, `${key}:delay`);

  const markerList = $derived([
    ...(markers.imageMs !== null ? [{ ms: markers.imageMs, label: "Image" }] : []),
    ...(markers.soundMs !== null ? [{ ms: markers.soundMs, label: "Son" }] : []),
  ]);

  function apply(others = 0): boolean {
    if (!stream) return false;
    const base = encoder.trackEdits[file.path] ?? EMPTY_TRACK_EDITS;
    // `setFileTrackEdits` retire l'entrée du fichier si plus rien n'est corrigé (décalage remis à 0 compris).
    encoder.setFileTrackEdits(file.path, normalizeTrackEdits(setTrackDelay(base, streamIndex, "audio", session.delayMs), file.streams));
    notice.show(
      others > 0 ? `Décalage audio appliqué à ${filesLabel(others + 1)} : ${describeDelay(session.delayMs)}.`
        : session.delayMs === 0 ? "Décalage audio retiré." : `Décalage audio appliqué : ${describeDelay(session.delayMs)}.`,
    );
    dropAudioSession(key);
    return true;
  }

  // ── Série : le décalage recopié sur la piste audio équivalente des autres fichiers (SeriesDelayModal) ──
  const seriesReq = $derived<SyncRequest>({ kind: "audio", path: file.path, streamIndex });
  const seriesCount = $derived(seriesReq ? seriesDelayPlan(encoder.files, displayOrder.paths, file, seriesReq).targets.length : 0);
  let seriesOpen = $state(false);

  const ready = $derived(!!stream && rank !== null);
  stage.register(() => ({
    id: "audio",
    label: "Audio",
    tune,
    delay: { ms: session.delayMs, set: setDelay, disabled: !ready },
    dirty: !!stream && dirty,
    apply: () => apply(),
    discard: () => dropAudioSession(key),
    waveOffsetMs: listen === "original" ? 0 : session.delayMs,
    note: ready ? null : "Cette piste n'est plus une piste audio du fichier.",
    player: {
      resumeMs: session.resumeMs,
      startAtMs: 0,
      // Écoute décalée seulement s'il y a un décalage : sinon lecture normale (pas d'audio compagnon).
      audioDelayMs: session.delayMs === 0 ? null : listen === "original" ? 0 : session.delayMs,
      badge: session.delayMs === 0 ? "" : listen === "original" ? "Audio original" : `Audio décalé · ${describeDelay(session.delayMs)}`,
      markers: markerList,
      contextItems: markerCtx,
    },
  }));
</script>

{#snippet tune()}
  <AudioTune delayMs={session.delayMs} {savedMs} positionMs={stage.host.currentTimeMs} bind:markers bind:listen series={ready && seriesCount > 0 ? () => (seriesOpen = true) : null} onset={setDelay} onclose={() => stage.close()} />
{/snippet}

{#if seriesOpen && seriesReq}
  <SeriesDelayModal {file} request={seriesReq} delayMs={session.delayMs} what="cette piste audio" onclose={() => (seriesOpen = false)}
    onapplied={(n) => { seriesOpen = false; if (apply(n)) onclose(); }} />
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
