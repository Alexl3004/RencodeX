<!--
  MediaPlayer — lecteur du fichier inspecté, en deux tailles :
    · « mini » dans l'inspecteur : image fixe tant qu'on n'a pas lancé la lecture (parcourir la liste ne charge aucune
      vidéo), le curseur y déplace l'image ; Lecture ouvre le moteur ;
    · « full » dans la colonne centrale (même place que le calage, `PlayerView`).
  Moteur : `createVideoStore` du calage (lecture directe, sinon aperçu à la demande, sinon proxy à extraits). Chaque taille
  a le sien ; agrandir / réduire passe la position et l'état de lecture par `mediaPlayer.hand` / `take`.
  Agrandi : mêmes touches que le Studio (Espace, ← → 5 s, Maj+← → une image, J K L, Début / Fin) ; clic droit sur
  l'image : lecture, position, boucle de 5 s, copier le temps, ouvrir dans le Studio.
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
  import { spoilerGuard } from "#lib/stores/app/spoilerGuard.svelte";
  import {
    AudioLines, Captions, CaptionsOff, ChevronsLeft, ChevronsRight, ImageOff, Maximize2, Minimize2, Pause, Play,
  } from "@lucide/svelte";
  import { Button, Menu, MenuItem, MenuSeparator, Note, Segmented } from "#components/base";
  import { menuPoint } from "#components/menus/menuPoint";
  import "#components/menus/fileContext/fileContextMenu.css";
  import { loopAround } from "#lib/sync/audioMarkers";
  import { openStudio } from "#lib/sync/openStudio";
  import Loader from "#components/Loader.svelte";
  import ProxyProgress from "#components/modals/subtitleSync/ProxyProgress.svelte";
  import type { AppFile } from "#lib/stores/types";
  import { langName } from "#lib/stores/naming";
  import { isEditableTarget, viewKeyTarget } from "#lib/ui/focusZones";
  import { bindingEquals, eventKey, shortcutsStore, SUBTITLE_MODAL_GROUP, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { createVideoStore, webViewCanPlay } from "#lib/subtitles/videoStore.svelte";
  import { activeCues, type SubtitleTrack } from "#lib/subtitles/subtitleModel";
  import { cueLines } from "#lib/subtitles/syncModel";
  import { loadPlayerSubtitle } from "#lib/subtitles/playerSubtitle";
  import { startSecond, toTimestamp } from "#lib/inspector/previewModel";
  import {
    audioOptionsFromProbe, audioOptionsFromStreams, keepChoice, playerTimecode, subtitleOptions, type SubChoice,
  } from "#lib/inspector/playerTracks";
  import { essaiPlayerKey, mediaPlayer, type PlayerSource } from "#lib/stores/app/mediaPlayer.svelte";
  import { sampleEncode } from "#lib/stores/encoding/sampleEncode.svelte";
  import { syncView } from "#lib/stores/app/syncView.svelte";
  import { mapPlayerPosition, sampleTotalMs, type SampleWindow } from "#lib/inspector/playerSample";
  import { toJpegDataUri } from "#lib/stores/app/thumbnails.svelte";
  import { playerVolume, VOLUME_STEP } from "#lib/stores/app/playerVolume.svelte";
  import VolumeControl from "./VolumeControl.svelte";

  let { file, variant, essai = false, onexpand, onreduce }: {
    file: AppFile;
    variant: "mini" | "full";
    /** Lecteur de l'essai d'encodage : choix et relais sous leur propre clé, l'aperçu de l'inspecteur n'est pas touché. */
    essai?: boolean;
    /** Mini : agrandir (le parent ouvre la vue centrale). */
    onexpand?: () => void;
    /** Agrandie : réduire (retour à la liste). */
    onreduce?: () => void;
  } = $props();

  const video = createVideoStore();
  let el = $state<HTMLVideoElement | null>(null);
  let rootEl = $state<HTMLElement | null>(null);

  /** Clé des choix (pistes, fichier lu) et du relais : le chemin source, ou celle de l'essai d'encodage. */
  const key = $derived(essai ? essaiPlayerKey(file.path) : file.path);
  const choice = $derived(mediaPlayer.choiceFor(key));
  const outPath = $derived(file.status === "done" ? (file.result?.output_path ?? null) : null);
  /** Extrait de l'essai d'encodage de ce fichier (terminé), sinon null : il disparaît au nouvel essai. */
  const sampleWin = $derived.by<SampleWindow | null>(() => {
    const s = sampleEncode.forPath(file.path);
    if (s?.status !== "done") return null;
    const passes = s.result.passes?.length ? s.result.passes : [{ startSecs: s.result.startSecs, clipSecs: s.result.clipSecs }];
    return { path: s.result.path, passes: passes.map((p) => ({ startMs: Math.round(p.startSecs * 1000), clipMs: Math.round(p.clipSecs * 1000) })) };
  });
  const source = $derived<PlayerSource>(
    choice.source === "output" && outPath ? "output" : choice.source === "sample" && sampleWin ? "sample" : "source",
  );
  const playPath = $derived(source === "output" && outPath ? outPath : source === "sample" && sampleWin ? sampleWin.path : file.path);
  /** Choix « Source | Sortie » ou « Source | Extrait » : seulement s'il y a un second fichier à lire. */
  const sourceOptions = $derived<{ id: PlayerSource; label: string }[]>(
    outPath ? [{ id: "source", label: "Source" }, { id: "output", label: "Sortie" }]
    : sampleWin ? [{ id: "source", label: "Source" }, { id: "sample", label: "Extrait" }]
    : [],
  );

  let opened = $state(false);
  let playing = $state(false);
  /** La lecture part du début du fichier (la vignette d'attente, elle, montre une image à 10 % : voir `poster`). */
  let currentMs = $state(0);
  let mediaDurationMs = $state(0);
  /** Position à rejoindre dès que le moteur a une source, et lecture à relancer une fois l'image prête. */
  let resumeMs: number | null = null;
  let pendingPlay = false;
  let frameHandle: number | null = null;
  let appliedSeek = 0;

  const totalMs = $derived(
    video.mode === "direct" && mediaDurationMs > 0
      ? mediaDurationMs
      : source !== "source" && video.probe
        ? Math.round(video.probe.duration * 1000)
        : source === "sample" && sampleWin
          ? sampleTotalMs(sampleWin)
          : Math.round(file.duration_secs * 1000),
  );

  // ── Pistes ─────────────────────────────────────────────────────────────────
  const audioOptions = $derived(
    source !== "source"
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
    if (untrack(() => choice.sub) !== next) untrack(() => mediaPlayer.setChoice(key, { sub: next }));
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

  // Lecture d'un autre fichier (source ↔ sortie ↔ extrait) : on rouvre sur la même scène (`mapPlayerPosition` : même
  // position pour la sortie, décalage de la fenêtre pour l'extrait).
  let lastPlayPath = untrack(() => playPath);
  let lastSource = untrack(() => source);
  let lastWin = untrack(() => sampleWin);
  $effect(() => {
    const p = playPath;
    const s = source;
    const w = sampleWin ?? lastWin;
    if (sampleWin) lastWin = sampleWin;
    if (p === lastPlayPath) return;
    const from = lastSource;
    lastPlayPath = p;
    lastSource = s;
    untrack(() => {
      const ms = mapPlayerPosition(currentMs, from, s, w);
      if (opened) void reopen(ms, playing);
      else currentMs = ms;
    });
  });
  async function reopen(ms = currentMs, autoplay = playing) {
    el?.pause();
    if (opened) await video.close();
    currentMs = ms;
    await openAt(ms, autoplay);
  }

  // Aperçu (mini) : le lecteur de l'essai d'encodage de ce fichier s'ouvre à côté → pause (un seul son à la fois).
  $effect(() => {
    const v = syncView.current;
    if (variant === "mini" && v?.kind === "player" && v.sample && v.path === file.path) untrack(() => el?.pause());
  });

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

  // Position de la source (aperçu ou lecteur agrandi, hors essai) : sert à « Position de l'aperçu » de l'essai.
  $effect(() => {
    const ms = currentMs;
    if (!essai && source === "source") mediaPlayer.positions.set(file.path, ms);
  });

  function publish(sec: number) {
    currentMs = video.reportFrame(sec);
    if (loop && playing && currentMs >= loop.endMs) void video.seekReal(loop.startMs);
  }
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
  $effect(() => { if (el) { el.volume = playerVolume.volume; el.muted = playerVolume.muted; } });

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
  const frameMs = $derived(1000 / (file.fps && file.fps > 0 ? file.fps : 25));
  function stepFrame(dir: -1 | 1) {
    el?.pause();
    jump(dir * frameMs);
  }
  /** Boucle de réécoute de 5 s autour de la position (comme le Studio). */
  let loop = $state<{ startMs: number; endMs: number } | null>(null);
  function toggleLoop() {
    loop = loop ? null : loopAround(currentMs, 5_000, totalMs);
    if (loop && !playing) { seek(loop.startMs); toggle(); }
  }

  async function pickAudio(rank: number) {
    mediaPlayer.setChoice(key, { audio: rank });
    if (!opened || rank === video.audioIndex) return;
    const at = currentMs;
    pendingPlay = playing;
    await video.changeAudioTrack(rank);
    resumeMs = at;
    if (video.src) { resumeMs = null; void video.seekReal(at); }
  }
  const pickSub = (c: SubChoice) => mediaPlayer.setChoice(key, { sub: c });
  const pickSource = (s: PlayerSource) => mediaPlayer.setChoice(key, { source: s });

  /** Relais pour l'autre taille (agrandir / réduire) : position et lecture en cours. */
  export function handOff() {
    mediaPlayer.hand({ path: key, ms: currentMs, playing });
    el?.pause();
  }
  function expand() { handOff(); onexpand?.(); }
  function reduce() { handOff(); onreduce?.(); }

  onMount(() => {
    const h = mediaPlayer.take(key);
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
  // Agrandi : mêmes touches (configurables) que le calage — Espace, ← →, Maj+↑ ↓ volume, M, Début / Fin — même si le
  // focus est resté sur la liste ou l'inspecteur (hors saisie, menu, fenêtre). Écouteur en capture : la liste masquée
  // ne les voit pas.
  const KEY_ACTIONS: Partial<Record<ShortcutId, () => void>> = {
    "sub-play-pause": () => toggle(),
    "sub-back-5s": () => jump(-5000),
    "sub-forward-5s": () => jump(5000),
    "sub-volume-up": () => playerVolume.step(VOLUME_STEP),
    "sub-volume-down": () => playerVolume.step(-VOLUME_STEP),
    "sub-mute": () => playerVolume.toggleMute(),
    "sub-seek-start": () => seek(0),
    "sub-seek-end": () => seek(totalMs - 2000),
    // Dans le lecteur, Maj + ← → avance d'une image (dans le calage, ces touches décalent le sous-titre).
    "sub-offset-minus-100": () => stepFrame(-1),
    "sub-offset-plus-100": () => stepFrame(1),
  };
  /** J K L : reculer de 5 s, lecture / pause, avancer de 5 s (sans modificateur). */
  const JKL: Record<string, () => void> = { j: () => jump(-5000), k: () => toggle(), l: () => jump(5000) };
  function onKey(e: KeyboardEvent) {
    if (variant !== "full" || e.defaultPrevented || shortcutsStore.capturing) return;
    const zone = viewKeyTarget(e.target, rootEl?.closest(".player-view") ?? rootEl);
    if (!zone.owns || isEditableTarget(e.target)) return;
    const pressed = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey, key: eventKey(e) };
    const hit = shortcutsStore.shortcuts.find((sc) => sc.group === SUBTITLE_MODAL_GROUP && bindingEquals(sc.binding, pressed));
    const plain = !pressed.ctrl && !pressed.shift && !pressed.alt;
    const run = hit ? KEY_ACTIONS[hit.id] : plain ? JKL[pressed.key.toLowerCase()] : undefined;
    if (!run) return;
    // Bouton ou liste de la vue ciblé : Espace garde son sens (cliquer, ouvrir).
    if (zone.inside && pressed.key === " " && (e.target as Element | null)?.closest?.('button, [role="button"], [role="combobox"]')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!zone.inside) rootEl?.focus({ preventScroll: true });
    run();
  }
  onMount(() => {
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  // ── Image fixe (mini, avant lecture) ───────────────────────────────────────
  let poster = $state<string | null>(null);
  let posterFail = $state(false);
  let posterLoading = $state(false);
  $effect(() => {
    if (opened || variant !== "mini") return;
    const path = playPath;
    // Encore au début : image représentative (10 % de la durée) plutôt que la première, souvent noire.
    const ts = toTimestamp(currentMs > 0 ? currentMs / 1000 : startSecond(file.duration_secs));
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
    // Agrandi : la barre est en bas de la vidéo, le menu s'ouvre au-dessus du bouton.
    trackMenu = { kind, x: r.right, y: variant === "full" ? r.top - 4 : r.bottom + 4 };
  }

  // ── Clic droit sur l'image (Maj+F10 / touche Menu) ──
  let ctx = $state<{ x: number; y: number } | null>(null);
  function openCtx(e: MouseEvent) {
    if ((e.target as Element | null)?.closest?.(".mp-bar, .mp-scrub")) return;
    e.preventDefault();
    trackMenu = null;
    ctx = menuPoint(e);
  }
  /** Exécute PUIS ferme. */
  function act(fn: () => void) {
    try { fn(); } finally { ctx = null; }
  }
  function copyTime() {
    void navigator.clipboard?.writeText(playerTimecode(currentMs)).catch(() => {});
  }
  function toStudio() {
    handOff();
    if (variant === "full") onreduce?.();
    openStudio(file);
  }

  const busy = $derived(opened && (video.status === "probing" || (video.mode === "stream" && video.buffering)));
  const showAudio = $derived(audioOptions.length > 1);
  const showSubs = $derived(subOptions.length > 1);
</script>

<div class="mp mp--{variant}" bind:this={rootEl} tabindex="-1">
  <div class="mp-frame" data-paused={!playing || undefined} role="presentation" oncontextmenu={openCtx}>
    {#if !opened}
      {#if poster}
        <img class="mp-poster" class:mp-poster--veiled={variant === "mini" && spoilerGuard.blur} src={poster} alt="Image du fichier à {playerTimecode(currentMs)}" draggable="false" />
      {:else if posterFail}
        <span class="mp-msg"><ImageOff class="ico" aria-hidden="true" />Image indisponible</span>
      {/if}
      <Button variant="secondary" class="mp-bigplay" aria-label="Lire" title="Lire" onclick={toggle}><Play class="ico" aria-hidden="true" /></Button>
      {#if posterLoading}<span class="mp-corner"><Loader size={14} stroke={2} color="var(--player-fg)" /></span>{/if}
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
      {#if busy}<span class="mp-corner" role="status" aria-label="Chargement"><Loader size={14} stroke={2} color="var(--player-fg)" speed={0.8} /></span>{/if}
    {/if}
    {#if lines.length > 0}
      <div class="mp-subs" aria-live="off">{#each lines as line, i (i)}<span class="mp-line">{line}</span>{/each}</div>
    {/if}
    {#if source === "output"}<span class="mp-chip">Sortie</span>{:else if source === "sample"}<span class="mp-chip">Extrait</span>{/if}
    {@render controls()}
  </div>

  {#if video.notice && opened}<p class="mp-notice">{video.notice}</p>{/if}
  {#if subError}<p class="mp-notice">Sous-titre indisponible : {subError}</p>{/if}

</div>

{#if ctx}
  <Menu x={ctx.x} y={ctx.y} label="Lecteur" class="ctx-menu" onclose={() => (ctx = null)}>
    <div class="ctx-detect-info">{playerTimecode(currentMs)} / {playerTimecode(totalMs)}</div>
    <MenuSeparator />
    <MenuItem hint={variant === "full" ? "Espace" : undefined} onclick={() => act(toggle)}>{playing ? "Pause" : "Lecture"}</MenuItem>
    <MenuItem hint={variant === "full" ? "←" : undefined} onclick={() => act(() => jump(-5000))}>Reculer de 5 s</MenuItem>
    <MenuItem hint={variant === "full" ? "→" : undefined} onclick={() => act(() => jump(5000))}>Avancer de 5 s</MenuItem>
    <MenuItem hint={variant === "full" ? "Maj+←" : undefined} disabled={!opened} onclick={() => act(() => stepFrame(-1))}>Image précédente</MenuItem>
    <MenuItem hint={variant === "full" ? "Maj+→" : undefined} disabled={!opened} onclick={() => act(() => stepFrame(1))}>Image suivante</MenuItem>
    <MenuItem onclick={() => act(toggleLoop)}>{loop ? "Arrêter la boucle" : "Boucle de 5 s ici"}</MenuItem>
    <MenuItem hint={variant === "full" ? "Début" : undefined} onclick={() => act(() => seek(0))}>Revenir au début</MenuItem>
    <MenuSeparator />
    <MenuItem onclick={() => act(copyTime)}>Copier le temps ({playerTimecode(currentMs)})</MenuItem>
    <MenuItem onclick={() => act(toStudio)}>Ouvrir dans le Studio</MenuItem>
    {#if variant === "mini"}
      <MenuItem onclick={() => act(expand)}>Agrandir le lecteur</MenuItem>
    {:else}
      <MenuItem hint="Échap" onclick={() => act(reduce)}>Réduire le lecteur</MenuItem>
    {/if}
  </Menu>
{/if}

{#if trackMenu}
  <Menu x={trackMenu.x} y={trackMenu.y} anchor="element" alignEnd above={variant === "full"} label={trackMenu.kind === "audio" ? "Piste audio" : "Sous-titre"} onclose={() => (trackMenu = null)}>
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

{#snippet controls()}
  <div class="mp-ctrl">
    <input
      class="mp-scrub"
      style:--pct="{totalMs > 0 ? Math.min(100, (currentMs / totalMs) * 100) : 0}%"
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
      <Button size="sm" variant="ghost" aria-label={playing ? "Pause" : "Lecture"} title={variant === "full" ? (playing ? "Pause (Espace)" : "Lecture (Espace)") : playing ? "Pause" : "Lecture"} onclick={toggle}>
        {#if playing}<Pause class="ico" aria-hidden="true" />{:else}<Play class="ico" aria-hidden="true" />{/if}
      </Button>
      {#if variant === "full"}
        <Button size="sm" variant="ghost" aria-label="Avancer de 5 secondes" title="+5 s (→)" onclick={() => jump(5000)}><ChevronsRight class="ico" aria-hidden="true" /></Button>
      {/if}
      <span class="mp-time">{playerTimecode(currentMs)}<span class="mp-dur">{` / ${playerTimecode(totalMs)}`}</span></span>
      <span class="mp-gap"></span>
      {#if showAudio}
          <Button size="sm" variant="ghost" aria-label="Piste audio" title="Piste audio : {audioOptions.find((o) => o.value === audio)?.label ?? ''}" aria-haspopup="menu" aria-expanded={trackMenu?.kind === "audio"} onclick={(e) => openTrackMenu(e, "audio")}><AudioLines class="ico" aria-hidden="true" /></Button>
        {/if}
        {#if showSubs}
          <Button size="sm" variant={sub === "none" ? "ghost" : "secondary"} aria-label="Sous-titre" title="Sous-titre : {subOptions.find((o) => o.value === sub)?.label ?? ''}" aria-haspopup="menu" aria-expanded={trackMenu?.kind === "sub"} onclick={(e) => openTrackMenu(e, "sub")}>
            {#if subLoading}<Loader size={14} stroke={2} color="var(--color-subtext)" speed={0.8} />{:else if sub === "none"}<CaptionsOff class="ico" aria-hidden="true" />{:else}<Captions class="ico" aria-hidden="true" />{/if}
          </Button>
        {/if}
      {#if sourceOptions.length > 0}
        <Segmented compact label="Fichier lu" value={source} onchange={pickSource} options={sourceOptions} />
      {/if}
      <VolumeControl overlay compact={variant === "mini"} />
      {#if variant === "mini"}
        <Button size="sm" variant="ghost" aria-label="Agrandir le lecteur" title="Agrandir" onclick={expand}><Maximize2 class="ico" aria-hidden="true" /></Button>
      {:else}
        <Button size="sm" variant="ghost" aria-label="Réduire le lecteur" title="Réduire (Échap)" onclick={reduce}><Minimize2 class="ico" aria-hidden="true" /></Button>
      {/if}
    </div>
  </div>
{/snippet}

<style>
  .mp { display: flex; flex-direction: column; min-width: 0; outline: none; }
  .mp--mini { flex: none; padding: var(--sp-4) var(--sp-5) var(--sp-3); border-bottom: 1px solid var(--color-border); }
  /* Aperçu de l'inspecteur : toute la largeur du panneau (16:9). */
  .mp--mini > * { width: 100%; }
  .mp--full { flex: 1 1 0; min-height: 0; outline: none; }

  .mp-frame {
    position: relative; overflow: hidden; container-type: size;
    display: flex; align-items: center; justify-content: center; background: var(--color-viewer);
  }
  .mp--mini .mp-frame { aspect-ratio: 16 / 9; width: 100%; border-radius: var(--r-ctl); }
  .mp--full .mp-frame { flex: 1 1 0; min-height: 200px; }
  .mp-poster, .mp-video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  /* Anti-spoil (mini) : image fixe floutée ; levée dès la lecture (la vidéo remplace l'image). */
  .mp-poster--veiled { filter: blur(var(--spoiler-blur)); transform: scale(var(--spoiler-scale)); }
  .mp-msg {
    position: absolute; inset: 0; z-index: 2; display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: var(--sp-3); padding: var(--sp-4); font-size: var(--fs-xs); color: var(--player-fg-muted); text-align: center;
  }
  .mp-frame :global(.btn.mp-bigplay) { position: relative; z-index: 1; width: var(--ctl-h-lg); height: var(--ctl-h-lg); border-radius: 50%; padding: 0; }
  .mp-corner { position: absolute; z-index: 1; display: inline-flex; }
  .mp-chip {
    position: absolute; z-index: 1; top: var(--sp-3); right: var(--sp-3); height: 18px; padding: 0 var(--sp-3);
    border-radius: var(--r-ctl); background: var(--scrim); font-size: var(--fs-2xs); line-height: 18px; color: var(--player-fg); pointer-events: none;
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

  /* Barre de lecture : trait fin (3 px) à l'arrêt, sans poignée ; au survol, au focus ou pendant le glissement, elle
     s'épaissit (5 px) et la poignée apparaît. Partie lue en clair « sur l'image » (l'accent de surface suit le mode :
     presque noir en clair avec le thème par défaut, donc invisible sur la vidéo), reste en piste translucide (--pct = position). */
  .mp-scrub {
    --h: 3px;
    display: block; width: 100%; height: 14px; margin: 0;
    appearance: none; -webkit-appearance: none; background: transparent;
  }
  .mp-scrub:focus-visible { box-shadow: none; }
  .mp-scrub::-webkit-slider-runnable-track {
    height: var(--h); border-radius: var(--radius-full);
    background: linear-gradient(to right, var(--player-fg) var(--pct, 0%), var(--player-track) var(--pct, 0%));
    transition: height calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .mp-scrub::-webkit-slider-thumb {
    -webkit-appearance: none; appearance: none;
    width: 12px; height: 12px; margin-top: calc((var(--h) - 12px) / 2);
    border: 0; border-radius: 50%; background: var(--player-fg);
    transform: scale(0);
    transition: transform calc(0.12s * var(--motion-scale, 1)) var(--ease), margin-top calc(0.12s * var(--motion-scale, 1)) var(--ease);
  }
  .mp-scrub:hover, .mp-scrub:active, .mp-scrub:focus-visible { --h: 5px; }
  .mp-scrub:hover::-webkit-slider-thumb, .mp-scrub:active::-webkit-slider-thumb, .mp-scrub:focus-visible::-webkit-slider-thumb { transform: scale(1); }
  .mp-scrub:focus-visible::-webkit-slider-thumb { outline: 2px solid var(--color-accent); outline-offset: 2px; }
  @media (forced-colors: active) {
    .mp-scrub::-webkit-slider-runnable-track { background: CanvasText; }
    .mp-scrub::-webkit-slider-thumb { transform: scale(1); background: Highlight; }
  }

  .mp-bar { display: flex; align-items: center; gap: var(--sp-2); min-width: 0; }

  /* Commandes POSÉES SUR L'IMAGE (dégradé translucide en bas) : visibles à l'arrêt, au survol de l'image et au focus
     clavier ; effacées pendant la lecture quand la souris quitte l'image. `--ctl-band` = hauteur réservée aux sous-titres. */
  .mp--mini { --ctl-band: 44px; }
  .mp--full { --ctl-band: 72px; }
  /* Sur l'image, les tokens de texte et de voile sont remplacés par leur version « sur l'image » (toujours claire) :
     boutons, heure, volume et contrôle segmenté restent lisibles en mode clair. */
  .mp-ctrl {
    --color-text: var(--player-fg);
    --color-subtext: var(--player-fg-muted);
    --color-subtext2: var(--player-fg-muted);
    --hover-veil: var(--player-hover);
    --pressed-veil: var(--player-press);
    --color-layer-3: var(--player-press);
    --color-border2: transparent;
    color: var(--color-text);
    position: absolute; left: 0; right: 0; bottom: 0; z-index: 3;
    padding: var(--sp-6) var(--sp-2) var(--sp-1); background: var(--player-veil);
    opacity: 0; transition: opacity calc(150ms * var(--motion-scale, 1));
  }
  .mp--full .mp-ctrl { padding: var(--sp-7) var(--sp-5) var(--sp-3); }
  .mp-frame:hover .mp-ctrl, .mp-frame:focus-within .mp-ctrl, .mp-frame[data-paused] .mp-ctrl { opacity: 1; }
  .mp-frame :global(.btn.mp-bigplay) { margin-bottom: var(--sp-6); }
  .mp-corner { top: var(--sp-3); bottom: auto; left: var(--sp-3); right: auto; }
  /* Sous-titre remonté au-dessus des commandes quand elles sont visibles. */
  .mp-frame:hover .mp-subs, .mp-frame:focus-within .mp-subs, .mp-frame[data-paused] .mp-subs { bottom: calc(6cqh + var(--ctl-band)); }
  .mp--full .mp-bar { margin-top: var(--sp-1); }
  .mp-time { margin-left: var(--sp-2); font-family: var(--font-mono); font-size: var(--fs-2xs); color: var(--color-text); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .mp--full .mp-time { font-size: var(--fs-sm); }
  .mp-dur { color: var(--color-subtext); }
  .mp-gap { flex: 1 1 auto; }

  /* Gros bouton Lecture sur l'image : voile sombre + icône claire, dans les deux modes. */
  .mp-frame :global(.btn.mp-bigplay) { background: var(--scrim); color: var(--player-fg); --hover-veil: var(--player-hover); }
</style>
