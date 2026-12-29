<!--
  StudioPlayer — lecteur et frise du Studio : vidéo sur toute la hauteur disponible (fond des visionneuses), barre de
  lecture avec les commandes d'ajout (`commands`), colonne à droite (`side`), frise en bas sur toute la largeur.
  Moteur `videoStore` : lecture directe, sinon aperçu À LA DEMANDE (flux encodé sur la carte graphique depuis n'importe
  quelle position, Media Source), sinon proxy à extraits ; position par `requestVideoFrameCallback` ; audio compagnon
  recalé quand `audioDelayMs` est fourni (en aperçu à la demande, il a son propre flux audio : il peut être loin de la
  vidéo). La vue ouvre le store (`video.open`) ; s'y ajoutent : image précédente / suivante (`stepFrame`), boucle de
  réécoute de 5 s (`loop`), surimpression du sous-titre (`overlay`), pastille d'état (`badge`).
  `host` publie la position et reçoit les déplacements.
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { Button, Menu, MenuItem, MenuSeparator, Note, Select } from "#components/base";
  import "#components/menus/fileContext/fileContextMenu.css";
  import type { TimelineTarget } from "#lib/sync/timelineModel";
  import Loader from "#components/Loader.svelte";
  import { ChevronsLeft, ChevronsRight, Crosshair, Pause, Play, Repeat, StepBack, StepForward } from "@lucide/svelte";
  import VolumeControl from "#components/player/VolumeControl.svelte";
  import { playerVolume } from "#lib/stores/app/playerVolume.svelte";
  import { activeCues, type SubtitleTrack } from "#lib/subtitles/subtitleModel";
  import { planPreviewSync } from "#lib/audio/audioSyncModel";
  import { SPEEDS, type PlayerHost, type Speed } from "#lib/subtitles/playbackModel";
  import type { VideoStore } from "#lib/subtitles/videoStore.svelte";
  import type { StreamEngine } from "#lib/sync/streamEngine";
  import { previewCue, type StyledCuePreview } from "#lib/subtitles/assModel";
  import { DISPLAY_DEFAULTS, cueLines, formatTimestamp, type DisplaySettings } from "#lib/subtitles/syncModel";
  import { clock } from "#lib/sync/studioRows";
  import { loopAround } from "#lib/sync/audioMarkers";
  import ProxyProgress from "#components/modals/subtitleSync/ProxyProgress.svelte";
  import SyncTimeline from "./SyncTimeline.svelte";
  import { createStillFrame } from "#lib/sync/stillFrame.svelte";
  import { thumbnails } from "#lib/stores/app/thumbnails.svelte";
  import { thumbAt } from "#lib/fileTable/gridModel";

  type Cue = { startMs: number; endMs: number; text?: string };
  let {
    host, video, path, resumeMs = null, durationMs = 0, fps = 0,
    overlay = null, display = DISPLAY_DEFAULTS, startAtMs = null, audioDelayMs = null, badge = "",
    before = null, after = null, selected = null, onpick, markers = [], onretime,
    loop = $bindable(null), commands, side, heads, addTrack, cuts = null,
    contextItems, oncutedit, oncutcreate, oncutpick, selectedCut = null,
    chapters = null, selectedChapter = null, onchapterpick, onchapteredit, wave = null, lanes,
  }: {
    host: PlayerHost;
    video: VideoStore;
    path: string;
    resumeMs?: number | null;
    /** Durée du fichier (ms) : sert à la frise quand la vidéo (aperçu converti) ne la donne pas. */
    durationMs?: number;
    /** Cadence (images / s) : pas d'une image ; 0 = 25 i/s par défaut. */
    fps?: number;
    overlay?: SubtitleTrack | null;
    display?: Readonly<DisplaySettings>;
    /** Première ouverture : position de départ (ex. un peu avant la première réplique). */
    startAtMs?: number | null;
    audioDelayMs?: number | null;
    badge?: string;
    before?: readonly Cue[] | null;
    after?: readonly Cue[] | null;
    selected?: number | null;
    onpick?: (index: number) => void;
    /** Édition : bords de la réplique sélectionnée à tirer sur la frise (temps calés). */
    onretime?: (index: number, startMs: number, endMs: number) => void;
    markers?: readonly { ms: number; label: string }[];
    loop?: { startMs: number; endMs: number } | null;
    /** Commandes d'ajout, au milieu de la barre de lecture. */
    commands: import("svelte").Snippet;
    /** Colonne à droite de la vidéo. */
    side: import("svelte").Snippet;
    /** Commandes d'une rangée de la frise ; `addTrack` : à droite du zoom. */
    heads: import("svelte").Snippet<[import("#lib/sync/studioStage.svelte").LaneId]>;
    addTrack?: import("svelte").Snippet;
    /** Passages retirés (Studio › Couper), montrés sur la frise. */
    cuts?: readonly { startMs: number; endMs: number }[] | null;
    /**
     * Actions propres à la vue dans le menu de la frise (clic droit), avant les actions communes (aller ici, lire,
     * boucle). `act(fn)` ferme le menu puis exécute `fn`.
     */
    contextItems?: import("svelte").Snippet<[TimelineTarget, (fn: () => void) => void]>;
    oncutedit?: (index: number, startMs: number, endMs: number) => void;
    oncutcreate?: (startMs: number, endMs: number) => void;
    oncutpick?: (index: number) => void;
    selectedCut?: number | null;
    /** Chapitres montrés sur la frise (onglet Chapitres). */
    chapters?: readonly { startMs: number; endMs: number; title: string }[] | null;
    selectedChapter?: number | null;
    onchapterpick?: (index: number) => void;
    onchapteredit?: (index: number, startMs: number) => void;
    /** Forme d'onde de la piste écoutée, sous les répliques de la frise. */
    wave?: import("#lib/sync/waveform").WaveView | null;
    /** Rangées de la frise. */
    lanes: readonly import("#lib/sync/studioStage.svelte").Lane[];
  } = $props();

  // Vignette du fichier (celle de la file, déjà en cache le plus souvent) affichée par la vidéo tant que sa première
  // image n'est pas arrivée : le Studio montre le film tout de suite au lieu d'un cadre noir.
  $effect(() => { if (durationMs > 0) thumbnails.request(path, thumbAt(durationMs / 1000)); });
  const poster = $derived.by(() => { const t = thumbnails.get(path); return t?.status === "ok" ? t.src : undefined; });

  // Saut vers une partie pas encore chargée : l'image la plus proche s'affiche tout de suite, la vidéo la remplace.
  const DIRECT_NEAR_SEC = 5;
  const still = createStillFrame();
  /** Saut terminé. L'image a pu être présentée juste avant, `seeking` encore vrai : l'image fixe est retirée ici aussi. */
  function onSeeked() {
    syncAudio();
    requestAnimationFrame(() => requestAnimationFrame(() => { if (el && !el.seeking) still.clear(); }));
  }
  $effect(() => {
    const t = video.seekTarget;
    const mode = video.mode;
    if (!t || (mode !== "stream" && mode !== "direct")) return;
    untrack(() => {
      // Lecture directe : la WebView décode depuis l'image clé précédente (jusqu'à 1,5 s). Pas d'image fixe pour un petit
      // pas : elle montrerait une image plus ancienne que celle déjà à l'écran.
      const ready = mode === "stream" ? video.hasData(t.sec) : !!el && Math.abs(el.currentTime - t.sec) < DIRECT_NEAR_SEC;
      if (!ready) still.request(path, t.sec - (video.probe?.start_time ?? 0));
    });
  });

  let el = $state<HTMLVideoElement | null>(null);
  let aud = $state<HTMLAudioElement | null>(null);
  const shifted = $derived(audioDelayMs !== null);
  let driftTimer: ReturnType<typeof setInterval> | null = null;
  let playing = $state(false);
  let speed = $state<Speed>(1);
  let mediaDurationMs = $state(0);
  let frameHandle: number | null = null;
  let appliedSeek = 0;

  const totalMs = $derived(video.mode === "direct" && mediaDurationMs > 0 ? mediaDurationMs : durationMs);
  const frameMs = $derived(1000 / (fps > 0 ? fps : 25));
  const lines = $derived(overlay && !overlay.ass ? activeCues(overlay, host.currentTimeMs).flatMap((c) => cueLines(c.text)) : []);

  // Sous-titre stylé (ASS) : rendu au style du script, sur le rectangle réellement occupé par l'image (object-fit: contain).
  let frameW = $state(0);
  let frameH = $state(0);
  let vidW = $state(0);
  let vidH = $state(0);
  const vbox = $derived.by(() => {
    if (frameW <= 0 || frameH <= 0) return null;
    const ar = vidW > 0 && vidH > 0 ? vidW / vidH : 16 / 9;
    let w = frameW;
    let h = frameW / ar;
    if (h > frameH) { h = frameH; w = frameH * ar; }
    return { left: (frameW - w) / 2, top: (frameH - h) / 2, w, h };
  });
  /** Répliques actives regroupées par position (pavé numérique), empilées comme le ferait libass. */
  const styledGroups = $derived.by(() => {
    if (!overlay?.ass || !vbox) return [];
    const groups = new Map<number, StyledCuePreview[]>();
    for (const c of activeCues(overlay, host.currentTimeMs)) {
      const p = previewCue(overlay, c, vbox.h);
      groups.set(p.alignment, [...(groups.get(p.alignment) ?? []), p]);
    }
    return [...groups].map(([alignment, cues]) => ({
      alignment,
      row: alignment >= 7 ? "top" : alignment >= 4 ? "middle" : "bottom",
      col: (alignment - 1) % 3 === 0 ? "left" : (alignment - 1) % 3 === 1 ? "center" : "right",
      cues,
    }));
  });
  const textStyle = (p: StyledCuePreview) =>
    `font-family: "${p.fontFamily.replace(/"/g, "")}", var(--font-ui); font-size: ${p.fontSize}px; font-weight: ${p.fontWeight}; font-style: ${p.fontStyle}; color: ${p.color}; ` +
    `-webkit-text-stroke: ${p.strokeWidth}px ${p.strokeColor}; text-shadow: ${p.shadow}; ` +
    (p.box ? `background: ${p.box.color}; padding: 0 ${p.box.pad}px;` : "");
  const ts = (ms: number) => formatTimestamp(ms).replace(",", ".");
  const ranges = $derived(
    video.mode === "proxy" ? video.extracts.map((x) => ({ startMs: x.t_start_ms, endMs: x.t_start_ms + x.duration_ms })) : null,
  );

  onMount(() => {
    host.attachPlayback((ms) => void video.seekReal(ms));
  });

  // Aperçu à la demande : le moteur suit les déplacements et la lecture de l'élément vidéo.
  $effect(() => {
    if (!el || video.mode !== "stream") return;
    const node = el;
    video.bindElement(node);
    return () => video.bindElement(null);
  });

  // Écoute décalée en aperçu à la demande : flux audio à part, branché sur l'élément audio compagnon.
  let companion: StreamEngine | null = null;
  $effect(() => {
    if (!aud || !shifted || video.mode !== "stream" || !video.src) return;
    const node = aud;
    const c = untrack(() => video.createCompanion());
    if (!c) return;
    companion = c;
    c.attach(node);
    node.src = c.url;
    return () => {
      companion = null;
      c.destroy();
      node.pause();
      node.removeAttribute("src");
    };
  });

  onDestroy(() => {
    stopFrames();
    stopDrift();
    if (aud) { aud.pause(); aud.removeAttribute("src"); aud.load(); }
    host.attachPlayback(null);
    if (el) { el.pause(); el.removeAttribute("src"); el.load(); }
    void video.close();
  });

  // ── Pilotage par image ─────────────────────────────────────────────────────
  function publish(mediaTimeSec: number) {
    host.setPlaybackTime(video.reportFrame(mediaTimeSec));
    if (loop && playing && host.currentTimeMs >= loop.endMs) void video.seekReal(loop.startMs);
  }
  function scheduleFrame() {
    if (!el) return;
    if ("requestVideoFrameCallback" in el) {
      frameHandle = el.requestVideoFrameCallback((_now, meta) => {
        publish(meta.mediaTime);
        if (!el?.seeking) still.clear();
        scheduleFrame();
      });
    }
  }
  function stopFrames() {
    if (el && frameHandle !== null && "cancelVideoFrameCallback" in el) el.cancelVideoFrameCallback(frameHandle);
    frameHandle = null;
  }
  $effect(() => {
    void video.src;
    stopFrames();
    if (el && video.src) scheduleFrame();
  });

  // Reprise : là où le calage s'était arrêté, sinon la position de départ demandée.
  let resumed = false;
  $effect(() => {
    if (resumed || !video.src) return;
    const at = resumeMs ?? startAtMs;
    if (at === null) return;
    resumed = true;
    untrack(() => void video.seekReal(at));
  });

  function applySeek() {
    const t = video.seekTarget;
    if (!el || !t || t.id === appliedSeek || el.readyState < 1) return;
    appliedSeek = t.id;
    el.currentTime = t.sec;
    publish(t.sec);
  }
  $effect(() => { void video.seekTarget; applySeek(); });

  $effect(() => { if (el) el.playbackRate = speed; });
  $effect(() => { if (aud) aud.playbackRate = speed; });
  // Volume commun à tous les lecteurs (bouton + curseur vertical, Maj+↑/↓, M). Écoute décalée : la vidéo reste muette.
  $effect(() => { if (el) { el.volume = playerVolume.volume; el.muted = shifted ? true : playerVolume.muted; } });
  $effect(() => { if (aud) { aud.volume = playerVolume.volume; aud.muted = playerVolume.muted; } });

  // ── Audio compagnon : recalé sur « position vidéo − décalage » ─────────────
  function syncAudio() {
    if (!shifted || !el || !aud) return;
    if (aud.readyState < 1) {
      // Flux audio pas encore lancé : il part à la position que l'audio doit avoir (vidéo − décalage).
      companion?.request(Math.max(0, el.currentTime - (audioDelayMs ?? 0) / 1000));
      return;
    }
    const plan = planPreviewSync(el.currentTime, audioDelayMs ?? 0, aud.currentTime, aud.duration);
    if (plan.kind === "silent") {
      if (!aud.paused) aud.pause();
      return;
    }
    if (plan.kind === "seek") aud.currentTime = plan.sec;
    if (!el.paused && aud.paused) void aud.play().catch(() => {});
  }
  function startDrift() { if (driftTimer === null) driftTimer = setInterval(() => syncAudio(), 200); }
  function stopDrift() { if (driftTimer !== null) clearInterval(driftTimer); driftTimer = null; }
  $effect(() => { void audioDelayMs; untrack(() => syncAudio()); });

  function onVideoPlay() { playing = true; if (shifted) { syncAudio(); startDrift(); } }
  function onVideoPause() { playing = false; stopDrift(); aud?.pause(); }

  export function toggle() {
    if (!el) return;
    if (el.paused) void el.play().catch(() => void video.onMediaError());
    else el.pause();
  }
  const seek = (ms: number) => void video.seekReal(Math.max(0, totalMs > 0 ? Math.min(totalMs, ms) : ms));
  const jump = (deltaMs: number) => seek(host.currentTimeMs + deltaMs);
  export function stepFrame(dir: -1 | 1) {
    el?.pause();
    jump(dir * frameMs);
  }
  function toggleLoop() {
    loop = loop ? null : loopAround(host.currentTimeMs, 5_000, totalMs);
  }

  // ── Menu de la frise (clic droit, Maj+F10 / touche Menu) ──
  let ctx = $state<{ x: number; y: number; target: TimelineTarget } | null>(null);
  /** Exécute l'action PUIS ferme le menu : la cible (`{@const t}`) n'existe plus une fois `ctx` remis à `null`. */
  function act(fn: () => void) {
    try {
      fn();
    } finally {
      ctx = null;
    }
  }
  function playFrom(ms: number) {
    seek(ms);
    void el?.play().catch(() => void video.onMediaError());
  }
  const targetTitle = (t: TimelineTarget) =>
    t.kind === "cue" ? `Réplique ${t.index + 1}` : t.kind === "cut" ? `Passage retiré ${t.index + 1}` : t.kind === "chapter" ? `Chapitre ${t.index + 1}` : t.kind === "marker" ? `Repère « ${t.label} »` : "Frise";
