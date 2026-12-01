<!--
  StudioFrame — le Studio en un seul écran : UN lecteur et UNE frise pour tous les outils (#lib/sync/studioStage).
    · L'outil affiché (calage audio, calage des sous-titres, chapitres, coupes, ajout) est rendu dans `children` : il ne
      dessine que sa colonne et ses actions, et déclare ses réglages de lecteur et de frise (`stage.use`).
    · La frise montre toutes les rangées (Audio, Sous-titres, Chapitres, Coupes) ; celle de l'outil est modifiable, les
      autres en lecture (valeurs enregistrées sur le fichier). Cliquer le nom d'une rangée ouvre son outil.
    · Changer d'outil garde la vidéo et la position ; seule la piste audio écoutée peut changer (celle que l'outil
      demande, ex. la piste calée).
-->
<script lang="ts">
  import { onDestroy, onMount, untrack, type Snippet } from "svelte";
  import { Note } from "#components/base";
  import type { AppFile } from "#lib/stores/types";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { langName } from "#lib/stores/naming";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { syncEntries } from "#lib/inspector/syncEntries";
  import { requestForTab, studioTabOf, tabEntries, type StudioTab } from "#lib/sync/studioModel";
  import { createStage, cuesFor, provideStage, type Lane, type LaneId } from "#lib/sync/studioStage.svelte";
  import { createWaveformLoader } from "#lib/sync/waveformLoader.svelte";
  import type { WaveView } from "#lib/sync/waveform";
  import { webViewCanPlay } from "#lib/subtitles/videoStore.svelte";
  import { chapterLabel, effectiveChapters, relinkChapters } from "#lib/stores/encoding/chapterEdits";
  import { normalizeCuts } from "#lib/sync/cutModel";
  import SyncShell from "./SyncShell.svelte";
  import StudioPlayer from "./StudioPlayer.svelte";

  let { file, onclose, children }: { file: AppFile; onclose: () => void; children: Snippet } = $props();

  const stage = createStage();
  provideStage(stage);
  const video = stage.video;
  const tool = $derived(stage.tool);
  const durationMs = $derived(Math.round(file.duration_secs * 1000));

  // ── Lecteur : ouvert une fois pour le fichier, piste audio demandée par l'outil ──
  onMount(() => { void video.open(file.path, webViewCanPlay, { audioIndex: untrack(() => tool?.audioRank) ?? 0 }); });
  onDestroy(() => {
    stage.bindToolHost(null);
    waves.dispose();
    void video.close();
  });
  $effect(() => { stage.bindToolHost(tool?.host ?? null); });
  $effect(() => {
    const want = tool?.audioRank;
    if (want === null || want === undefined || video.status !== "ready") return;
    untrack(() => {
      if (want === video.audioIndex) return;
      const at = stage.host.currentTimeMs;
      void video.changeAudioTrack(want).then(() => video.seekReal(at));
    });
  });

  // ── Forme d'onde de la piste écoutée ──
  const audioCount = $derived(file.streams.filter((s) => s.codec_type === "audio").length);
  const waves = createWaveformLoader();
  $effect(() => { void waves.load(file.path, audioCount > 0 ? video.audioIndex : null, audioCount, file.duration_secs); });
  const wave = $derived<WaveView>({ peaks: waves.peaks, loading: waves.loading, progress: waves.progress, error: waves.error, offsetMs: tool?.waveOffsetMs ?? 0 });

  // ── Rangées de la frise ──
  const req = $derived(syncView.current?.path === file.path ? syncView.current : null);
  const tab = $derived(req ? studioTabOf(req) : null);
  const entries = $derived(syncEntries(file, encoder.trackEdits[file.path], langName));
  const hasAudio = $derived(tabEntries(entries, "audio").length > 0);
  const hasSubs = $derived(tabEntries(entries, "subtitle").length > 0);
  const savedChapters = $derived(
    relinkChapters(effectiveChapters(file), file.duration_secs).map((c, i) => ({ startMs: c.start_secs * 1000, endMs: c.end_secs * 1000, title: chapterLabel(c.title, i) })),
  );
  const savedCuts = $derived(normalizeCuts(file.cuts, durationMs).map((c) => ({ startMs: c.start_ms, endMs: c.end_ms })));
  const cached = $derived(cuesFor(file.path));

  /** Lecteur : rangées enregistrées par défaut, réglages de l'outil par-dessus. */
  /** Répliques : celles de l'outil (calage, référence du calage audio), sinon les dernières chargées pour ce fichier. */
  const player = $derived({
    chapters: savedChapters,
    cuts: savedCuts,
    ...(tool?.player ?? {}),
    after: tool?.player?.after ?? cached?.cues ?? null,
  });

  const lanes = $derived.by((): Lane[] => {
    const p = player;
    return [
      { id: "audio", label: "Audio", active: tab === "audio", disabled: !hasAudio, empty: hasAudio ? undefined : "Aucune piste audio" },
      {
        id: "subtitle", label: "Sous-titres", active: tab === "subtitle" || req?.kind === "download",
        empty: p.after ? undefined : hasSubs ? "Cliquer « Sous-titres » pour afficher les répliques" : "Aucun sous-titre",
      },
      { id: "chapters", label: "Chapitres", active: tab === "chapters", empty: "Aucun chapitre" },
      { id: "cut", label: "Coupes", active: tab === "cut", empty: "Aucun passage retiré" },
    ];
  });

  const LANE_TAB: Record<LaneId, StudioTab> = { audio: "audio", subtitle: "subtitle", chapters: "chapters", cut: "cut" };
  function openLane(id: LaneId) {
    const t = id === "subtitle" && !hasSubs ? "add" : LANE_TAB[id];
    if (t === tab && req?.kind !== "download") return;
    const r = requestForTab(file.path, t, entries, syncView.lastFor(file.path, t));
    if (r) syncView.open(r);
  }
</script>

<SyncShell
  title={tool?.title ?? "Studio"}
  {file}
  trackKey={tool?.trackKey ?? null}
  trackLabel={tool?.trackLabel ?? ""}
  class={tool?.cls ?? ""}
  help={tool?.help ?? []}
  actions={tool?.actions}
  side={tool?.side}
  {onclose}
>
  {#if tool?.note}<div class="sf-note"><Note tone="warn">{tool.note}</Note></div>{/if}
  <StudioPlayer
    {...player}
    host={stage.host}
    {video}
    path={file.path}
    {durationMs}
    fps={file.fps}
    bind:loop={stage.loop}
    {wave}
    {lanes}
    onlane={openLane}
  />
  {@render children()}
</SyncShell>

<style>
  .sf-note { flex: none; padding: var(--sp-4) var(--sp-5) 0; }
</style>
