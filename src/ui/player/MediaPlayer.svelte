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
  Comparaison (fichier terminé) : maintenir le bouton ⇄ ou la touche C met la lecture en pause et montre L'AUTRE version
  (source ↔ sortie) à la même image, sur place ; relâcher revient. Les deux versions sont alors des images fixes pleine
  définition (PNG sans perte, `generate_thumbnail` en mode `full`) au même temps, tirées des vrais fichiers, avant comme
  après le lancement de la lecture. Pendant le maintien : grand libellé SOURCE / SORTIE et cadre clair autour de l'image.
  Mesure de la scène lancée d'office au maintien (et par le menu de l'image) : VMAF, sinon SSIM, sur ~10 s autour de
  l'image (`measure_scene_quality`, une seule à la fois, jamais enregistrée) ; score du fichier entier sur la pastille
  s'il a été calculé à l'encodage.
  Loupe (bouton loupe) : dessine sous le pointeur la version affichée. Molette : zoom ×2 à ×8 ; Maj + molette : taille ;
  clic droit sur le bouton : les mêmes réglages en menu. Réglages communs à tous les lecteurs, retenus d'un lancement à
  l'autre (`localStorage`, `rencodex.playerLens`).
-->
<script lang="ts" module>
  import { parseLensPrefs } from "#lib/inspector/previewModel";

  /** Images fixes de la mini (avant lecture) : « chemin|seconde » → data URI, `null` = échec. Borné. */
  const POSTERS_MAX = 120;
  const posters = new Map<string, string | null>();
  function putPoster(key: string, v: string | null) {
    posters.delete(key);
    posters.set(key, v);
    if (posters.size > POSTERS_MAX) posters.delete(posters.keys().next().value as string);
  }
  /** Images pleine définition de la comparaison (PNG, lourdes) : « chemin|temps » → data URI, `null` = échec. Peu nombreuses. */
  const STILLS_MAX = 6;
  const stills = new Map<string, string | null>();
  const stillsPending = new Map<string, Promise<string | null>>();
  /** Mesures de scène déjà faites : « sortie|début|durée » → résultat. Mémoire seulement (jamais enregistrées). */
  const SCENES_MAX = 40;
  const sceneCache = new Map<string, { key: string; status: "done"; metric?: string; score?: number }>();
  function putScene(key: string, v: { key: string; status: "done"; metric?: string; score?: number }) {
    sceneCache.delete(key);
    sceneCache.set(key, v);
    if (sceneCache.size > SCENES_MAX) sceneCache.delete(sceneCache.keys().next().value as string);
  }

  /** Réglages de la loupe : communs à tous les lecteurs (mini comme agrandi) et retenus d'un lancement à l'autre.
      Simple confort d'affichage : `localStorage` ; indisponible (stockage bloqué) → défaut, sans erreur. */
  const LENS_ZOOMS = [2, 3, 4, 6, 8] as const;
  const LENS_SIZES = { mini: [72, 96, 128], full: [120, 180, 260] } as const;
  const LENS_SIZE_NAMES = ["Petite", "Moyenne", "Grande"] as const;
  const LENS_KEY = "rencodex.playerLens";
  function readLensPrefs(): string | null {
    try { return localStorage.getItem(LENS_KEY); } catch { return null; }
  }
  const lensPrefs = $state(parseLensPrefs(readLensPrefs(), LENS_ZOOMS.length, LENS_SIZE_NAMES.length));
  function saveLensPrefs() {
    try { localStorage.setItem(LENS_KEY, JSON.stringify({ zoom: lensPrefs.zoom, size: lensPrefs.size })); } catch { /* stockage indisponible */ }
  }
</script>

