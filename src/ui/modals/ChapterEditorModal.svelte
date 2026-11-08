<!--
  ChapterEditorModal — poser et ajuster les chapitres d'un fichier EN VOYANT l'image (ouverte depuis l'onglet « Chapitre »).
  · Mêmes écritures et mêmes règles que l'onglet : `encoder.setFileChapters` (historique Ctrl+Z inclus) + helpers purs de
    `chapterEdits.ts` ; la logique propre à la fenêtre (pas d'image, repères de la frise) est dans `chapterEditorModel.ts`.
  · Image : lecteur vidéo direct (`VideoPlayer`, sans surimpression de sous-titre) ; si la WebView ne sait pas lire le fichier
    (ou si la lecture échoue) : images fixes à la milliseconde (`ChapterFrame`). JAMAIS de proxy ffmpeg : il ne couvre que 3
    extraits, or un chapitre peut se poser n'importe où.
  · « Marquer ici » ajoute un chapitre à l'image affichée ; « Scinder ici » coupe le chapitre en cours en deux (même titre) ;
    « Caler ici » ramène le début d'un chapitre sur elle ; les repères de la frise se glissent. Le formulaire sous la liste
    ajoute un chapitre à un début SAISI (vide = image affichée) et décale TOUS les chapitres d'un même nombre de secondes.
    Les refus (voisins, durée, début déjà pris) sont ceux de l'onglet et sont signalés dans la fenêtre et dans le journal.
  · Fenêtre NON MODALE (l'application derrière reste utilisable). Raccourcis, seulement quand le focus est dans la fenêtre :
    Espace lecture / pause · ← → une image · Maj + ← → 5 s · Page préc. / suiv. chapitre précédent / suivant · M marquer ici ·
    Maj + M marquer et nommer · S scinder ici. (Pas de [ ] : sur un clavier AZERTY ils demandent AltGr, ignoré ici.)
-->
<script lang="ts">
  import { onDestroy, onMount, tick } from "svelte";
  import {
    ArrowLeftToLine, ArrowRightToLine, Bookmark, BookmarkPlus, MapPin, Plus, Scissors, StepBack, StepForward, Trash2, Undo2,
    ChevronsLeft, ChevronsRight, Crosshair,
  } from "@lucide/svelte";
  import { Button, Modal, Note } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import ChapterTimeEdit from "#components/fileTable/ChapterTimeEdit.svelte";
  import ChapterTitleEdit from "#components/fileTable/ChapterTitleEdit.svelte";
  import VideoPlayer from "./subtitleSync/VideoPlayer.svelte";
  import ChapterFrame from "./chapterEditor/ChapterFrame.svelte";
  import ChapterTimeline from "./chapterEditor/ChapterTimeline.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import {
    addChapter, chapterLabel, effectiveChapters, formatTimecodeMs, parseSignedTimecode, parseTimecode, removeChapter,
    renameChapter, shiftAllChapters, shiftChapterStart,
  } from "#lib/stores/encoding/chapterEdits";
  import {
    BIG_STEP_MS, chapterIndexAt, editorDurationMs, frameDurationMs, jumpBy, nextChapterIndex, previousChapterIndex,
    snapToFrame, stepFrames,
  } from "#lib/inspector/chapterEditorModel";
  import { createVideoStore, webViewCanPlay } from "#lib/subtitles/videoStore.svelte";
  import type { PlaybackProbe, PlayerHost } from "#lib/subtitles/playbackModel";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import { lockedNote } from "#lib/inspector/liveModel";

  let { path, onclose }: { path: string; onclose: () => void } = $props();

  /** Libellé d'historique posé par `encoder.setFileChapters` (même texte que l'onglet « Chapitre »). */
  const UNDO_LABEL = "Modification des chapitres";
  const FLASH_MS = 6000;

  const file = $derived(encoder.files.find((f) => f.path === path) ?? null);
  const rows = $derived(file ? effectiveChapters(file) : []);
  /** Même condition que le store (`setFileChapters` refuse hors « prêt »). */
  const editable = $derived(file?.status === "ready");
  const chaptersKept = $derived(file ? encoder.settingsFor(file.preset_id).chaptersMode !== "remove" : true);

  // Le fichier a quitté la file : plus rien à éditer.
  $effect(() => { if (!file) onclose(); });

  // ── Lecture ────────────────────────────────────────────────────────────────
  const video = createVideoStore();
  /** Sonde gardée ici : le lecteur la perd en se fermant (passage aux images fixes). */
  let probe = $state.raw<PlaybackProbe | null>(null);
  $effect(() => { if (video.probe) probe = video.probe; });
  /** Verrou : une fois passé aux images fixes, on n'y revient pas (le store, lui, se vide en se fermant). */
  let frameMode = $state(false);
  $effect(() => { if (video.framesOnly) frameMode = true; });

  const fps = $derived(probe?.fps ?? null);
  const durationMs = $derived(editorDurationMs(file?.duration_secs ?? 0, probe?.duration));

  /** Position RÉELLE de l'image affichée, en ms (publiée par le lecteur, ou posée directement en images fixes). */
  let timeMs = $state(0);
  let seekHandler: ((ms: number) => void) | null = null;
  const host: PlayerHost = {
    get currentTimeMs() { return timeMs; },
    attachPlayback(onSeek) { seekHandler = onSeek; },
    setPlaybackTime(ms) { if (Number.isFinite(ms)) timeMs = Math.max(0, ms); },
  };

  onMount(() => { void video.open(path, webViewCanPlay, { proxy: false }); });
  onDestroy(() => { clearTimeout(flashTimer); void video.close(); });

  function pauseVideo() {
    document.querySelector<HTMLVideoElement>(".chapter-modal video")?.pause();
  }
  function togglePlay() {
    const el = document.querySelector<HTMLVideoElement>(".chapter-modal video");
    if (!el) return;
    if (el.paused) void el.play().catch(() => void video.onMediaError());
    else el.pause();
  }

  /** Se place à `ms` : le lecteur publie ensuite la position de l'image réellement affichée ; en images fixes on pose la nôtre. */
  function goTo(ms: number) {
    const t = Math.max(0, durationMs > 0 ? Math.min(ms, durationMs) : ms);
    if (seekHandler) seekHandler(t);
    else timeMs = snapToFrame(t, fps);
  }
  /** Une image ≈ n × durée : en lecture, on vise un quart d'image APRÈS le début de l'image voulue (la vidéo affiche l'image courante). */
  function step(frames: number) {
    pauseVideo();
    const target = stepFrames(timeMs, frames, fps, durationMs);
    goTo(seekHandler ? target + frameDurationMs(fps) / 4 : target);
  }
  function jump(deltaMs: number) {
    pauseVideo();
    goTo(jumpBy(timeMs, deltaMs, durationMs));
  }

  // ── Édition ────────────────────────────────────────────────────────────────
  let selected = $state(-1);
  let flash = $state<string | null>(null);
  let flashTimer: ReturnType<typeof setTimeout> | undefined;

  /** Refus signalé dans la fenêtre ET dans le journal (comme l'onglet « Chapitre »). */
  function refuse(message: string) {
    flash = message;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => (flash = null), FLASH_MS);
    encoder.log(message, "warn");
  }

  const write = (next: Parameters<typeof encoder.setFileChapters>[1]) => {
    if (file) encoder.setFileChapters(file.path, next);
  };

  /** Ajoute un chapitre à `secs` ; renvoie son index, ou -1 (refus signalé). */
  function insertAt(secs: number, title: string): number {
    if (!file || !editable) return -1;
    const next = addChapter(rows, secs, title, file.duration_secs);
    if (!next) {
      refuse(`Chapitre non ajouté : aucun début libre à ${formatTimecodeMs(secs)} (hors du fichier, déjà pris, ou plafond atteint)`);
      return -1;
    }
    write(next);
    flash = null;
    selected = chapterIndexAt(next, secs);
    return selected;
  }

  /** Titres affichés, pour ouvrir la saisie de celui qu'on vient de créer (« Marquer et nommer »). */
  const titleEdits: Record<number, ChapterTitleEdit | null> = {};
  async function editTitle(i: number) {
    await tick();
    void titleEdits[i]?.start();
  }

  /** `name` : ouvre aussitôt la saisie du titre (Maj + M) ; sans, M reste utilisable en rafale pendant la lecture. */
  function markHere(name = false) {
    const i = insertAt(timeMs / 1000, "");
    if (name && i >= 0) void editTitle(i);
  }

  /** Coupe le chapitre en cours en deux à l'image affichée ; la seconde moitié reprend son titre. */
  function splitHere() {
    const current = rows[currentIndex];
    if (current) insertAt(timeMs / 1000, current.title);
  }

  // Formulaire d'ajout : début saisi (vide = image affichée) + titre facultatif.
  let newStart = $state("");
  let newTitle = $state("");

  function addManual() {
    const text = newStart.trim();
    const secs = text === "" ? timeMs / 1000 : parseTimecode(text);
    if (secs === null) {
      refuse(`Timecode illisible : « ${text} » (format attendu : 1:02:03 ou 1:02:03.250)`);
      return;
    }
    if (insertAt(secs, newTitle) < 0) return;
    newStart = "";
    newTitle = "";
    goTo(secs * 1000);
  }

  // Décalage global (source avec une intro en plus ou en moins).
  let shiftText = $state("");

  function shiftAll() {
    if (!file || !editable) return;
    const text = shiftText.trim();
    if (text === "") return;
    const delta = parseSignedTimecode(text);
    if (delta === null) {
      refuse(`Décalage illisible : « ${text} » (exemples : +2.5, -1:30, +0:01:02.250)`);
      return;
    }
    if (Math.abs(delta) < 0.001) {
      shiftText = "";
      return;
    }
    const next = shiftAllChapters(rows, delta, file.duration_secs);
    if (!next) {
      refuse(`Décalage ${delta < 0 ? "−" : "+"}${formatTimecodeMs(Math.abs(delta))} refusé : au moins un chapitre sortirait du fichier (avant 0:00 ou après la fin)`);
      return;
    }
    write(next);
    flash = null;
    shiftText = "";
  }

  /** Ramène le début du chapitre `i` à `secs`. */
  function shift(i: number, secs: number) {
    if (!file || !editable) return;
    const next = shiftChapterStart(rows, i, secs, file.duration_secs);
    if (!next) {
      refuse(`Chapitre ${i + 1} : début ${formatTimecodeMs(secs)} refusé (il doit rester entre les chapitres voisins et dans la durée du fichier)`);
      return;
    }
    write(next);
    flash = null;
    selected = i;
  }

  function remove(i: number) {
    if (!file || !editable) return;
    write(removeChapter(rows, i, file.duration_secs));
    selected = -1;
  }

  function select(i: number) {
    selected = i;
    if (rows[i]) goTo(rows[i].start_secs * 1000);
  }

  const badTimecode = (text: string) =>
    encoder.log(`Timecode illisible : « ${text} » (format attendu : 1:02:03 ou 1:02:03.250)`, "warn");

  const currentIndex = $derived(chapterIndexAt(rows, timeMs / 1000));
  /** Tolérance d'une image : l'image affichée peut tomber un peu avant / après le début exact du chapitre rejoint. */
  const navTolSecs = $derived(frameDurationMs(fps) / 1000);
  const prevChapter = $derived(previousChapterIndex(rows, timeMs / 1000, navTolSecs));
  const nextChapter = $derived(nextChapterIndex(rows, timeMs / 1000, navTolSecs));
  const canUndo = $derived(encoder.undoLabel === UNDO_LABEL);

  // ── Raccourcis (actifs seulement quand le focus est dans la fenêtre) ────────
  function onKeydown(e: KeyboardEvent) {
    if (!(e.target as Element | null)?.closest?.(".chapter-modal")) return;
    if (e.ctrlKey || e.metaKey || e.altKey || isEditableTarget(e.target)) return;
    let run: (() => void) | null = null;
    switch (e.key) {
      case " ":
        // Espace sur un bouton : l'activation native du bouton prime.
        if ((e.target as HTMLElement | null)?.closest?.("button")) return;
        run = togglePlay;
        break;
      case "ArrowLeft": run = e.shiftKey ? () => jump(-BIG_STEP_MS) : () => step(-1); break;
      case "ArrowRight": run = e.shiftKey ? () => jump(BIG_STEP_MS) : () => step(1); break;
      case "PageUp": if (prevChapter >= 0) run = () => select(prevChapter); else return; break;
      case "PageDown": if (nextChapter >= 0) run = () => select(nextChapter); else return; break;
      case "m":
      case "M":
        if (e.repeat) return;
        run = e.shiftKey ? () => markHere(true) : () => markHere();
        break;
      case "s":
      case "S":
        if (e.repeat || e.shiftKey) return;
        run = splitHere;
        break;
      default: return;
    }
    e.preventDefault();
    e.stopImmediatePropagation(); // ni Pause/Reprise de l'encodage, ni raccourcis de l'application
    run();
  }

  onMount(() => {
    window.addEventListener("keydown", onKeydown, true);
    return () => window.removeEventListener("keydown", onKeydown, true);
  });
</script>

<Modal title="Éditer les chapitres" subtitle={file?.filename ?? ""} icon={Bookmark} width={1000} modeless class="chapter-modal" {onclose}>
  <div class="body">
    {#if file && !editable}
      <Note>{lockedNote(file.status) ?? "Chapitres en lecture seule : le fichier n'est pas à l'état « prêt »."}</Note>
    {/if}
    {#if !chaptersKept}
      <Note tone="warn">Les chapitres seront supprimés de la sortie : l'édition est ignorée.</Note>
    {/if}
    {#if flash}
      <Note tone="warn">{flash}</Note>
    {/if}

    <div class="cols">
      <div class="col">
        {#if frameMode}
          <ChapterFrame {path} {timeMs} {fps} />
        {:else if video.status === "error"}
          <Note tone="warn">{video.error}</Note>
        {:else if video.status === "ready" && video.src}
          <VideoPlayer {host} {video} {path} audioPicker={false} />
        {:else}
          <p class="state" role="status"><Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} /> Analyse du fichier…</p>
        {/if}
        {#if video.notice}<Note tone="info">{video.notice}</Note>{/if}

        <div class="bar">
          <Button size="sm" variant="secondary" disabled={prevChapter < 0} aria-label="Chapitre précédent" title="Chapitre précédent (Page préc.)" onclick={() => select(prevChapter)}><ArrowLeftToLine class="ico" /></Button>
          <Button size="sm" variant="secondary" aria-label="Reculer de 5 secondes" title="−5 s (Maj + ←)" onclick={() => jump(-BIG_STEP_MS)}><ChevronsLeft class="ico" /></Button>
          <Button size="sm" variant="secondary" aria-label="Image précédente" title="Image précédente (←)" onclick={() => step(-1)}><StepBack class="ico" /></Button>
          <Button size="sm" variant="secondary" aria-label="Image suivante" title="Image suivante (→)" onclick={() => step(1)}><StepForward class="ico" /></Button>
          <Button size="sm" variant="secondary" aria-label="Avancer de 5 secondes" title="+5 s (Maj + →)" onclick={() => jump(BIG_STEP_MS)}><ChevronsRight class="ico" /></Button>
          <Button size="sm" variant="secondary" disabled={nextChapter < 0} aria-label="Chapitre suivant" title="Chapitre suivant (Page suiv.)" onclick={() => select(nextChapter)}><ArrowRightToLine class="ico" /></Button>
          <span class="time" aria-label="Position">{formatTimecodeMs(timeMs / 1000)}{#if currentIndex >= 0} · Chapitre {currentIndex + 1}{/if}</span>
          <Button size="sm" variant="secondary" disabled={!editable || currentIndex < 0} onclick={splitHere} title="Couper le chapitre en cours en deux à l'image affichée (S)">
            <Scissors class="ico" /> Scinder ici
          </Button>
          <Button size="sm" variant="primary" disabled={!editable} onclick={() => markHere()} title="Ajouter un chapitre à l'image affichée (M) · Maj + M : et le nommer">
            <BookmarkPlus class="ico" /> Marquer ici
          </Button>
        </div>

        <ChapterTimeline
          chapters={rows}
          {durationMs}
          {timeMs}
          {selected}
          {editable}
          onseek={goTo}
          onselect={select}
          onmove={(i, ms) => shift(i, snapToFrame(ms, fps) / 1000)}
        />
      </div>

      <div class="col">
        {#if rows.length === 0}
          <p class="empty">Aucun chapitre : place-toi sur une image et « Marquer ici », ou saisis un début ci-dessous.</p>
        {:else}
          <ol class="list">
            {#each rows as c, i (i)}
              <li class="crow" data-current={i === currentIndex} data-selected={i === selected}>
                <span class="num">{String(i + 1).padStart(2, "0")}</span>
                <ChapterTimeEdit secs={c.start_secs} {editable} oninvalid={badTimecode} onsave={(t) => shift(i, t)} />
                <span class="ttl">
                  <ChapterTitleEdit bind:this={titleEdits[i]} title={c.title} placeholder={chapterLabel("", i)} {editable} onsave={(t) => write(renameChapter(rows, i, t))} />
                </span>
                <span class="acts">
                  <Button size="sm" variant="ghost" aria-label="Aller au chapitre {i + 1}" title="Afficher l'image de début de ce chapitre" onclick={() => select(i)}><Crosshair class="ico" /></Button>
                  {#if editable}
                    <Button size="sm" variant="ghost" aria-label="Caler le chapitre {i + 1} sur l'image affichée" title="Caler le début de ce chapitre sur l'image affichée" onclick={() => shift(i, timeMs / 1000)}><MapPin class="ico" /></Button>
                    <Button size="sm" variant="ghost" aria-label="Supprimer le chapitre {i + 1}" title="Supprimer ce chapitre (le précédent absorbe sa durée)" onclick={() => remove(i)}><Trash2 class="ico" /></Button>
                  {/if}
                </span>
              </li>
            {/each}
          </ol>
        {/if}
        {#if editable}
          <div class="tools">
            <div class="addrow">
              <input
                type="text"
                class="add-input add-time"
                bind:value={newStart}
                placeholder={formatTimecodeMs(timeMs / 1000)}
                inputmode="decimal"
                spellcheck="false"
                aria-label="Début du nouveau chapitre (h:mm:ss) — vide : image affichée"
                title="Début du nouveau chapitre (1:02:03 ou 1:02:03.250). Vide : l'image affichée."
                onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); addManual(); } }}
              />
              <input
                type="text"
                class="add-input add-title"
                bind:value={newTitle}
                placeholder="Titre (facultatif)"
                spellcheck="false"
                aria-label="Titre du nouveau chapitre"
                onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); addManual(); } }}
              />
              <Button size="sm" variant="secondary" onclick={addManual} title="Ajouter un chapitre à ce début (à l'image affichée si vide)">
                <Plus class="ico" /> Ajouter
              </Button>
            </div>
            {#if rows.length > 0}
              <div class="addrow">
                <input
                  type="text"
                  class="add-input add-shift"
                  bind:value={shiftText}
                  placeholder="± secondes (+2.5)"
                  inputmode="decimal"
                  spellcheck="false"
                  aria-label="Décalage de tous les chapitres, en secondes (ex. +2.5 ou -1:30)"
                  title="Décale le début de TOUS les chapitres (+2.5 = plus tard, -1:30 = plus tôt). Refusé si un chapitre sortirait du fichier."
                  onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); shiftAll(); } }}
                />
                <Button size="sm" variant="secondary" disabled={shiftText.trim() === ""} onclick={shiftAll} title="Décaler le début de tous les chapitres">
                  Décaler tous les chapitres
                </Button>
              </div>
            {/if}
          </div>
        {/if}
        <p class="hint">Espace lecture · ← → une image · Maj + ← → 5 s · Page préc. / suiv. chapitre · M marquer ici (Maj + M : et nommer) · S scinder ici. Glisse un repère de la frise pour déplacer un chapitre.</p>
      </div>
    </div>
  </div>

  {#snippet footer()}
    <Button size="sm" variant="ghost" disabled={!canUndo} onclick={() => encoder.undo()} title="Annuler la dernière modification des chapitres (Ctrl+Z)">
      <Undo2 class="ico" /> Annuler la modification
    </Button>
    <Button size="sm" variant="primary" onclick={onclose}>Fermer</Button>
  {/snippet}
</Modal>

<style>
  /* Même gabarit que la fenêtre de calage : une colonne en dessous de 860 px de contenu, deux au-dessus (image + frise / liste). */
  .body { container: chapters / inline-size; display: flex; flex-direction: column; gap: var(--sp-5); }
  .cols { display: flex; flex-direction: column; gap: var(--sp-5); }
  .col { display: flex; flex-direction: column; gap: var(--sp-3); min-width: 0; }
  @container chapters (min-width: 860px) {
    .cols { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); align-items: start; gap: var(--sp-6); }
  }
  .state { margin: 0; display: flex; align-items: center; gap: var(--sp-2, 8px); font-size: var(--fs-sm); color: var(--color-subtext); }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2, 8px); }
  .time { flex: 1; min-width: 0; font-size: var(--fs-sm); font-variant-numeric: tabular-nums; color: var(--color-text); }
  .empty { margin: 0; padding: var(--sp-5) 0; font-size: var(--fs-sm); color: var(--color-subtext); }
  .hint { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .list { list-style: none; margin: 0; padding: 0; max-height: clamp(220px, 46vh, 420px); overflow-y: auto; border: 1px solid var(--color-border); border-radius: var(--r-ctl); }
  .crow { display: flex; align-items: center; gap: var(--sp-2, 8px); padding: var(--sp-2, 8px) var(--sp-3, 12px); border-bottom: 1px solid var(--row-line); border-left: 2px solid transparent; font-size: var(--fs-sm); }
  .crow:last-child { border-bottom: none; }
  .crow[data-current="true"] { background: var(--color-layer-2); }
  .crow[data-selected="true"] { border-left-color: var(--color-accent); }
  .num { flex: none; width: 1.5rem; text-align: right; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .ttl { display: flex; flex: 1; min-width: 0; }
  .tools { display: flex; flex-direction: column; gap: var(--sp-2, 8px); }
  .addrow { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-2, 8px); }
  .add-input {
    box-sizing: border-box; min-width: 0; padding: 4px 8px; font: inherit; font-size: var(--fs-sm); line-height: 1.4;
    color: var(--color-text); background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--r-ctl);
  }
  .add-input:focus-visible { outline: none; border-color: var(--color-accent); box-shadow: var(--shadow-focus); }
  .add-time { flex: none; width: 112px; font-variant-numeric: tabular-nums; }
  .add-shift { flex: none; width: 150px; font-variant-numeric: tabular-nums; }
  .add-title { flex: 1; min-width: 120px; }
  .acts { display: flex; flex: none; align-items: center; }
</style>