</script>

<div class="sp">
 <div class="sp-main">
  <div class="sp-left">
  <div class="frame" bind:clientWidth={frameW} bind:clientHeight={frameH}>
    {#if video.status === "error"}
      <div class="msg"><Note tone="warn">{video.error}</Note></div>
    {:else if video.status === "probing" || video.status === "idle"}
      <p class="msg" role="status"><Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} /> Analyse du fichier…</p>
    {:else if video.proxyState === "generating"}
      <div class="msg"><ProxyProgress progress={video.progress} oncancel={() => void video.cancelProxy()} /></div>
    {:else if video.proxyState === "error"}
      <div class="msg">
        <Note tone="warn">{video.error}</Note>
        <Button size="sm" variant="secondary" onclick={() => void video.startProxy(video.audioIndex, true)}>Réessayer</Button>
      </div>
    {/if}

    <video
      bind:this={el}
      class="vid"
      src={video.src ?? undefined}
      {poster}
      preload="metadata"
      playsinline
      onloadedmetadata={() => { mediaDurationMs = Math.round((el?.duration ?? 0) * 1000); vidW = el?.videoWidth ?? 0; vidH = el?.videoHeight ?? 0; applySeek(); }}
      onplay={onVideoPlay}
      onpause={onVideoPause}
      onended={onVideoPause}
      onseeked={onSeeked}
      onratechange={() => syncAudio()}
      onerror={() => void video.onMediaError()}
      ontimeupdate={() => { if (el && frameHandle === null) publish(el.currentTime); }}
    ><track kind="captions" /></video>
    {#if still.src && (video.mode === "stream" || video.mode === "direct")}<img class="still" src={still.src} alt="" />{/if}
    {#if shifted && video.src}
      <audio bind:this={aud} src={video.mode === "stream" ? undefined : video.src} preload="auto" onloadedmetadata={() => syncAudio()} onerror={() => {}}></audio>
    {/if}

    {#if styledGroups.length > 0 && vbox}
      <div class="ass" style="left: {vbox.left}px; top: {vbox.top}px; width: {vbox.w}px; height: {vbox.h}px;" aria-live="off">
        {#each styledGroups as g (g.alignment)}
          <div class="ass-group" data-row={g.row} data-col={g.col} style="--ml: {g.cues[0].marginL}px; --mr: {g.cues[0].marginR}px; --mv: {g.cues[0].marginV}px;">
            {#each g.cues as c, i (i)}<span class="ass-text" style={textStyle(c)}>{c.text}</span>{/each}
          </div>
        {/each}
      </div>
    {/if}

    {#if lines.length > 0}
      <div class="ovl" data-pos={display.position} data-size={display.size} data-color={display.color} data-bg={display.background} data-outline={display.outline} aria-live="off">
        {#each lines as line, i (i)}<span class="ovl-line">{line}</span>{/each}
      </div>
    {/if}

    <span class="chip chip--tc">{ts(host.currentTimeMs)}</span>
    {#if badge}<span class="chip chip--badge">{badge}</span>{/if}
    {#if video.mode === "stream" && video.buffering}
      <span class="chip chip--proxy" role="status"><Loader size={10} stroke={2} color="var(--player-fg)" speed={0.8} /> Chargement de l'aperçu…</span>
    {/if}
    {#if video.mode === "proxy" && video.proxyState === "ready"}
      <span class="chip chip--proxy" title="L'aperçu converti ne couvre que des extraits ; le lecteur saute à l'extrait le plus proche.">
        {#if video.backgroundBusy}<Loader size={10} stroke={2} color="var(--player-fg)" speed={0.8} />{/if}
        Aperçu converti · {video.extracts.length} / {video.expected || 3} extraits
      </span>
    {/if}
    {#if video.notice}<div class="notice"><Note tone="info">{video.notice}</Note></div>{/if}
  </div>

  <div class="transport" role="toolbar" aria-label="Lecture et ajout">
   <div class="tp-group">
    <Button size="sm" variant="ghost" class="tp-btn" aria-label="Reculer de 5 secondes" title="−5 s" onclick={() => jump(-5000)}><ChevronsLeft class="ico" aria-hidden="true" /></Button>
    <Button size="sm" variant="ghost" class="tp-btn" aria-label="Image précédente" title="Image précédente" onclick={() => stepFrame(-1)}><StepBack class="ico" aria-hidden="true" /></Button>
    <Button size="sm" variant="secondary" class="tp-btn tp-play" aria-label={playing ? "Pause" : "Lecture"} title={playing ? "Pause (Espace)" : "Lecture (Espace)"} onclick={toggle}>
      {#if playing}<Pause class="ico" aria-hidden="true" />{:else}<Play class="ico" aria-hidden="true" />{/if}
    </Button>
    <Button size="sm" variant="ghost" class="tp-btn" aria-label="Image suivante" title="Image suivante" onclick={() => stepFrame(1)}><StepForward class="ico" aria-hidden="true" /></Button>
    <Button size="sm" variant="ghost" class="tp-btn" aria-label="Avancer de 5 secondes" title="+5 s" onclick={() => jump(5000)}><ChevronsRight class="ico" aria-hidden="true" /></Button>
    <span class="tp-time" aria-label="Position">{clock(host.currentTimeMs)}{#if totalMs > 0}<span class="tp-dur">{` / ${clock(totalMs, 0)}`}</span>{/if}</span>
   </div>
   <div class="tp-group tp-cmd">{@render commands()}</div>
   <div class="tp-group tp-end">
    <Button size="sm" variant="ghost" class="tp-btn" aria-pressed={!!loop} aria-label="Boucle de 5 secondes" title={loop ? "Arrêter la boucle" : "Réécouter 5 s en boucle autour de l'image affichée"} onclick={toggleLoop}><Repeat class="ico" aria-hidden="true" /></Button>
    <Select size="sm" class="tp-speed" aria-label="Vitesse de lecture" title="Vitesse de lecture" value={String(speed)} options={SPEEDS.map((v) => ({ value: String(v), label: `${String(v).replace(".", ",")}×` }))} onchange={(v) => (speed = Number(v) as Speed)} />
    <VolumeControl />
   </div>
  </div>
  </div>
  <aside class="sp-side" aria-label="Répliques, chapitres et coupes">{@render side()}</aside>
 </div>

  <SyncTimeline durationMs={totalMs} posMs={host.currentTimeMs} onseek={seek} {before} {after} {selected} {onpick} {onretime} {markers} {loop} {ranges} {cuts}
    oncontext={(at, target) => (ctx = { ...at, target })} {oncutedit} {oncutcreate} {oncutpick} {selectedCut}
    {chapters} {selectedChapter} {onchapterpick} {onchapteredit} {wave} {lanes} {heads} tools={addTrack} />
</div>

{#if ctx}
  {@const t = ctx.target}
  <Menu x={ctx.x} y={ctx.y} label="Frise : {targetTitle(t)}" class="ctx-menu" onclose={() => (ctx = null)}>
    <div class="ctx-filename"><span class="truncate">{targetTitle(t)}</span></div>
    <div class="ctx-detect-info">Position {ts(t.ms)}</div>
    <MenuSeparator />
    {#if contextItems}
      {@render contextItems(t, act)}
      <MenuSeparator />
    {/if}
    <MenuItem onclick={() => act(() => seek(t.ms))}><Crosshair class="ico-sm shrink-0" /> Aller ici</MenuItem>
    <MenuItem onclick={() => act(() => playFrom(t.ms))}><Play class="ico-sm shrink-0" /> Lire depuis ici</MenuItem>
    {#if loop}
      <MenuItem onclick={() => act(() => (loop = null))}><Repeat class="ico-sm shrink-0" /> Arrêter la boucle</MenuItem>
    {:else}
      <MenuItem onclick={() => act(() => (loop = loopAround(t.ms, 5_000, totalMs)))}><Repeat class="ico-sm shrink-0" /> Boucle de 5 s ici</MenuItem>
    {/if}
  </Menu>
{/if}

<style>
  .sp { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
  .sp-main { flex: 1 1 0; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) clamp(372px, 33vw, 560px); }
  .sp-left { container: studio-left / inline-size; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
  .sp-side { min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--color-layer-1); border-left: 1px solid var(--color-border); }
  .frame {
    position: relative; flex: 1 1 0; min-height: 0; display: flex; align-items: center; justify-content: center;
    overflow: hidden; background: var(--color-viewer);
  }
  .vid { max-width: 100%; max-height: 100%; width: 100%; height: 100%; object-fit: contain; }
  .still { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; pointer-events: none; }
  .msg { position: absolute; inset: 0; z-index: 2; margin: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sp-3); padding: var(--sp-6); font-size: var(--fs-sm); color: var(--player-fg-muted); }
  /* Par-dessus l'image : elle garde sa taille. */
  .notice { position: absolute; left: var(--sp-4); right: var(--sp-4); top: calc(var(--sp-7) + var(--sp-4)); z-index: 2; border-radius: var(--r-ctl); background: var(--color-layer-1); }

  .chip {
    position: absolute; z-index: 1; display: inline-flex; align-items: center; gap: var(--sp-2);
    height: 20px; padding: 0 var(--sp-3); border-radius: var(--r-ctl); background: var(--player-chip);
    font-size: var(--fs-2xs); line-height: 20px; color: var(--player-fg); font-variant-numeric: tabular-nums; pointer-events: none;
  }
  .chip--tc { top: var(--sp-4); left: var(--sp-4); font-family: var(--font-mono); }
  .chip--badge { top: var(--sp-4); right: var(--sp-4); }
  .chip--proxy { bottom: var(--sp-4); right: var(--sp-4); pointer-events: auto; }

  .transport {
    flex: none; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--sp-1) var(--sp-4);
    min-height: var(--bar-h); padding: var(--sp-2) var(--sp-5); background: var(--bar-bg); border-top: 1px solid var(--color-border);
  }
  .tp-group { display: flex; align-items: center; gap: var(--sp-1); }
  .transport :global(.btn.tp-btn) { width: var(--ctl-h-sm); padding: 0; justify-content: center; }
  .transport :global(.tp-speed) { width: 4.75rem; }
  .tp-time { min-width: 9.5rem; margin-left: var(--sp-3); font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--color-text); font-variant-numeric: tabular-nums; }
  .tp-dur { color: var(--color-subtext); }
  .tp-cmd { gap: var(--sp-2); }
  /* Place comptée : les touches s'effacent (elles restent dans les infobulles), puis les commandes passent dessous. */
  @container studio-left (max-width: 880px) { .tp-cmd :global(.kbd) { display: none; } }
  @container studio-left (max-width: 760px) { .tp-cmd { order: 3; flex-basis: 100%; } }

  /* Surimpression : mêmes réglages `data-*` que l'aperçu des anciennes fenêtres (aucun style en ligne). */
  .ovl { position: absolute; left: 0; right: 0; z-index: 1; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 0 var(--sp-6); pointer-events: none; text-align: center; color: white; }
  .ovl[data-pos="bottom"] { bottom: var(--sp-6); }
  .ovl[data-pos="top"] { top: var(--sp-7); }
  .ovl[data-pos="middle"] { top: 50%; transform: translateY(-50%); }
  .ovl[data-size="sm"] { font-size: 14px; }
  .ovl[data-size="md"] { font-size: 18px; }
  .ovl[data-size="lg"] { font-size: 24px; }
  .ovl[data-size="xl"] { font-size: 32px; }
  .ovl[data-color="white"] { color: white; }
  .ovl[data-color="yellow"] { color: yellow; }
  .ovl[data-color="cyan"] { color: cyan; }
  .ovl[data-color="red"] { color: red; }
  /* Sous-titre stylé : tailles et couleurs viennent du script (styles dynamiques), la mise en place d'ici. */
  .ass { position: absolute; z-index: 1; pointer-events: none; overflow: hidden; }
  .ass-group { position: absolute; left: var(--ml); right: var(--mr); display: flex; flex-direction: column; gap: 0; }
  .ass-group[data-row="bottom"] { bottom: var(--mv); }
  .ass-group[data-row="top"] { top: var(--mv); }
  .ass-group[data-row="middle"] { top: 50%; transform: translateY(-50%); }
  .ass-group[data-col="left"] { align-items: flex-start; text-align: left; }
  .ass-group[data-col="center"] { align-items: center; text-align: center; }
  .ass-group[data-col="right"] { align-items: flex-end; text-align: right; }
  .ass-text { white-space: pre-line; line-height: 1.2; paint-order: stroke fill; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
  .ovl-line { padding: 0 6px; border-radius: 2px; line-height: 1.25; }
  .ovl[data-bg="soft"] .ovl-line { background: rgb(0 0 0 / 0.6); }
  .ovl[data-bg="solid"] .ovl-line { background: black; }
  .ovl[data-outline="true"] .ovl-line { text-shadow: -1px -1px 0 black, 1px -1px 0 black, -1px 1px 0 black, 1px 1px 0 black; }
</style>