<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { spoilerGuard } from "#lib/stores/app/spoilerGuard.svelte";
  import {
    ArrowLeftRight, AudioLines, Captions, CaptionsOff, ImageOff, Maximize2, Minimize2, Pause, Play,
    ZoomIn, Search, SkipBack, SkipForward, RotateCcw, RotateCw,
  } from "@lucide/svelte";
  import { Button, Menu, MenuItem, MenuSeparator, Note, Segmented, Select } from "#components/base";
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
  import { lensSource, startSecond, toPreciseTimestamp, toTimestamp } from "#lib/inspector/previewModel";
  import { describeActualSize } from "#lib/inspector/apercuModel";
  import { formatQualityShort, qualityVerdict } from "#lib/stores/encoding/qualityMetric";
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
    if (lensAt) drawLens();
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
  /** Vignette (480 px) de `path` à `ts`, mise en cache ; `null` = échec. */
  async function thumbAt(path: string, ts: string): Promise<string | null> {
    const k = `${path}|${ts}`;
    const cached = posters.get(k);
    if (cached !== undefined) return cached;
    let src: string | null = null;
    try { src = toJpegDataUri(await invoke<string>("generate_thumbnail", { path, timestamp: ts })); } catch { src = null; }
    putPoster(k, src);
    return src;
  }
  /** Image pleine définition (PNG sans perte) de `path` à `ts` (« HH:MM:SS.mmm »), en cache ; `null` = échec. */
  function stillAt(path: string, ts: string): Promise<string | null> {
    const k = `${path}|${ts}`;
    const cached = stills.get(k);
    if (cached !== undefined) return Promise.resolve(cached);
    const pending = stillsPending.get(k);
    if (pending) return pending;
    const p = invoke<string>("generate_thumbnail", { path, timestamp: ts, full: true })
      .then((src): string | null => src, () => null)
      .then((src) => {
        stillsPending.delete(k);
        stills.set(k, src);
        if (stills.size > STILLS_MAX) stills.delete(stills.keys().next().value as string);
        return src;
      });
    stillsPending.set(k, p);
    return p;
  }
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
      const src = await thumbAt(path, ts);
      if (!alive) return;
      poster = src;
      posterFail = src === null;
      posterLoading = false;
    }, 250);
    return () => { alive = false; clearTimeout(timer); };
  });

  // ── Comparaison (fichier terminé) : maintenir pour voir l'autre version ─────
  // À l'arrêt, les DEUX versions sont montrées en images fixes pleine définition (PNG sans perte, même milliseconde),
  // tirées des vrais fichiers : la comparaison ne dépend pas du mode de lecture (l'aperçu à la demande recompresse) et
  // marche aussi pour une sortie HEVC que la WebView ne lit pas. Relâcher laisse l'image de la version lue ; reprendre
  // la lecture ou déplacer la position rend la main à la vidéo.
  /** L'autre version à montrer pendant le maintien (source si on regarde la sortie, sortie sinon) ; null hors fichier terminé. */
  const altPath = $derived(outPath ? (source === "output" ? file.path : outPath) : null);
  const altSource = $derived<PlayerSource>(source === "output" ? "source" : "output");
  const altName = $derived(altSource === "output" ? "sortie" : "source");
  const sizes = $derived(
    file.status === "done" && file.result?.status === "ok" ? describeActualSize(file.result.original_mb, file.result.encoded_mb) : null,
  );

  /** Position des images fixes : à la milliseconde en lecture, sinon la seconde de l'image d'attente. */
  const stillTs = $derived(
    opened ? toPreciseTimestamp(currentMs) : toTimestamp(currentMs > 0 ? currentMs / 1000 : startSecond(file.duration_secs)),
  );
  const stillKey = $derived(altPath ? `${playPath}|${altPath}|${stillTs}` : "");

  let holding = $state(false);
  let preparing = $state(false);
  /** Paire prête (même position) ; `failed` = au moins une des deux images n'a pas pu être produite. */
  let pair = $state<{ key: string; main: string | null; alt: string | null } | null>(null);
  let prepSeq = 0;
  const compareOn = $derived(!!pair && pair.key === stillKey && !playing && !!pair.main && !!pair.alt);
  const pairFailed = $derived(!!pair && pair.key === stillKey && (!pair.main || !pair.alt));
  const shownStill = $derived(compareOn && pair ? (holding ? pair.alt : pair.main) : null);

  /** Prépare la paire d'images à la position courante (sans l'afficher). */
  async function preparePair(): Promise<void> {
    const key = stillKey;
    if (!altPath || !key || pair?.key === key || playing) return;
    const my = ++prepSeq;
    preparing = true;
    try {
      const [main, alt] = await Promise.all([stillAt(playPath, stillTs), stillAt(altPath, stillTs)]);
      if (my === prepSeq) pair = { key, main, alt };
    } finally {
      if (my === prepSeq) preparing = false;
    }
  }

  function holdStart() {
    if (!altPath || holding) return;
    if (playing) el?.pause();
    holding = true;
    // La pause vient d'être demandée : on laisse l'élément publier sa position avant de choisir le temps des images
    // (et la fenêtre de la mesure de scène, lancée d'office : le chiffre arrive pendant qu'on regarde).
    setTimeout(() => { void preparePair(); measureScene(); }, playing ? 120 : 0);
  }

  // ── Mesure de la scène (VMAF, sinon SSIM) : ~10 s autour de l'image comparée, sortie face à la source ──
  // À la demande (maintien, ou menu de l'image), jamais enregistrée ; une seule à la fois côté Rust.
  const SCENE_SECS = 10;
  /** Seconde de l'image comparée (même règle que `stillTs`). */
  const stillSec = $derived(opened || currentMs > 0 ? currentMs / 1000 : startSecond(file.duration_secs));
  const sceneWindow = $derived.by(() => {
    const dur = file.duration_secs > 0 ? file.duration_secs : 0;
    const len = dur > 0 ? Math.min(SCENE_SECS, dur) : SCENE_SECS;
    let start = Math.max(0, stillSec - len / 2);
    if (dur > 0) start = Math.min(start, Math.max(0, dur - len));
    return { start: Math.round(start * 10) / 10, len };
  });
  const sceneKey = $derived(outPath ? `${outPath}|${sceneWindow.start}|${sceneWindow.len}` : "");
  type SceneState = { key: string; status: "running" | "done" | "error"; metric?: string; score?: number; message?: string };
  let scene = $state<SceneState | null>(null);
  const sceneNow = $derived(scene && scene.key === sceneKey && !playing ? scene : null);
  const sourceSize = $derived.by(() => {
    const v = file.streams.find((s) => s.codec_type === "video");
    return v?.width && v?.height ? { w: v.width, h: v.height } : null;
  });

  function measureScene(force = false) {
    const key = sceneKey;
    const out = outPath;
    if (!out || !key) return;
    const cached = sceneCache.get(key);
    if (cached && !force) { scene = cached; return; }
    if (scene?.key === key && scene.status === "running") return;
    scene = { key, status: "running" };
    const w = sceneWindow;
    invoke<{ metric: string; score: number }>("measure_scene_quality", {
      output: out, source: file.path, startSecs: w.start, durationSecs: w.len,
      refWidth: sourceSize?.w ?? null, refHeight: sourceSize?.h ?? null,
    }).then(
      (r) => {
        const done = { key, status: "done" as const, metric: r.metric, score: r.score };
        putScene(key, done);
        if (scene?.key === key) scene = done;
      },
      (e) => {
        const message = String(e);
        if (scene?.key !== key) return;
        // Arrêtée parce qu'une autre mesure a pris la place (ou fichier changé) : rien à signaler.
        scene = message.includes("interrompue") ? null : { key, status: "error", message };
      },
    );
  }
  function cancelScene() {
    if (scene?.status === "running") void invoke("cancel_scene_quality").catch(() => {});
    scene = null;
  }
  onDestroy(cancelScene);

  /** Ligne de la mesure de scène (sous le grand libellé). */
  const sceneLabel = $derived.by<string | null>(() => {
    const s = sceneNow;
    if (!s) return null;
    if (s.status === "running") return "Mesure de la scène…";
    if (s.status === "error") return "Mesure de la scène impossible";
    const verdict = qualityVerdict(s.metric, s.score);
    return `${formatQualityShort(s.metric, s.score)} sur la scène${verdict ? ` · ${verdict}` : ""}`;
  });
  function holdEnd() { holding = false; }
  /** Survol / focus du bouton : on prépare d'avance (à l'arrêt seulement, sinon la position bouge). */
  function warmAlt() { void preparePair(); }

  // Autre fichier inspecté (ou bascule source ↔ sortie) : on repart de zéro.
  $effect(() => {
    void altPath;
    untrack(() => { holding = false; pair = null; preparing = false; prepSeq++; cancelScene(); });
  });

  /** Touche C maintenue (sans modificateur) quand le lecteur a le focus : même effet que le bouton. */
  function onHoldKey(e: KeyboardEvent) {
    if (e.key.toLowerCase() !== "c") return;
    if (e.type === "keyup") { if (holding) holdEnd(); return; }
    if (!altPath || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || shortcutsStore.capturing || isEditableTarget(e.target)) return;
    const owns = variant === "full"
      ? viewKeyTarget(e.target, rootEl?.closest(".player-view") ?? rootEl).owns
      : !!rootEl?.contains(e.target as Node);
    if (!owns) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // sinon « C » ouvre aussi l'onglet Chapitre
    if (!e.repeat) holdStart();
  }
  onMount(() => {
    window.addEventListener("keydown", onHoldKey, true);
    window.addEventListener("keyup", onHoldKey, true);
    window.addEventListener("blur", holdEnd);
    return () => {
      window.removeEventListener("keydown", onHoldKey, true);
      window.removeEventListener("keyup", onHoldKey, true);
      window.removeEventListener("blur", holdEnd);
    };
  });

  function onHoldPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    holdStart();
  }
  function onHoldKeyDown(e: KeyboardEvent) {
    if (e.key !== " " && e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) holdStart();
  }
  function onHoldKeyUp(e: KeyboardEvent) {
    if (e.key === " " || e.key === "Enter") holdEnd();
  }

  /** Pastille : ce qu'on voit (et, pour un fichier terminé, sa taille et le gain). */
  const shownSource = $derived<PlayerSource>(compareOn && holding ? altSource : source);
  const chip = $derived.by<string | null>(() => {
    if (source === "sample") return "Extrait";
    if (!outPath) return null;
    if (holding && pairFailed) return `Image ${altName === "sortie" ? "de la sortie" : "de la source"} indisponible`;
    if (shownSource === "output") {
      const q = fileQuality ? ` · ${fileQuality}` : "";
      return `Sortie${sizes?.outputLabel ? ` · ${sizes.outputLabel}` : ""}${sizes?.deltaLabel ? ` · ${sizes.deltaLabel}` : ""}${q}`;
    }
    return `Source${sizes ? ` · ${sizes.sourceLabel}` : ""}`;
  });
  /** Score du fichier entier, s'il a été calculé à l'encodage (option « score de qualité »). */
  const fileQuality = $derived(file.result ? formatQualityShort(file.result.quality_metric, file.result.quality_score) : "");
  const chipTitle = $derived.by(() => {
    if (!fileQuality || shownSource !== "output") return undefined;
    const verdict = qualityVerdict(file.result?.quality_metric, file.result?.quality_score);
    return `Score de qualité du fichier entier, calculé à l'encodage (sortie comparée à la source)${verdict ? ` : ${verdict}` : ""}.`;
  });

  // ── Loupe sous le pointeur (molette : zoom, Maj + molette : taille, clic droit sur le bouton : réglages) ──
  const lensZoom = $derived(LENS_ZOOMS[lensPrefs.zoom]);
  const lensPx = $derived(LENS_SIZES[variant][lensPrefs.size]);
  let lensOn = $state(false);
  /** Indicateur « ×4 · Moyenne » sous la loupe, affiché un instant après un réglage. */
  let lensTag = $state(false);
  let lensTagTimer: ReturnType<typeof setTimeout> | undefined;
  function flashLensTag() {
    lensTag = true;
    clearTimeout(lensTagTimer);
    lensTagTimer = setTimeout(() => (lensTag = false), 900);
  }
  function setLensZoom(i: number) {
    lensPrefs.zoom = Math.max(0, Math.min(LENS_ZOOMS.length - 1, i));
    saveLensPrefs();
    flashLensTag();
  }
  function setLensSize(i: number) {
    lensPrefs.size = Math.max(0, Math.min(LENS_SIZE_NAMES.length - 1, i));
    saveLensPrefs();
    flashLensTag();
  }
  // Molette sur l'image, loupe active : un cran = un palier (les pavés tactiles envoient de petits deltas : on cumule).
  // Écouteur non passif (preventDefault : la colonne ne défile pas pendant qu'on règle la loupe).
  let wheelAcc = 0;
  function onLensWheel(e: WheelEvent) {
    if (!lensOn || !lensAt || (e.target as Element | null)?.closest?.(".mp-ctrl")) return;
    e.preventDefault();
    // Maj + molette : Chromium envoie un défilement horizontal (deltaX) au lieu de deltaY.
    wheelAcc += e.deltaY || e.deltaX;
    if (Math.abs(wheelAcc) < 50) return;
    const step = wheelAcc < 0 ? 1 : -1;
    wheelAcc = 0;
    if (e.shiftKey) setLensSize(lensPrefs.size + step);
    else setLensZoom(lensPrefs.zoom + step);
  }
  $effect(() => {
    const node = frameEl;
    if (!node) return;
    node.addEventListener("wheel", onLensWheel, { passive: false });
    return () => node.removeEventListener("wheel", onLensWheel);
  });
  let lensMenu = $state<{ x: number; y: number } | null>(null);
  function openLensMenu(e: MouseEvent) {
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    lensMenu = { x: r.right, y: variant === "full" ? r.top - 4 : r.bottom + 4 };
  }
  let lensAt = $state<{ x: number; y: number } | null>(null);
  let lensVisible = $state(false);
  let lensCanvas = $state<HTMLCanvasElement | null>(null);
  let frameEl = $state<HTMLElement | null>(null);
  let posterEl = $state<HTMLImageElement | null>(null);
  let stillEl = $state<HTMLImageElement | null>(null);
  /** Image d'attente floutée (anti-spoil, mini) : les images de comparaison le sont aussi, la loupe se coupe. */
  const veiled = $derived(!opened && variant === "mini" && spoilerGuard.blur);

  /** Ce qui est à l'écran, à dessiner dans la loupe (image d'origine et ses dimensions). */
  function lensMedia(): { node: CanvasImageSource; w: number; h: number } | null {
    if (shownStill) return stillEl && stillEl.naturalWidth > 0 ? { node: stillEl, w: stillEl.naturalWidth, h: stillEl.naturalHeight } : null;
    // Anti-spoil : la loupe ne révèle pas l'image fixe floutée.
    if (veiled) return null;
    if (opened) return el && el.videoWidth > 0 ? { node: el, w: el.videoWidth, h: el.videoHeight } : null;
    return posterEl && posterEl.naturalWidth > 0 ? { node: posterEl, w: posterEl.naturalWidth, h: posterEl.naturalHeight } : null;
  }

  function drawLens() {
    const c = lensCanvas;
    const f = frameEl;
    const at = lensAt;
    const m = lensMedia();
    const r = f && at && m ? lensSource({ w: f.clientWidth, h: f.clientHeight }, { w: m.w, h: m.h }, at, lensPx, lensZoom) : null;
    lensVisible = !!r;
    if (!c || !r || !m) return;
    const dpr = window.devicePixelRatio || 1;
    const side = Math.round(lensPx * dpr);
    if (c.width !== side) { c.width = side; c.height = side; }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, side, side);
    try { ctx.drawImage(m.node, r.sx, r.sy, r.sw, r.sh, 0, 0, side, side); } catch { lensVisible = false; }
  }
  // Redessin quand le contenu affiché change (maintien, autre version prête, image fixe chargée).
  $effect(() => {
    void [lensAt, shownStill, poster, lensCanvas, currentMs, lensZoom, lensPx];
    if (lensOn) untrack(drawLens);
  });

  function onFramePointer(e: PointerEvent) {
    if (!lensOn || !frameEl) return;
    if ((e.target as Element | null)?.closest?.(".mp-ctrl")) { lensAt = null; lensVisible = false; return; }
    const r = frameEl.getBoundingClientRect();
    lensAt = { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function toggleLens() {
    lensOn = !lensOn;
    if (!lensOn) { lensAt = null; lensVisible = false; }
  }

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
  <div
    class="mp-frame" data-paused={!playing || undefined} data-alt={(compareOn && holding) || undefined} role="presentation" bind:this={frameEl}
    oncontextmenu={openCtx} onpointermove={onFramePointer} onpointerleave={() => { lensAt = null; lensVisible = false; }}
  >
    {#if !opened}
      {#if poster}
        <img bind:this={posterEl} class="mp-poster" class:mp-poster--veiled={variant === "mini" && spoilerGuard.blur} src={poster} alt="Image du fichier à {playerTimecode(currentMs)}" draggable="false" />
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
    <!-- Comparaison à l'arrêt : image fixe pleine définition de la version voulue, posée sur la vidéo / l'image d'attente.
         Bascule instantanée (le src change), sans transition : c'est le changement brusque qui fait voir la différence. -->
    {#if shownStill}
      <img
        bind:this={stillEl} class="mp-poster mp-still" class:mp-poster--veiled={veiled}
        src={shownStill} alt="Image {shownSource === 'output' ? 'de la sortie' : 'de la source'} à {playerTimecode(currentMs)}" draggable="false"
        onload={() => { if (lensAt) drawLens(); }}
      />
    {/if}
    <!-- Maintien : grand libellé de la version regardée (dès l'appui, anneau tant que les images se préparent). -->
    {#if (holding && altPath) || sceneLabel}
      <div class="mp-tl">
        {#if holding && altPath}
          <span class="mp-badge" class:mp-badge--wait={!compareOn} role="status">
            {#if !compareOn && preparing}<Loader size={14} stroke={2} color="var(--player-fg)" speed={0.8} />{/if}
            {altSource === "output" ? "Sortie" : "Source"}
          </span>
        {/if}
        {#if sceneLabel}
          <span
            class="mp-scene" role="status"
            title={sceneNow?.status === "error" ? sceneNow.message : `Mesure sur ${sceneWindow.len} s autour de ${playerTimecode(sceneWindow.start * 1000)}, sortie comparée à la source. Indicatif : le score du fichier entier se calcule à l'encodage.`}
          >
            {#if sceneNow?.status === "running"}<Loader size={12} stroke={2} color="var(--player-fg)" speed={0.8} />{/if}
            {sceneLabel}
          </span>
        {/if}
      </div>
    {/if}
    {#if lines.length > 0}
      <div class="mp-subs" aria-live="off">{#each lines as line, i (i)}<span class="mp-line">{line}</span>{/each}</div>
    {/if}
    {#if chip}<span class="mp-chip" class:mp-chip--alt={compareOn && holding} class:mp-chip--tip={!!chipTitle} title={chipTitle} aria-live="polite">{chip}</span>{/if}
    {#if lensOn}
      <canvas
        bind:this={lensCanvas} class="mp-lens" class:mp-lens--on={lensVisible} aria-hidden="true"
        style:width="{lensPx}px" style:height="{lensPx}px"
        style:left="{(lensAt?.x ?? 0) - lensPx / 2}px" style:top="{(lensAt?.y ?? 0) - lensPx / 2}px"
      ></canvas>
      {#if lensTag && lensVisible}
        <span class="mp-lens-tag" style:left="{lensAt?.x ?? 0}px" style:top="{(lensAt?.y ?? 0) + lensPx / 2 + 6}px">
          ×{lensZoom} · {LENS_SIZE_NAMES[lensPrefs.size]}
        </span>
      {/if}
    {/if}
    {#if variant !== "full"}{@render controls()}{/if}
  </div>
  {#if variant === "full"}{@render controls()}{/if}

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
    {#if outPath}
      <MenuItem onclick={() => act(() => { if (playing) el?.pause(); measureScene(true); })}>Mesurer la qualité de cette scène</MenuItem>
    {/if}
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

{#if lensMenu}
  <Menu x={lensMenu.x} y={lensMenu.y} anchor="element" alignEnd above={variant === "full"} label="Loupe" onclose={() => (lensMenu = null)}>
    {#each LENS_ZOOMS as z, i (z)}
      <MenuItem checked={lensPrefs.zoom === i} onclick={() => { lensMenu = null; lensOn = true; setLensZoom(i); }}>Zoom ×{z}</MenuItem>
    {/each}
    <MenuSeparator />
    {#each LENS_SIZE_NAMES as name, i (name)}
      <MenuItem checked={lensPrefs.size === i} onclick={() => { lensMenu = null; lensOn = true; setLensSize(i); }}>{name} loupe</MenuItem>
    {/each}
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
        <Button size="md" variant="ghost" class="mp-sq" aria-label="Revenir au début" title="Début" onclick={() => seek(0)}><SkipBack class="ico" aria-hidden="true" /></Button>
        <Button size="md" variant="ghost" class="mp-sq" aria-label="Reculer de 5 secondes" title="−5 s (←)" onclick={() => jump(-5000)}><RotateCcw class="ico" aria-hidden="true" /></Button>
      {/if}
      <Button size={variant === "full" ? "md" : "sm"} variant={variant === "full" ? "secondary" : "ghost"} class={variant === "full" ? "mp-sq" : ""} aria-label={playing ? "Pause" : "Lecture"} title={variant === "full" ? (playing ? "Pause (Espace)" : "Lecture (Espace)") : playing ? "Pause" : "Lecture"} onclick={toggle}>
        {#if playing}<Pause class="ico" aria-hidden="true" />{:else}<Play class="ico" aria-hidden="true" />{/if}
      </Button>
      {#if variant === "full"}
        <Button size="md" variant="ghost" class="mp-sq" aria-label="Avancer de 5 secondes" title="+5 s (→)" onclick={() => jump(5000)}><RotateCw class="ico" aria-hidden="true" /></Button>
        <Button size="md" variant="ghost" class="mp-sq" aria-label="Aller à la fin" title="Fin" onclick={() => seek(totalMs)}><SkipForward class="ico" aria-hidden="true" /></Button>
      {/if}
      <span class="mp-time">{playerTimecode(currentMs)}<span class="mp-dur" class:mp-dur--fold={!!altPath}>{` / ${playerTimecode(totalMs)}`}</span></span>
      <span class="mp-gap"></span>
      {#if variant === "full" && sourceOptions.length > 0}
        <Segmented label="Fichier lu" value={source} onchange={pickSource} options={sourceOptions} />
      {/if}
      {#if variant === "full"}
        {#if audioOptions.length > 0}
          <Select size="md" class="mp-track" options={audioOptions} value={audio} onchange={(v) => void pickAudio(v)} aria-label="Piste audio" />
        {/if}
        {#if showSubs}
          <Select size="md" class="mp-track" options={subOptions} value={sub} onchange={(v) => pickSub(v)} aria-label="Sous-titre" />
        {/if}
      {:else}
      {#if showAudio}
          <Button size="sm" variant="ghost" aria-label="Piste audio" title="Piste audio : {audioOptions.find((o) => o.value === audio)?.label ?? ''}" aria-haspopup="menu" aria-expanded={trackMenu?.kind === "audio"} onclick={(e) => openTrackMenu(e, "audio")}><AudioLines class="ico" aria-hidden="true" /></Button>
        {/if}
        {#if showSubs}
          <Button size="sm" variant={sub === "none" ? "ghost" : "secondary"} aria-label="Sous-titre" title="Sous-titre : {subOptions.find((o) => o.value === sub)?.label ?? ''}" aria-haspopup="menu" aria-expanded={trackMenu?.kind === "sub"} onclick={(e) => openTrackMenu(e, "sub")}>
            {#if subLoading}<Loader size={14} stroke={2} color="var(--color-subtext)" speed={0.8} />{:else if sub === "none"}<CaptionsOff class="ico" aria-hidden="true" />{:else}<Captions class="ico" aria-hidden="true" />{/if}
          </Button>
        {/if}
      {/if}
      {#if variant !== "full" && sourceOptions.length > 0}
        <Segmented compact label="Fichier lu" value={source} onchange={pickSource} options={sourceOptions} />
      {/if}
      {#if altPath}
        <Button
          size="sm" variant="ghost" aria-pressed={lensOn} aria-label="Loupe" aria-haspopup="menu"
          title="Loupe ×{lensZoom} — molette : zoom · Maj + molette : taille · clic droit : réglages"
          onclick={toggleLens} oncontextmenu={openLensMenu}
        >{#if variant === "full"}<Search class="ico" aria-hidden="true" />{:else}<ZoomIn class="ico" aria-hidden="true" />{/if}</Button>
        <Button
          size="sm" variant="ghost" aria-pressed={holding}
          aria-label="Maintenir pour voir la {altName}" title="Maintenir pour voir la {altName} (C)"
          onpointerdown={onHoldPointerDown} onpointerup={holdEnd} onpointercancel={holdEnd} onlostpointercapture={holdEnd}
          onkeydown={onHoldKeyDown} onkeyup={onHoldKeyUp} onblur={holdEnd}
          onpointerenter={warmAlt} onfocus={warmAlt}
        >
          <ArrowLeftRight class="ico" aria-hidden="true" />
        </Button>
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
  /* Maquette L2-01 : aperçu à 16 px des bords, sans filet dessous (le titre de l'œuvre suit à 16 px). */
  .mp--mini { flex: none; padding: var(--sp-6) var(--sp-6) 0; }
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
  /* Pastille : voile sombre FIXE (--player-chip), lisible en mode clair aussi ; pendant le maintien, un liseré signale
     qu'on regarde l'autre version. */
  .mp-chip {
    position: absolute; z-index: 1; top: var(--sp-3); right: var(--sp-3); height: 18px; padding: 0 var(--sp-3);
    border-radius: var(--r-ctl); background: var(--player-chip); font-size: var(--fs-2xs); line-height: 18px; color: var(--player-fg);
    font-variant-numeric: tabular-nums; white-space: nowrap; pointer-events: none;
  }
  .mp-chip--alt { outline: 1px solid var(--player-fg); outline-offset: -1px; }
  /* Maintien : grand libellé en haut à gauche (voile sombre FIXE, lisible en clair comme en sombre) et cadre clair
     autour de l'image, pour qu'on sache sans chercher qu'on regarde l'autre version. */
  /* Coin haut gauche : libellé du maintien puis, dessous, la mesure de la scène. */
  .mp-tl {
    position: absolute; z-index: 2; top: var(--sp-3); left: var(--sp-3); right: 40%;
    display: flex; flex-direction: column; align-items: flex-start; gap: var(--sp-2); pointer-events: none;
  }
  .mp--full .mp-tl { top: var(--sp-5); left: var(--sp-5); }
  .mp-badge {
    display: inline-flex; align-items: center; gap: var(--sp-3);
    padding: var(--sp-2) var(--sp-4); border-radius: var(--r-ctl); background: var(--player-chip);
    font-size: var(--fs-lg); font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; color: var(--player-fg);
    pointer-events: none;
  }
  .mp--full .mp-badge { font-size: var(--fs-display); padding: var(--sp-3) var(--sp-5); }
  .mp-scene {
    display: inline-flex; align-items: center; gap: var(--sp-2); max-width: 100%;
    padding: var(--sp-1) var(--sp-3); border-radius: var(--r-ctl); background: var(--player-chip);
    font-size: var(--fs-2xs); line-height: 1.4; color: var(--player-fg); font-variant-numeric: tabular-nums;
    pointer-events: auto;
  }
  .mp--full .mp-scene { font-size: var(--fs-xs); }
  /* Pastille avec infobulle (score du fichier) : elle reçoit le survol. */
  .mp-chip--tip { pointer-events: auto; }
  .mp-badge--wait { color: var(--player-fg-muted); }
  .mp-frame[data-alt]::after {
    content: ""; position: absolute; inset: 0; z-index: 2; pointer-events: none;
    border: 2px solid var(--player-fg); border-radius: inherit;
  }
  /* Réglage de la loupe : rappel bref sous le disque. */
  .mp-lens-tag {
    position: absolute; z-index: 2; transform: translateX(-50%); height: 18px; padding: 0 var(--sp-3);
    border-radius: var(--r-ctl); background: var(--player-chip); color: var(--player-fg);
    font-size: var(--fs-2xs); line-height: 18px; white-space: nowrap; font-variant-numeric: tabular-nums; pointer-events: none;
  }
  /* Image de comparaison : au-dessus de la vidéo et de l'image d'attente, sous les commandes et le gros bouton. */
  .mp-still { pointer-events: none; }
  /* Loupe : disque posé sur l'image, liseré clair + contour sombre pour rester visible sur une image claire ou sombre. */
  .mp-lens {
    position: absolute; z-index: 2; border-radius: 50%; pointer-events: none; visibility: hidden;
    border: 2px solid var(--player-fg); outline: 1px solid var(--player-chip); background: var(--color-viewer);
  }
  .mp-lens--on { visibility: visible; }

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
  .mp--full { --ctl-band: 0px; }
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
  /* Agrandi (maquette L3-04) : bande opaque sous l'image, toujours visible ; tokens du thème (pas ceux « sur l'image »). */
  .mp--full .mp-ctrl {
    --color-text: inherit; --color-subtext: inherit; --color-subtext2: inherit; --hover-veil: inherit;
    --pressed-veil: inherit; --color-layer-3: inherit; --color-border2: inherit;
    position: static; flex: none; opacity: 1; padding: var(--sp-5) var(--sp-7) var(--sp-5);
    background: var(--color-layer-1); border-top: 1px solid var(--color-border);
  }
  .mp--full .mp-scrub { --h: 4px; height: 16px; }
  .mp--full .mp-scrub::-webkit-slider-runnable-track { background: linear-gradient(to right, var(--color-text) var(--pct, 0%), var(--color-track) var(--pct, 0%)); }
  .mp--full .mp-scrub::-webkit-slider-thumb { width: 14px; height: 14px; margin-top: calc((var(--h) - 14px) / 2); background: var(--color-text); transform: scale(1); }
  .mp--full .mp-bar { gap: var(--sp-4); margin-top: var(--sp-5); }
  .mp--full .mp-bar :global(.btn.mp-sq) { width: var(--ctl-h-md); padding: 0; }
  .mp--full .mp-bar :global(.select.mp-track) { flex: 0 1 11rem; min-width: 8rem; }
  .mp-frame:hover .mp-ctrl, .mp-frame:focus-within .mp-ctrl, .mp-frame[data-paused] .mp-ctrl { opacity: 1; }
  .mp-frame :global(.btn.mp-bigplay) { margin-bottom: var(--sp-6); }
  .mp-corner { top: var(--sp-3); bottom: auto; left: var(--sp-3); right: auto; }
  /* Sous-titre remonté au-dessus des commandes quand elles sont visibles. */
  .mp-frame:hover .mp-subs, .mp-frame:focus-within .mp-subs, .mp-frame[data-paused] .mp-subs { bottom: calc(6cqh + var(--ctl-band)); }
  .mp-time { margin-left: var(--sp-2); font-family: var(--font-mono); font-size: var(--fs-2xs); color: var(--color-text); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .mp--full .mp-time { margin-left: var(--sp-6); font-family: var(--font-ui); font-size: var(--fs-body-lg); font-weight: 600; }
  .mp--full .mp-dur { margin-left: var(--sp-4); font-weight: 400; font-size: var(--fs-sm); }
  .mp-dur { color: var(--color-subtext); }
  /* Aperçu étroit avec les commandes de comparaison : la durée totale cède la place (la position reste). */
  @container (max-width: 400px) { .mp-dur--fold { display: none; } }
  .mp-gap { flex: 1 1 auto; }

  /* Gros bouton Lecture sur l'image : voile sombre + icône claire, dans les deux modes. */
  .mp-frame :global(.btn.mp-bigplay) { background: var(--scrim); color: var(--player-fg); --hover-veil: var(--player-hover); }
</style>
