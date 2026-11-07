<!--
  VideoPlayer — lecture vidéo (direct ou proxy) de la modale de calage ET de l'éditeur de chapitres.
  `host` (position, publication de l'image affichée, demande de déplacement) est tout ce dont le lecteur a besoin ;
  `sync`, facultatif, ajoute la surimpression du sous-titre calé et le départ « un peu avant la première réplique ».
  `audioPicker={false}` masque le choix de piste (changer de piste passe par le proxy : inutile dans l'éditeur de chapitres).
  La position vient de `requestVideoFrameCallback` (pas de `timeupdate`) : le sous-titre suit l'image affichée.
  `audioDelayMs` (éditeur de calage audio) : quand il est fourni (même 0), le son propre de la vidéo est coupé et un élément
  `<audio>` compagnon lit la MÊME source, recalé en continu sur `position vidéo − décalage` : on entend la piste telle
  qu'elle sera après l'encodage. `audioMuted` / la vitesse s'appliquent aux deux. Sans cette prop : comportement inchangé.
  `resumeMs` : position où reprendre (fenêtre rouverte). Si la lecture directe échoue, `videoStore` retombe sur le proxy. Si `requestVideoFrameCallback` manque, repli sur
  `timeupdate`. Les contrôles sont maison (`controls` désactivé).
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { Button, Segmented, Note } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { ChevronsLeft, ChevronsRight, Pause, Play, Volume2, VolumeX } from "@lucide/svelte";
  import { activeCues } from "#lib/subtitles/subtitleModel";
  import { planPreviewSync } from "#lib/audio/audioSyncModel";
  import { SPEEDS, type PlayerHost, type Speed } from "#lib/subtitles/playbackModel";
  import type { SyncStore } from "#lib/subtitles/syncStore.svelte";
  import { webViewCanPlay, type VideoStore } from "#lib/subtitles/videoStore.svelte";
  import { cueLines, formatTimestamp } from "#lib/subtitles/syncModel";
  import ProxyProgress from "./ProxyProgress.svelte";
  import AudioTrackPicker from "./AudioTrackPicker.svelte";

  let { host, sync = null, video, path, resumeMs = null, audioPicker = true, audioDelayMs = null }: {
    host: PlayerHost;
    sync?: SyncStore | null;
    video: VideoStore;
    path: string;
    resumeMs?: number | null;
    audioPicker?: boolean;
    audioDelayMs?: number | null;
  } = $props();

  let el = $state<HTMLVideoElement | null>(null);
  /** Élément audio compagnon (éditeur de calage audio uniquement). */
  let aud = $state<HTMLAudioElement | null>(null);
  const shifted = $derived(audioDelayMs !== null);
  let driftTimer: ReturnType<typeof setInterval> | null = null;
  let playing = $state(false);
  let muted = $state(false);
  let speed = $state<Speed>(1);
  let durationMs = $state(0);
  let frameHandle: number | null = null;
  let appliedSeek = 0;

  const lines = $derived(sync ? activeCues(sync.currentTrack, sync.currentTimeMs).flatMap((c) => cueLines(c.text)) : []);
  const tracks = $derived(video.probe?.audio_tracks ?? []);
  const ts = (ms: number) => formatTimestamp(ms).replace(",", ".");

  onMount(() => {
    host.attachPlayback((ms) => void video.seekReal(ms));
    // La modale lance déjà l'ouverture en parallèle du SRT ; on ne la relance qu'après un retour depuis « Image »
    // (le lecteur démonté a fermé la vidéo), où le proxy déjà généré est repris du cache disque.
    if (video.status === "idle") void video.open(path, webViewCanPlay);
  });

  onDestroy(() => {
    stopFrames();
    stopDrift();
    if (aud) { aud.pause(); aud.removeAttribute("src"); aud.load(); }
    host.attachPlayback(null);
    if (el) { el.pause(); el.removeAttribute("src"); el.load(); } // libère le fichier
    void video.close();
  });

  // ── Pilotage par image ─────────────────────────────────────────────────────
  function publish(mediaTimeSec: number) {
    host.setPlaybackTime(video.reportFrame(mediaTimeSec));
  }

  function scheduleFrame() {
    if (!el) return;
    if ("requestVideoFrameCallback" in el) {
      frameHandle = el.requestVideoFrameCallback((_now, meta) => {
        publish(meta.mediaTime);
        scheduleFrame();
      });
    }
  }

  function stopFrames() {
    if (el && frameHandle !== null && "cancelVideoFrameCallback" in el) el.cancelVideoFrameCallback(frameHandle);
    frameHandle = null;
  }

  // Nouvelle source : on relance la boucle d'images.
  $effect(() => {
    void video.src;
    stopFrames();
    if (el && video.src) scheduleFrame();
  });

  // Fenêtre rouverte (ou retour depuis « Image ») : la lecture reprend là où le calage s'était arrêté, dès qu'une source existe.
  // Première ouverture : on se place un peu avant la première réplique. À 0:00, le lecteur montre souvent un écran blanc ou
  // noir (logo, générique) et aucun sous-titre : impossible de juger le calage sans chercher à la main.
  let resumed = false;
  $effect(() => {
    if (resumed || !video.src) return;
    const firstCueMs = sync?.currentTrack?.cues?.[0]?.startMs ?? 0;
    const at = resumeMs ?? (firstCueMs > 0 ? Math.max(0, firstCueMs - 500) : null);
    if (at === null) return;
    resumed = true;
    untrack(() => void video.seekReal(at));
  });

  function applySeek() {
    const t = video.seekTarget;
    if (!el || !t || t.id === appliedSeek || el.readyState < 1) return;
    appliedSeek = t.id;
    el.currentTime = t.sec;
    publish(t.sec); // reflète le déplacement même en pause (aucune image n'est rejouée)
  }
  $effect(() => { void video.seekTarget; applySeek(); });

  $effect(() => { if (el) el.playbackRate = speed; });
  $effect(() => { if (aud) aud.playbackRate = speed; });
  // Mode « audio décalé » : l'image est toujours muette, le son vient de l'élément compagnon.
  $effect(() => { if (el) el.muted = shifted ? true : muted; });
  $effect(() => { if (aud) aud.muted = muted; });

  // ── Audio compagnon : recalé sur « position vidéo − décalage » ─────────────
  function syncAudio() {
    if (!shifted || !el || !aud || aud.readyState < 1) return;
    const plan = planPreviewSync(el.currentTime, audioDelayMs ?? 0, aud.currentTime, aud.duration);
    if (plan.kind === "silent") {
      if (!aud.paused) aud.pause();
      return;
    }
    if (plan.kind === "seek") aud.currentTime = plan.sec;
    if (!el.paused && aud.paused) void aud.play().catch(() => {});
  }

  function startDrift() {
    if (driftTimer !== null) return;
    driftTimer = setInterval(() => syncAudio(), 200);
  }
  function stopDrift() {
    if (driftTimer !== null) clearInterval(driftTimer);
    driftTimer = null;
  }

  // Un changement de décalage en cours de lecture s'entend tout de suite ; en pause, il prépare la prochaine lecture.
  $effect(() => { void audioDelayMs; untrack(() => syncAudio()); });

  function onVideoPlay() {
    playing = true;
    if (shifted) { syncAudio(); startDrift(); }
  }
  function onVideoPause() {
    playing = false;
    stopDrift();
    aud?.pause();
  }
  function onVideoSeeked() { syncAudio(); }

  function toggle() {
    if (!el) return;
    if (el.paused) void el.play().catch(() => void video.onMediaError());
    else el.pause();
  }
  const jump = (deltaMs: number) => void video.seekReal(Math.max(0, host.currentTimeMs + deltaMs));

  async function changeTrack(index: number) {
    const text = `Générer l'aperçu avec la piste audio ${index + 1} ? Les extraits actuels seront remplacés.`;
    let ok = true;
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      ok = await ask(text, { title: "Changer de piste audio", kind: "info" });
    } catch {
      ok = window.confirm(text);
    }
    if (ok) void video.changeAudioTrack(index);
  }
</script>

<section class="vp" aria-label="Lecteur vidéo">
  <div class="frame">
    {#if video.status === "error"}
      <div class="msg"><Note tone="warn">{video.error}</Note></div>
    {:else if video.status === "probing" || video.status === "idle"}
      <p class="msg" role="status"><Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} /> Analyse du fichier…</p>
    {:else if video.proxyState === "generating"}
      <ProxyProgress progress={video.progress} oncancel={() => void video.cancelProxy()} />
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
      preload="metadata"
      playsinline
      onloadedmetadata={() => { durationMs = Math.round((el?.duration ?? 0) * 1000); applySeek(); }}
      onplay={onVideoPlay}
      onpause={onVideoPause}
      onended={onVideoPause}
      onseeked={onVideoSeeked}
      onratechange={() => syncAudio()}
      onerror={() => void video.onMediaError()}
      ontimeupdate={() => { if (el && frameHandle === null) publish(el.currentTime); }}
    ><track kind="captions" /></video>
    {#if shifted && video.src}
      <audio bind:this={aud} src={video.src} preload="auto" onloadedmetadata={() => syncAudio()} onerror={() => {}}></audio>
    {/if}

    {#if sync && lines.length > 0}
      <div class="ovl" data-pos={sync.display.position} data-size={sync.display.size} data-color={sync.display.color} data-bg={sync.display.background} data-outline={sync.display.outline} aria-live="off">
        {#each lines as line, i (i)}<span class="ovl-line">{line}</span>{/each}
      </div>
    {/if}
  </div>

  {#if video.notice}<Note tone="info">{video.notice}</Note>{/if}
  {#if video.mode === "proxy" && video.proxyState === "ready"}
    {#if video.backgroundBusy}
      <p class="hint" role="status" aria-live="polite"><Loader size={10} stroke={2} color="var(--color-accent)" speed={0.8} /> Lecture possible dès maintenant · extraits prêts : {video.extracts.length} / {video.expected || 3} (le reste se prépare en arrière-plan).</p>
    {:else}
      <p class="hint">Aperçu converti : {video.extracts.length} extrait{video.extracts.length > 1 ? "s" : ""}{video.extracts.length === 3 ? " (début, milieu, fin)" : ""}. Le lecteur saute à l'extrait le plus proche.</p>
    {/if}
  {/if}

  <div class="bar">
    <Button size="sm" variant="secondary" aria-label="Reculer de 5 secondes" title="−5 s" onclick={() => jump(-5000)}><ChevronsLeft class="ico" /></Button>
    <Button size="sm" variant="secondary" aria-label={playing ? "Pause" : "Lecture"} title={playing ? "Pause" : "Lecture"} onclick={toggle}>
      {#if playing}<Pause class="ico" />{:else}<Play class="ico" />{/if}
    </Button>
    <Button size="sm" variant="secondary" aria-label="Avancer de 5 secondes" title="+5 s" onclick={() => jump(5000)}><ChevronsRight class="ico" /></Button>
    <Button size="sm" variant="secondary" aria-label={muted ? "Réactiver le son" : "Couper le son"} aria-pressed={muted} onclick={() => (muted = !muted)}>
      {#if muted}<VolumeX class="ico" />{:else}<Volume2 class="ico" />{/if}
    </Button>
    <span class="time" aria-label="Position">{ts(host.currentTimeMs)}{#if video.mode === "direct" && durationMs > 0} / {ts(durationMs)}{/if}</span>
    <Segmented compact label="Vitesse" value={speed} onchange={(v) => (speed = v)} options={SPEEDS.map((s) => ({ id: s, label: `${s}×` }))} />
    {#if audioPicker}
      <AudioTrackPicker {tracks} value={video.audioIndex} mode={video.mode} onchange={(i) => void changeTrack(i)} />
    {/if}
  </div>
</section>

<style>
  .vp { display: flex; flex-direction: column; gap: var(--sp-2, 8px); }
  .frame { position: relative; height: clamp(200px, 34vh, 300px); display: flex; align-items: center; justify-content: center; overflow: hidden; border: 1px solid var(--color-border); border-radius: var(--r-ctl); background: var(--color-layer-2); }
  .vid { max-width: 100%; max-height: 100%; object-fit: contain; }
  .msg { position: absolute; inset: 0; z-index: 1; margin: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: var(--sp-2, 8px); padding: var(--sp-3, 12px); font-size: var(--fs-sm); color: var(--color-subtext); }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2, 8px); }
  .time { font-size: var(--fs-sm); font-variant-numeric: tabular-nums; color: var(--color-text); }
  .hint { margin: 0; display: flex; align-items: center; gap: var(--sp-1, 4px); font-size: var(--fs-xs); color: var(--color-subtext2); }

  /* Surimpression : mêmes réglages `data-*` que CuePreview (aucun style en ligne). */
  .ovl { position: absolute; left: 0; right: 0; z-index: 1; display: flex; flex-direction: column; align-items: center; gap: 2px; padding: 0 var(--sp-3, 12px); pointer-events: none; text-align: center; color: white; }
  .ovl[data-pos="bottom"] { bottom: var(--sp-3, 12px); }
  .ovl[data-pos="top"] { top: var(--sp-3, 12px); }
  .ovl[data-pos="middle"] { top: 50%; transform: translateY(-50%); }
  .ovl[data-size="sm"] { font-size: 14px; }
  .ovl[data-size="md"] { font-size: 18px; }
  .ovl[data-size="lg"] { font-size: 24px; }
  .ovl[data-size="xl"] { font-size: 32px; }
  .ovl[data-color="white"] { color: white; }
  .ovl[data-color="yellow"] { color: yellow; }
  .ovl[data-color="cyan"] { color: cyan; }
  .ovl[data-color="red"] { color: red; }
  .ovl-line { padding: 0 6px; border-radius: 2px; line-height: 1.25; }
  .ovl[data-bg="soft"] .ovl-line { background: rgb(0 0 0 / 0.6); }
  .ovl[data-bg="solid"] .ovl-line { background: black; }
  .ovl[data-outline="true"] .ovl-line { text-shadow: -1px -1px 0 black, 1px -1px 0 black, -1px 1px 0 black, 1px 1px 0 black; }
</style>
