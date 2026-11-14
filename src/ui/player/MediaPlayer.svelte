<!--
  MediaPlayer — lecteur du fichier inspecté, en deux tailles :
    · « mini » dans l'inspecteur : image fixe tant qu'on n'a pas lancé la lecture (parcourir la liste ne charge aucune
      vidéo), le curseur y déplace l'image ; Lecture ouvre le moteur ;
    · « full » dans la colonne centrale (même place que le calage, `PlayerView`).
  Moteur : `createVideoStore` du calage (lecture directe, sinon aperçu à la demande, sinon proxy à extraits). Chaque taille
  a le sien ; agrandir / réduire passe la position et l'état de lecture par `mediaPlayer.hand` / `take`.
  Pistes : audio (rang), sous-titre (aucun, interne, externe) et, pour un fichier terminé, source ou sortie. Les listes
  suivent le fichier (`playerTracks`) : une piste ajoutée apparaît, une piste retirée ramène sur un choix valide.
-->
<script lang="ts" module>
  /** Images fixes de la mini (avant lecture) : « chemin|seconde » → data URI, `null` = échec. Borné. */
  const POSTERS_MAX = 120;
  const posters = new Map<string, string | null>();
  function putPoster(key: string, v: string | null) {
    posters.delete(key);
    posters.set(key, v);
    if (posters.size > POSTERS_MAX) posters.delete(posters.keys().next().value as string);
  }
</script>

