<!--
  StudioFrame — le Studio SANS ONGLETS : un lecteur, une frise, et tous les outils actifs en même temps
  (#lib/sync/studioStage).
    · Outils montés ensemble : calage audio (piste écoutée), calage du sous-titre affiché (ou aperçu d'un sous-titre
      téléchargé), chapitres, coupes ; « Ajouter » à la demande. Chacun déclare sa rangée, sa colonne, sa barre.
    · Frise : quatre rangées (Audio, Sous-titres, Chapitres, Coupes), toutes modifiables directement. Cliquer un
      élément le sélectionne : la colonne de droite et la barre sous la vidéo passent à son outil. Rien de sélectionné
      (Échap, ou « ← » de la colonne) : le résumé du fichier, où l'on choisit la piste écoutée et le sous-titre affiché.
    · Barre de tête : actions propres aux outils (« À la série… », « Créer un sous-titre externe »…), puis UN « Annuler »
      et UN « Appliquer » pour toutes les modifications en attente (décalages, chapitres, coupes).
    · Une demande extérieure (`syncView.open`, ex. depuis l'inspecteur) choisit la piste et sélectionne son outil.
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { ArrowLeft, Plus } from "@lucide/svelte";
  import { Button, MenuSeparator, Note } from "#components/base";
  import type { AppFile } from "#lib/stores/types";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { langName } from "#lib/stores/naming";
  import { syncView, syncRequestKey, type SyncRequest } from "#lib/stores/app/syncView.svelte";
  import { syncEntries, type SyncEntry } from "#lib/inspector/syncEntries";
  import { entryKeyOf, tabEntries } from "#lib/sync/studioModel";
  import { createStage, cuesFor, provideStage, type Lane, type ToolId } from "#lib/sync/studioStage.svelte";
  import { createWaveformLoader } from "#lib/sync/waveformLoader.svelte";
  import type { WaveView } from "#lib/sync/waveform";
  import type { TimelineTarget } from "#lib/sync/timelineModel";
  import { listenTrackFor, rememberListenTrack } from "#lib/sync/listenTrack";
  import { webViewCanPlay } from "#lib/subtitles/videoStore.svelte";
  import { chapterLabel, effectiveChapters, relinkChapters } from "#lib/stores/encoding/chapterEdits";
  import { describeLength, normalizeCuts, removedMs } from "#lib/sync/cutModel";
  import SyncShell from "./SyncShell.svelte";
  import StudioPlayer from "./StudioPlayer.svelte";
  import StudioSummary from "./StudioSummary.svelte";
  import AudioSyncView from "./AudioSyncView.svelte";
  import SubtitleDelayView from "./SubtitleDelayView.svelte";
  import SubtitleSyncView from "./SubtitleSyncView.svelte";
  import StudioChaptersView from "./StudioChaptersView.svelte";
  import StudioCutView from "./StudioCutView.svelte";
  import StudioAddView from "./StudioAddView.svelte";

  let { file, onclose }: { file: AppFile; onclose: () => void } = $props();

  const stage = createStage();
  provideStage(stage);
  const video = stage.video;
  const durationMs = $derived(Math.round(file.duration_secs * 1000));

  // ── Pistes du fichier ──
  const entries = $derived(syncEntries(file, encoder.trackEdits[file.path], langName));
  const audioEntries = $derived(tabEntries(entries, "audio"));
  const subEntries = $derived(tabEntries(entries, "subtitle"));
  const audioStreams = $derived(file.streams.filter((s) => s.codec_type === "audio"));
  const rankOfStream = (index: number) => audioStreams.findIndex((s) => s.index === index);

  // ── Sélection initiale : la demande qui a ouvert le Studio ──
  const TOOL_OF: Record<SyncRequest["kind"], ToolId | null> = {
    audio: "audio", subtitle: "subtitle", external: "subtitle", download: "subtitle", add: "add", cut: "cut", chapters: "chapters", player: null,
  };
  const first = untrack(() => (syncView.current?.path === file.path ? syncView.current : null));
  stage.listenRank = untrack(() =>
    first?.kind === "audio" ? Math.max(0, rankOfStream(first.streamIndex)) : listenTrackFor(file.path, audioStreams.length),
  );
  const isSubReq = (r: SyncRequest | null): r is SyncRequest => !!r && (r.kind === "subtitle" || r.kind === "external" || r.kind === "download");
  let subReq = $state<SyncRequest | null>(untrack(() =>
    isSubReq(first) ? first : (syncView.lastFor(file.path, "subtitle") ?? tabEntries(syncEntries(file, encoder.trackEdits[file.path], langName), "subtitle")[0]?.request ?? null),
  ));
  stage.focus = first ? TOOL_OF[first.kind] : null;

  // Demande extérieure (inspecteur, « Prévisualiser » d'un résultat…) : piste choisie et outil sélectionné.
  let lastKey = first ? syncRequestKey(first) : "";
  $effect(() => {
    const r = syncView.current;
    if (!r || r.path !== file.path) return;
    const k = syncRequestKey(r);
    if (k === lastKey) return;
    lastKey = k;
    untrack(() => {
      if (r.kind === "audio") pickListen(Math.max(0, rankOfStream(r.streamIndex)));
      if (isSubReq(r)) subReq = r;
      stage.focus = TOOL_OF[r.kind];
    });
  });

  function pickListen(rank: number) {
    stage.listenRank = rank;
    rememberListenTrack(file.path, rank);
  }
  const audioStreamIndex = $derived(audioStreams[stage.listenRank]?.index ?? null);

  // ── Lecteur : ouvert une fois, piste audio = piste écoutée ──
  onMount(() => { void video.open(file.path, webViewCanPlay, { audioIndex: stage.listenRank }); });
  onDestroy(() => {
    stage.syncHosts([]);
    waves.dispose();
    void video.close();
  });
  $effect(() => {
    const want = stage.listenRank;
    if (audioStreams.length === 0 || video.status !== "ready") return;
    untrack(() => {
      if (want === video.audioIndex) return;
      const at = stage.host.currentTimeMs;
      void video.changeAudioTrack(want).then(() => video.seekReal(at));
    });
  });

  // ── Outils déclarés ──
  const tools = $derived(stage.tools);
  const sub = $derived(stage.tool("subtitle"));
  const aud = $derived(stage.tool("audio"));
  const chap = $derived(stage.tool("chapters"));
  const cut = $derived(stage.tool("cut"));
  const lead = $derived(stage.lead());
  const leadTool = $derived(lead ? stage.tool(lead) : null);
  const focusTool = $derived(stage.focus ? stage.tool(stage.focus) : null);
  $effect(() => { stage.syncHosts(tools.flatMap((t) => (t.host ? [t.host] : []))); });

  // ── Forme d'onde de la piste écoutée ──
  const waves = createWaveformLoader();
  $effect(() => { void waves.load(file.path, audioStreams.length > 0 ? video.audioIndex : null, audioStreams.length, file.duration_secs); });
  const wave = $derived<WaveView>({ peaks: waves.peaks, loading: waves.loading, progress: waves.progress, error: waves.error, level: waves.level, offsetMs: aud?.waveOffsetMs ?? 0 });
  // La partie visible d'abord : l'onde suit la tête de lecture pendant que le reste du fichier est parcouru.
  $effect(() => {
    const at = stage.host.currentTimeMs - (aud?.waveOffsetMs ?? 0);
    untrack(() => waves.focus(at));
  });

  // ── Rangées : chaque outil apporte la sienne ; valeurs enregistrées tant qu'un outil n'est pas prêt ──
  const savedChapters = $derived(
    relinkChapters(effectiveChapters(file), file.duration_secs).map((c, i) => ({ startMs: c.start_secs * 1000, endMs: c.end_secs * 1000, title: chapterLabel(c.title, i) })),
  );
  const savedCuts = $derived(normalizeCuts(file.cuts, durationMs).map((c) => ({ startMs: c.start_ms, endMs: c.end_ms })));
  const cached = $derived(cuesFor(file.path));
  /** Sélectionner un élément sur la frise donne la main à son outil. */
  const focusing = <A extends unknown[]>(id: ToolId, fn: ((...a: A) => void) | undefined) =>
    fn ? (...a: A) => { stage.focus = id; fn(...a); } : undefined;

  const player = $derived.by(() => {
    const sp = sub?.player;
    const ap = aud?.player;
    const cp = chap?.player;
    const kp = cut?.player;
    return {
      resumeMs: sp?.resumeMs ?? ap?.resumeMs ?? null,
      startAtMs: sp?.startAtMs ?? 0,
      overlay: sp?.overlay ?? ap?.overlay ?? null,
      display: sp?.display,
      badge: leadTool?.player?.badge || sp?.badge || "",
      before: sp?.before ?? null,
      after: sp?.after ?? ap?.after ?? cached?.cues ?? null,
      selected: stage.focus === "subtitle" ? (sp?.selected ?? null) : null,
      onpick: focusing("subtitle", sp?.onpick),
      onretime: sp?.onretime,
      audioDelayMs: ap?.audioDelayMs ?? null,
      markers: [...(ap?.markers ?? []), ...(kp?.markers ?? [])],
      chapters: cp?.chapters ?? savedChapters,
      selectedChapter: stage.focus === "chapters" ? (cp?.selectedChapter ?? null) : null,
      onchapterpick: focusing("chapters", cp?.onchapterpick),
      onchapteredit: focusing("chapters", cp?.onchapteredit),
      cuts: kp?.cuts ?? savedCuts,
      selectedCut: stage.focus === "cut" ? (kp?.selectedCut ?? null) : null,
      oncutpick: focusing("cut", kp?.oncutpick),
      oncutedit: focusing("cut", kp?.oncutedit),
      oncutcreate: focusing("cut", kp?.oncutcreate),
    };
  });

  const LANE_OF: Partial<Record<ToolId, Lane["id"]>> = { audio: "audio", subtitle: "subtitle", chapters: "chapters", cut: "cut" };
  const lanes = $derived.by((): Lane[] => {
    const on = stage.focus ? LANE_OF[stage.focus] : undefined;
    return [
      { id: "audio", label: "Audio", active: on === "audio", empty: audioEntries.length ? undefined : "Aucune piste audio" },
      { id: "subtitle", label: "Sous-titres", active: on === "subtitle", empty: player.after ? undefined : subEntries.length ? "Chargement des répliques…" : "Aucun sous-titre" },
      { id: "chapters", label: "Chapitres", active: on === "chapters", empty: "Aucun chapitre" },
      { id: "cut", label: "Coupes", active: on === "cut", empty: "Aucun passage retiré" },
    ];
  });

  // ── Barre sous la vidéo : commandes de l'outil qui a la main + commandes rapides des autres ──
  const quick = $derived(tools.filter((t) => t.id !== lead).flatMap((t) => t.quick ?? []));

  // ── Appliquer / Annuler : toutes les modifications en attente ──
  const pending = $derived(tools.filter((t) => t.dirty && t.apply));
  const pendingIds = $derived(new Set(pending.map((t) => t.id)));
  function applyAll() {
    const list = pending;
    if (list.length === 0) return;
    for (const t of list) t.apply?.();
    notice.show(list.length === 1 ? `${list[0].label} : modification appliquée.` : `Modifications appliquées : ${list.map((t) => t.label.toLowerCase()).join(", ")}.`);
    onclose();
  }
  stage.setApplyAll(applyAll);
  async function confirmDiscard(): Promise<boolean> {
    const text = "Abandonner les modifications en cours (décalages, chapitres, coupes) ?";
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(text, { title: "Studio", kind: "warning" });
    } catch {
      return window.confirm(text);
    }
  }
  async function cancelAll() {
    if (pending.length > 0 && !(await confirmDiscard())) return;
    for (const t of tools) t.discard?.();
    onclose();
  }

  // ── Résumé ──
  const listenKey = $derived(audioStreamIndex !== null ? `audio:${audioStreamIndex}` : null);
  const subtitleKey = $derived(subReq ? entryKeyOf(subReq) : null);
  const chaptersText = $derived(savedChapters.length === 0 ? "Aucun chapitre" : `${savedChapters.length} chapitre${savedChapters.length > 1 ? "s" : ""}`);
  const cutsText = $derived.by(() => {
    const c = normalizeCuts(file.cuts, durationMs);
    return c.length === 0 ? "Aucun passage retiré" : `${c.length} passage${c.length > 1 ? "s" : ""} retiré${c.length > 1 ? "s" : ""} · −${describeLength(removedMs(c))}`;
  });
  function openAudio(e: SyncEntry) {
    if (e.request.kind === "audio") pickListen(Math.max(0, rankOfStream(e.request.streamIndex)));
    stage.focus = "audio";
  }
  function openSubtitle(e: SyncEntry) {
    subReq = e.request;
    syncView.open(e.request);
    stage.focus = "subtitle";
  }
  /** Échap : désélectionne (retour au résumé) avant de quitter le Studio. */
  function back(): boolean {
    if (!stage.focus) return false;
    stage.focus = null;
    return true;
  }
  const notes = $derived(tools.flatMap((t) => (t.note ? [t.note] : [])));
</script>

{#snippet headActions()}
  {#each tools as t (t.id)}{#if t.extra}{@render t.extra()}{/if}{/each}
  <Button size="md" variant="ghost" onclick={() => void cancelAll()} title="Abandonner toutes les modifications en cours et revenir à la file">Annuler</Button>
  <Button size="md" variant="primary" disabled={pending.length === 0} onclick={applyAll}
    title={pending.length ? `Écrire : ${pending.map((t) => t.label.toLowerCase()).join(", ")} (Ctrl+Entrée)` : "Aucune modification en attente"}>
    Appliquer{pending.length > 1 ? ` (${pending.length})` : ""}
  </Button>
{/snippet}

{#snippet column()}
  <div class="sf-head">
    {#if focusTool}
      <Button size="sm" variant="ghost" class="sf-back" aria-label="Retour au résumé" title="Retour au résumé du fichier (Échap)" onclick={() => (stage.focus = null)}><ArrowLeft class="ico" aria-hidden="true" /></Button>
    {/if}
    <h2 class="sf-title">{focusTool?.label ?? "Résumé"}</h2>
    {#if stage.focus && pendingIds.has(stage.focus)}<span class="sf-dot" title="Modifié, pas encore appliqué" aria-label="modifié"></span>{/if}
    <span class="sf-gap"></span>
    {#if stage.focus !== "add"}
      <Button size="sm" variant="ghost" title="Ajouter une piste audio ou un sous-titre (OpenSubtitles, fichier local)" onclick={() => (stage.focus = "add")}><Plus class="ico" aria-hidden="true" />Ajouter</Button>
    {/if}
  </div>
  {#each notes as n (n)}<div class="sf-note"><Note tone="warn">{n}</Note></div>{/each}
  {#if focusTool?.side}
    <div class="sf-panel">{@render focusTool.side()}</div>
  {:else}
    <StudioSummary audio={audioEntries} subtitles={subEntries} {listenKey} {subtitleKey} chapters={chaptersText} cuts={cutsText}
      pending={pendingIds} onaudio={openAudio} onsubtitle={openSubtitle} onopen={(id) => (stage.focus = id)} />
  {/if}
{/snippet}

{#snippet bar()}
  {#if leadTool?.controls}{@render leadTool.controls()}{/if}
  {#if quick.length > 0}
    <div class="sf-quick" role="group" aria-label="Commandes rapides">
      {#each quick as q (q.label)}
        <Button size="sm" variant="ghost" disabled={q.disabled} title={q.title ?? q.label} onclick={q.run}>
          {q.label}{#if q.key}<kbd class="kbd sf-kbd">{q.key.toUpperCase()}</kbd>{/if}
        </Button>
      {/each}
    </div>
  {/if}
{/snippet}

<!-- Clic droit sur la frise : actions de l'élément visé, ou de la rangée visée (toutes sur la règle). -->
{#snippet ctx(t: TimelineTarget, act: (fn: () => void) => void)}
  {@const sc = sub?.player?.contextItems}
  {@const ac = aud?.player?.contextItems}
  {@const cc = chap?.player?.contextItems}
  {@const kc = cut?.player?.contextItems}
  {#if t.kind === "cue"}
    {#if sc}{@render sc(t, act)}{/if}
  {:else if t.kind === "cut"}
    {#if kc}{@render kc(t, act)}{/if}
  {:else if t.kind === "chapter"}
    {#if cc}{@render cc(t, act)}{/if}
  {:else if t.kind === "marker"}
    {#if ac}{@render ac(t, act)}{/if}
  {:else if t.lane === "subtitle"}
    {#if sc}{@render sc(t, act)}{/if}
  {:else if t.lane === "audio"}
    {#if ac}{@render ac(t, act)}{/if}
  {:else if t.lane === "chapters"}
    {#if cc}{@render cc(t, act)}{/if}
  {:else if t.lane === "cut"}
    {#if kc}{@render kc(t, act)}{/if}
  {:else}
    {#if sc}{@render sc(t, act)}<MenuSeparator />{/if}
    {#if cc}{@render cc(t, act)}<MenuSeparator />{/if}
    {#if kc}{@render kc(t, act)}{/if}
  {/if}
{/snippet}

<SyncShell title="Studio" {file} class="studio-frame" help={leadTool?.help ?? []} actions={headActions} side={column} {onclose} onback={back}>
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
    controls={bar}
    contextItems={ctx}
  />
  <!-- Outils : ils ne dessinent rien ici (leur colonne et leur barre passent par la scène), seulement leurs fenêtres. -->
  {#if audioStreamIndex !== null}
    {#key audioStreamIndex}<AudioSyncView {file} streamIndex={audioStreamIndex} {onclose} />{/key}
  {/if}
  {#if subReq}
    {#key syncRequestKey(subReq)}
      {#if subReq.kind === "subtitle"}
        <SubtitleDelayView {file} streamIndex={subReq.streamIndex} {onclose} />
      {:else if subReq.kind === "external"}
        <SubtitleDelayView {file} externalPath={subReq.externalPath} {onclose} />
      {:else if subReq.kind === "download"}
        <SubtitleSyncView {file} result={subReq.result} srtPath={subReq.srtPath} {onclose} />
      {/if}
    {/key}
  {/if}
  <StudioChaptersView {file} {onclose} />
  <StudioCutView {file} {onclose} />
  {#if stage.focus === "add"}<StudioAddView {file} {onclose} />{/if}
</SyncShell>

<style>
  .sf-head { flex: none; display: flex; align-items: center; gap: var(--sp-3); height: var(--bar-h); padding: 0 var(--sp-4) 0 var(--sp-5); border-bottom: 1px solid var(--color-border); }
  .sf-head :global(.btn.sf-back) { width: var(--ctl-h-sm); padding: 0; justify-content: center; }
  .sf-title { margin: 0; font-size: var(--fs-body); font-weight: 600; color: var(--color-text); }
  .sf-dot { width: var(--sp-3); height: var(--sp-3); border-radius: 50%; background: var(--color-warning); }
  .sf-gap { flex: 1 1 0; }
  .sf-note { flex: none; padding: var(--sp-4) var(--sp-4) 0; }
  .sf-panel { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
  .sf-quick { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-5); border-top: 1px solid var(--color-border); }
  /* Touche en pastille (.kbd, app.css) : en texte nu, « I » se lisait comme un curseur collé au libellé. */
  .sf-kbd { margin-left: var(--sp-2); }
</style>