<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import {
    AudioLines, Captions, CaptionsOff, ChevronsLeft, ChevronsRight, ImageOff, Maximize2, Minimize2, Pause, Play, Volume2, VolumeX,
  } from "@lucide/svelte";
  import { Button, Menu, MenuItem, Note, Segmented, Select } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import ProxyProgress from "#components/modals/subtitleSync/ProxyProgress.svelte";
  import type { AppFile } from "#lib/stores/types";
  import { langName } from "#lib/stores/naming";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import { createVideoStore, webViewCanPlay } from "#lib/subtitles/videoStore.svelte";
  import { activeCues, type SubtitleTrack } from "#lib/subtitles/subtitleModel";
  import { cueLines } from "#lib/subtitles/syncModel";
  import { loadPlayerSubtitle } from "#lib/subtitles/playerSubtitle";
  import { startSecond, toTimestamp } from "#lib/inspector/previewModel";
  import {
    audioOptionsFromProbe, audioOptionsFromStreams, keepChoice, playerTimecode, subtitleOptions, type SubChoice,
  } from "#lib/inspector/playerTracks";
  import { mediaPlayer, type PlayerSource } from "#lib/stores/app/mediaPlayer.svelte";
  import { toJpegDataUri } from "#lib/stores/app/thumbnails.svelte";

  let { file, variant, onexpand, onreduce }: {
    file: AppFile;
    variant: "mini" | "full";
    /** Mini : agrandir (le parent ouvre la vue centrale). */
    onexpand?: () => void;
    /** Agrandie : réduire (retour à la liste). */
    onreduce?: () => void;
  } = $props();

  const video = createVideoStore();
  let el = $state<HTMLVideoElement | null>(null);
  let rootEl = $state<HTMLElement | null>(null);

  const choice = $derived(mediaPlayer.choiceFor(file.path));
  const outPath = $derived(file.status === "done" ? (file.result?.output_path ?? null) : null);
  const source = $derived<PlayerSource>(choice.source === "output" && outPath ? "output" : "source");
  const playPath = $derived(source === "output" && outPath ? outPath : file.path);

  let opened = $state(false);
  let playing = $state(false);
  let muted = $state(false);
  let currentMs = $state(untrack(() => startSecond(file.duration_secs) * 1000));
  let mediaDurationMs = $state(0);
  /** Position à rejoindre dès que le moteur a une source, et lecture à relancer une fois l'image prête. */
  let resumeMs: number | null = null;
  let pendingPlay = false;
  let frameHandle: number | null = null;
  let appliedSeek = 0;

  const totalMs = $derived(
    video.mode === "direct" && mediaDurationMs > 0
      ? mediaDurationMs
      : source === "output" && video.probe
        ? Math.round(video.probe.duration * 1000)
        : Math.round(file.duration_secs * 1000),
  );

  // ── Pistes ─────────────────────────────────────────────────────────────────
  const audioOptions = $derived(
    source === "output"
      ? audioOptionsFromProbe(video.probe?.audio_tracks ?? [], langName)
      : audioOptionsFromStreams(file.streams, langName),
  );
  const subOptions = $derived(source === "source" ? subtitleOptions(file.streams, file.external_subs, langName) : []);
  const audio = $derived(keepChoice(choice.audio, audioOptions, 0));
  const sub = $derived(source === "source" ? keepChoice<SubChoice>(choice.sub, subOptions, "none") : "none");

  // Piste retirée (externe dissocié, etc.) : le choix enregistré suit la liste.
  $effect(() => {
    if (source !== "source") return;
    const next = sub;
    if (untrack(() => choice.sub) !== next) untrack(() => mediaPlayer.setChoice(file.path, { sub: next }));
  });

  let subTrack = $state.raw<SubtitleTrack | null>(null);
  let subError = $state<string | null>(null);
  let subLoading = $state(false);
  $effect(() => {
    const c = sub;
    const f = file;
    let alive = true;
    subError = null;
    if (c === "none") { subTrack = null; subLoading = false; return; }
    subLoading = true;
    loadPlayerSubtitle(f, c)
      .then((t) => { if (alive) subTrack = t; })
      .catch((e) => { if (alive) { subTrack = null; subError = e instanceof Error ? e.message : String(e); } })
      .finally(() => { if (alive) subLoading = false; });
    return () => { alive = false; };
  });
  const lines = $derived(subTrack ? activeCues(subTrack, currentMs).flatMap((c) => cueLines(c.text.replace(/\\N/gi, "\n"))) : []);

  // ── Ouverture du moteur ────────────────────────────────────────────────────
  async function openAt(ms: number, autoplay: boolean) {
    opened = true;
    resumeMs = ms;
    pendingPlay = autoplay;
    mediaDurationMs = 0;
    await video.open(playPath, webViewCanPlay, { audioIndex: audio });
  }

  // Lecture d'un autre fichier (source ↔ sortie) : on rouvre à la même position.
  let lastPlayPath = untrack(() => playPath);
  $effect(() => {
    const p = playPath;
    if (p === lastPlayPath) return;
    lastPlayPath = p;
    untrack(() => { if (opened) void reopen(); });
  });
  async function reopen() {
    const wasPlaying = playing;
    el?.pause();
    await video.close();
    await openAt(currentMs, wasPlaying);
  }

  $effect(() => {
    if (!video.src || resumeMs === null) return;
    const at = resumeMs;
    resumeMs = null;
    untrack(() => void video.seekReal(at));
  });

  // Aperçu à la demande : le moteur suit les déplacements et la lecture de l'élément.
  $effect(() => {
    if (!el || video.mode !== "stream") return;
    const node = el;
    video.bindElement(node);
    return () => video.bindElement(null);
  });

  function publish(sec: number) { currentMs = video.reportFrame(sec); }
  function scheduleFrame() {
    if (!el || !("requestVideoFrameCallback" in el)) return;
    frameHandle = el.requestVideoFrameCallback((_now, meta) => { publish(meta.mediaTime); scheduleFrame(); });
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

  function applySeek() {
    const t = video.seekTarget;
    if (!el || !t || t.id === appliedSeek || el.readyState < 1) return;
    appliedSeek = t.id;
    el.currentTime = t.sec;
    publish(t.sec);
  }
  $effect(() => { void video.seekTarget; applySeek(); });
  $effect(() => { if (el) el.muted = muted; });

  function onMeta() {
    if (!el) return;
    mediaDurationMs = Math.round((el.duration || 0) * 1000);
    applySeek();
    if (pendingPlay) { pendingPlay = false; void el.play().catch(() => {}); }
  }

  // ── Commandes ──────────────────────────────────────────────────────────────
  function toggle() {
    if (!opened) { void openAt(currentMs, true); return; }
    if (!el) return;
    if (el.paused) void el.play().catch(() => void video.onMediaError());
    else el.pause();
  }
  function seek(ms: number) {
    const v = Math.max(0, totalMs > 0 ? Math.min(totalMs - 500, ms) : ms);
    if (opened) void video.seekReal(v);
    else currentMs = v;
  }
  const jump = (delta: number) => seek(currentMs + delta);

  async function pickAudio(rank: number) {
    mediaPlayer.setChoice(file.path, { audio: rank });
    if (!opened || rank === video.audioIndex) return;
    const at = currentMs;
    pendingPlay = playing;
    await video.changeAudioTrack(rank);
    resumeMs = at;
    if (video.src) { resumeMs = null; void video.seekReal(at); }
  }
  const pickSub = (c: SubChoice) => mediaPlayer.setChoice(file.path, { sub: c });
  const pickSource = (s: PlayerSource) => mediaPlayer.setChoice(file.path, { source: s });

  /** Relais pour l'autre taille (agrandir / réduire) : position et lecture en cours. */
  export function handOff() {
    mediaPlayer.hand({ path: file.path, ms: currentMs, playing });
    el?.pause();
  }
  function expand() { handOff(); onexpand?.(); }
  function reduce() { handOff(); onreduce?.(); }

  onMount(() => {
    const h = mediaPlayer.take(file.path);
    if (h) currentMs = h.ms;
    if (variant === "full") {
      void openAt(currentMs, h?.playing ?? false);
      // Après le focus posé par le cadre (bouton retour) : Espace / ← / → pilotent la lecture sans clic préalable.
      setTimeout(() => rootEl?.focus(), 0);
    } else if (h?.playing) void openAt(currentMs, true);
  });

  onDestroy(() => {
    stopFrames();
    if (el) { el.pause(); el.removeAttribute("src"); el.load(); }
    void video.close();
  });

  // Agrandi : Espace lecture / pause, ← → ±5 s (hors champ de saisie, menu ou modale).
  function onKey(e: KeyboardEvent) {
    if (variant !== "full" || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || isEditableTarget(e.target)) return;
    const t = e.target as Element | null;
    if (t && t !== document.body && !rootEl?.contains(t)) return;
    // Bouton, liste ou curseur ciblé : il garde son comportement clavier natif.
    if (t?.closest?.('button, [role="button"], [role="combobox"], input')) return;
    if (document.querySelector('[role="menu"], [role="listbox"], [aria-modal="true"]')) return;
    if (e.key === " ") { e.preventDefault(); toggle(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); jump(-5000); }
    else if (e.key === "ArrowRight") { e.preventDefault(); jump(5000); }
  }

  // ── Image fixe (mini, avant lecture) ───────────────────────────────────────
  let poster = $state<string | null>(null);
  let posterFail = $state(false);
  let posterLoading = $state(false);
  $effect(() => {
    if (opened || variant !== "mini") return;
    const path = playPath;
    const ts = toTimestamp(currentMs / 1000);
    const key = `${path}|${ts}`;
    const cached = posters.get(key);
    if (cached !== undefined) { poster = cached; posterFail = cached === null; posterLoading = false; return; }
    posterLoading = true;
    let alive = true;
    const timer = setTimeout(async () => {
      let src: string | null = null;
      try { src = toJpegDataUri(await invoke<string>("generate_thumbnail", { path, timestamp: ts })); } catch { src = null; }
      putPoster(key, src);
      if (!alive) return;
      poster = src;
      posterFail = src === null;
      posterLoading = false;
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  });

  // Mini : pistes en menus depuis la barre (pas de ligne de listes sous le lecteur).
  let trackMenu = $state<{ kind: "audio" | "sub"; x: number; y: number } | null>(null);
  function openTrackMenu(e: MouseEvent, kind: "audio" | "sub") {
    if (trackMenu?.kind === kind) { trackMenu = null; return; }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    trackMenu = { kind, x: r.right, y: r.bottom + 4 };
  }

  const busy = $derived(opened && (video.status === "probing" || (video.mode === "stream" && video.buffering)));
  const showAudio = $derived(audioOptions.length > 1);
  const showSubs = $derived(subOptions.length > 1);
</script>

<svelte:window onkeydown={onKey} />

<div class="mp mp--{variant}" bind:this={rootEl} tabindex="-1">
  <div class="mp-frame">
    {#if !opened}
      {#if poster}
        <img class="mp-poster" src={poster} alt="Image du fichier à {playerTimecode(currentMs)}" draggable="false" />
      {:else if posterFail}
        <span class="mp-msg"><ImageOff class="ico" aria-hidden="true" />Image indisponible</span>
      {/if}
      <Button variant="secondary" class="mp-bigplay" aria-label="Lire" title="Lire" onclick={toggle}><Play class="ico" aria-hidden="true" /></Button>
      {#if posterLoading}<span class="mp-corner"><Loader size={14} stroke={2} color="var(--color-text)" /></span>{/if}
    {:else}
      {#if video.status === "error"}
        <div class="mp-msg"><Note tone="warn">{video.error}</Note></div>
      {:else if video.proxyState === "generating"}
        <div class="mp-msg"><ProxyProgress progress={video.progress} oncancel={() => void video.cancelProxy()} /></div>
      {:else if video.proxyState === "error"}
        <div class="mp-msg">
          <Note tone="warn">{video.error}</Note>
          <Button size="sm" variant="secondary" onclick={() => void video.startProxy(video.audioIndex, true)}>Réessayer</Button>
        </div>
      {/if}
      <video
        bind:this={el}
        class="mp-video"
        src={video.src ?? undefined}
        preload="metadata"
        playsinline
        onloadedmetadata={onMeta}
        onplay={() => (playing = true)}
        onpause={() => (playing = false)}
        onended={() => (playing = false)}
        onerror={() => void video.onMediaError()}
        ontimeupdate={() => { if (el && frameHandle === null) publish(el.currentTime); }}
      ><track kind="captions" /></video>
      {#if busy}<span class="mp-corner" role="status" aria-label="Chargement"><Loader size={14} stroke={2} color="var(--color-text)" speed={0.8} /></span>{/if}
    {/if}
    {#if lines.length > 0}
      <div class="mp-subs" aria-live="off">{#each lines as line, i (i)}<span class="mp-line">{line}</span>{/each}</div>
    {/if}
    {#if source === "output"}<span class="mp-chip">Sortie</span>{/if}
  </div>

  {#if video.notice && opened}<p class="mp-notice">{video.notice}</p>{/if}
  {#if subError}<p class="mp-notice">Sous-titre indisponible : {subError}</p>{/if}

  <input
    class="mp-scrub"
    type="range"
    min="0"
    max={Math.max(0, totalMs)}
    step="1000"
    value={currentMs}
    oninput={(e) => seek(Number((e.currentTarget as HTMLInputElement).value))}
    aria-label="Position"
    aria-valuetext={playerTimecode(currentMs)}
  />

  <div class="mp-bar" role="toolbar" aria-label="Lecture">
    {#if variant === "full"}
      <Button size="sm" variant="ghost" aria-label="Reculer de 5 secondes" title="−5 s (←)" onclick={() => jump(-5000)}><ChevronsLeft class="ico" aria-hidden="true" /></Button>
    {/if}
    <Button size="sm" variant={variant === "full" ? "secondary" : "ghost"} aria-label={playing ? "Pause" : "Lecture"} title={variant === "full" ? (playing ? "Pause (Espace)" : "Lecture (Espace)") : playing ? "Pause" : "Lecture"} onclick={toggle}>
      {#if playing}<Pause class="ico" aria-hidden="true" />{:else}<Play class="ico" aria-hidden="true" />{/if}
    </Button>
    {#if variant === "full"}
      <Button size="sm" variant="ghost" aria-label="Avancer de 5 secondes" title="+5 s (→)" onclick={() => jump(5000)}><ChevronsRight class="ico" aria-hidden="true" /></Button>
    {/if}
    <span class="mp-time">{playerTimecode(currentMs)}<span class="mp-dur">{` / ${playerTimecode(totalMs)}`}</span></span>
    <span class="mp-gap"></span>
    {#if variant === "full"}{@render tracks()}{:else}
      {#if showAudio}
        <Button size="sm" variant="ghost" aria-label="Piste audio" title="Piste audio : {audioOptions.find((o) => o.value === audio)?.label ?? ''}" aria-haspopup="menu" aria-expanded={trackMenu?.kind === "audio"} onclick={(e) => openTrackMenu(e, "audio")}><AudioLines class="ico" aria-hidden="true" /></Button>
      {/if}
      {#if showSubs}
        <Button size="sm" variant={sub === "none" ? "ghost" : "secondary"} aria-label="Sous-titre" title="Sous-titre : {subOptions.find((o) => o.value === sub)?.label ?? ''}" aria-haspopup="menu" aria-expanded={trackMenu?.kind === "sub"} onclick={(e) => openTrackMenu(e, "sub")}>
          {#if subLoading}<Loader size={14} stroke={2} color="var(--color-subtext)" speed={0.8} />{:else if sub === "none"}<CaptionsOff class="ico" aria-hidden="true" />{:else}<Captions class="ico" aria-hidden="true" />{/if}
        </Button>
      {/if}
    {/if}
    {#if outPath}
      <Segmented compact label="Fichier lu" value={source} onchange={pickSource} options={[{ id: "source", label: "Source" }, { id: "output", label: "Sortie" }]} />
    {/if}
    <Button size="sm" variant="ghost" aria-label={muted ? "Réactiver le son" : "Couper le son"} aria-pressed={muted} onclick={() => (muted = !muted)}>
      {#if muted}<VolumeX class="ico" aria-hidden="true" />{:else}<Volume2 class="ico" aria-hidden="true" />{/if}
    </Button>
    {#if variant === "mini"}
      <Button size="sm" variant="ghost" aria-label="Agrandir le lecteur" title="Agrandir" onclick={expand}><Maximize2 class="ico" aria-hidden="true" /></Button>
    {:else}
      <Button size="sm" variant="ghost" aria-label="Réduire le lecteur" title="Réduire (Échap)" onclick={reduce}><Minimize2 class="ico" aria-hidden="true" /></Button>
    {/if}
  </div>

</div>

{#if trackMenu}
  <Menu x={trackMenu.x} y={trackMenu.y} anchor="element" alignEnd label={trackMenu.kind === "audio" ? "Piste audio" : "Sous-titre"} onclose={() => (trackMenu = null)}>
    {#if trackMenu.kind === "audio"}
      {#each audioOptions as o (o.value)}
        <MenuItem checked={o.value === audio} title={o.title} onclick={() => { trackMenu = null; void pickAudio(o.value); }}>{o.label}</MenuItem>
      {/each}
    {:else}
      {#each subOptions as o (o.value)}
        <MenuItem checked={o.value === sub} disabled={o.disabled} title={o.title} onclick={() => { trackMenu = null; pickSub(o.value); }}>{o.label}</MenuItem>
      {/each}
    {/if}
  </Menu>
{/if}

{#snippet tracks()}
  {#if showAudio || showSubs}
    <div class="mp-tracks">
      {#if showAudio}
        <Select size="sm" class="mp-track" aria-label="Piste audio" title="Piste audio" value={audio} onchange={(v) => void pickAudio(v)} options={audioOptions} />
      {/if}
      {#if showSubs}
        <Select size="sm" class="mp-track" aria-label="Sous-titre" title="Sous-titre" value={sub} onchange={pickSub} options={subOptions} />
        {#if subLoading}<Loader size={12} stroke={2} color="var(--color-subtext)" speed={0.8} />{/if}
      {/if}
    </div>
  {/if}
{/snippet}

<style>
  .mp { display: flex; flex-direction: column; min-width: 0; outline: none; }
  .mp--mini { flex: none; padding: var(--sp-4) var(--sp-5) var(--sp-3); border-bottom: 1px solid var(--color-border); }
  .mp--mini > * { width: min(100%, 360px); margin-inline: auto; }
  .mp--full { flex: 1 1 0; min-height: 0; outline: none; }

  .mp-frame {
    position: relative; overflow: hidden; container-type: size;
    display: flex; align-items: center; justify-content: center; background: var(--color-viewer);
  }
  .mp--mini .mp-frame { aspect-ratio: 16 / 9; width: 100%; border-radius: var(--r-ctl); }
  .mp--full .mp-frame { flex: 1 1 0; min-height: 200px; }
  .mp-poster, .mp-video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  .mp-msg {
    position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: var(--sp-3); padding: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); text-align: center;
  }
  .mp-frame :global(.btn.mp-bigplay) { position: relative; z-index: 1; width: var(--ctl-h-lg); height: var(--ctl-h-lg); border-radius: 50%; padding: 0; }
  .mp-corner { position: absolute; z-index: 1; right: var(--sp-3); bottom: var(--sp-3); display: inline-flex; }
  .mp-chip {
    position: absolute; z-index: 1; top: var(--sp-3); right: var(--sp-3); height: 18px; padding: 0 var(--sp-3);
    border-radius: var(--r-ctl); background: var(--scrim); font-size: var(--fs-2xs); line-height: 18px; color: var(--color-text); pointer-events: none;
  }

  /* Sous-titre : texte blanc liseré, en bas, taille proportionnelle à la hauteur de l'image. */
  .mp-subs {
    position: absolute; left: 0; right: 0; bottom: 6cqh; z-index: 1; display: flex; flex-direction: column; align-items: center;
    gap: 2px; padding: 0 var(--sp-5); pointer-events: none; text-align: center; color: white;
    font-size: clamp(11px, 5.5cqh, 34px); line-height: 1.25;
  }
  .mp-line { padding: 0 4px; text-shadow: -1px -1px 0 black, 1px -1px 0 black, -1px 1px 0 black, 1px 1px 0 black; }

  .mp-notice { margin: var(--sp-2) 0 0; font-size: var(--fs-2xs); color: var(--color-subtext); }
  .mp--full .mp-notice { margin: 0; padding: var(--sp-2) var(--sp-5); background: var(--color-layer-1); }

  .mp-scrub { height: 16px; margin: var(--sp-3) 0 0; accent-color: var(--color-accent); }
  .mp--full .mp-scrub { margin: 0; padding: var(--sp-2) var(--sp-5); height: auto; background: var(--bar-bg); border-top: 1px solid var(--color-border); box-sizing: border-box; width: 100%; }

  .mp-bar { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; margin-top: var(--sp-2); }
  .mp--full .mp-bar { margin: 0; min-height: var(--bar-h); padding: var(--sp-2) var(--sp-5); background: var(--bar-bg); }
  .mp-time { margin-left: var(--sp-2); font-family: var(--font-mono); font-size: var(--fs-2xs); color: var(--color-text); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .mp--full .mp-time { font-size: var(--fs-sm); }
  .mp-dur { color: var(--color-subtext); }
  .mp-gap { flex: 1 1 auto; }

  .mp-tracks { display: flex; align-items: center; gap: var(--sp-3); min-width: 0; margin-top: var(--sp-2); }
  .mp-tracks :global(.mp-track) { flex: 1 1 0; min-width: 0; }
  .mp--full .mp-tracks { flex: 0 1 36rem; margin: 0; }
  .mp--full .mp-tracks :global(.mp-track) { flex: 1 1 0; max-width: 18rem; }
  .mp-frame :global(.btn.mp-bigplay) { background: var(--scrim); }
</style>
