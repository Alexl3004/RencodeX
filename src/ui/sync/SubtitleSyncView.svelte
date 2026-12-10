<!--
  SubtitleSyncView — caler un sous-titre téléchargé (OpenSubtitles) ou choisi sur le disque, avant de l'ajouter au fichier.
  Affiché EN PLACE dans la colonne centrale (SyncShell, direction Studio). Logique inchangée :
  - « Ajouter au fichier » réutilise le flux existant (`filesStore.addExternalSub`) avec le SRT en cache et le décalage en
    `offset_ms` ; une échelle (deux points, cadence) n'y est pas exprimable → « Enregistrer » la prend en charge.
  - Échelle ou répliques modifiées (liste des répliques, frise, nettoyage) : le SRT en cache ne les contient pas ; « Ajouter au
    fichier » enregistre d'abord le SRT corrigé (destination choisie) puis ajoute CE fichier, sans décalage.
  - « Enregistrer » écrit le SRT calé (`sync.saveToDisk`) à côté de la vidéo, dans le dossier de sortie ou un dossier choisi.
  - La vidéo (direct, sinon proxy ffmpeg progressif) se prépare dès l'ouverture, en parallèle du téléchargement du SRT.
  - ← File d'attente / Échap reviennent à la file sans rien perdre (`syncSessions`) ; « Annuler » abandonne le calage.
  - Raccourcis : ceux du calage des sous-titres (dont Ctrl+S, Ctrl+Entrée), actifs seulement quand le focus est dans le calage.
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { Button, Flyout, MenuItem, Note } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { Captions, ChevronDown, Plus } from "@lucide/svelte";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { settingsConfig } from "#lib/stores/app/settingsConfig.svelte";
  import { revealPath } from "#lib/revealPath";
  import { eventKey, shortcutsStore, bindingEquals, SUBTITLE_MODAL_GROUP, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { isEditableTarget, viewKeyTarget } from "#lib/ui/focusZones";
  import { playerVolume, VOLUME_STEP } from "#lib/stores/app/playerVolume.svelte";
  import { appLangFromOpenSubtitles, buildSaveOptions } from "#lib/subtitles/syncModel";
  import { fileNameOf } from "#lib/subtitles/saveModel";
  import { defaultSubTitle, guessSubFile } from "#lib/stores/files/externalSub";
  import { describeDelay } from "#lib/audio/audioSyncModel";
  import type { AppFile } from "#lib/stores/types";
  import type { SubtitleSearchResult } from "#lib/subtitles/searchModel";
  import { dropSession, getSession, sessionKey } from "#lib/subtitles/syncSessions.svelte";
  import { useStage } from "#lib/sync/studioStage.svelte";
  import SyncShell from "./SyncShell.svelte";
  import StudioPlayer from "./StudioPlayer.svelte";
  import CueMenuItems from "./CueMenuItems.svelte";
  import type { TimelineTarget } from "#lib/sync/timelineModel";
  import DelayBar from "./DelayBar.svelte";
  import SubtitleMethods from "./SubtitleMethods.svelte";
  import SubtitleFileForm from "./SubtitleFileForm.svelte";
  import CueList from "./CueList.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { audioOptionsFromStreams } from "#lib/inspector/playerTracks";
  import { langName } from "#lib/stores/naming";
  import { rememberListenTrack } from "#lib/sync/listenTrack";

  interface Props {
    file: AppFile;
    /** Résultat OpenSubtitles ; `null` = sous-titre local choisi sur le disque (« Ajouter un sous-titre »). */
    result: SubtitleSearchResult | null;
    /** Chemin du SRT déjà téléchargé (cache disque), ou du fichier local choisi. */
    srtPath: string | null;
    onclose: () => void;
  }
  let { file, result, srtPath, onclose }: Props = $props();

  // Session conservée entre deux ouvertures (clé : vidéo + résultat). Le store vidéo, lui, est propre à l'ouverture.
  const key = untrack(() => sessionKey(file.path, result ? result.file_id : `local:${srtPath ?? ""}`));
  const session = untrack(() =>
    getSession(key, () => {
      const guess = !result && srtPath ? guessSubFile(srtPath) : null;
      const lang = (result ? appLangFromOpenSubtitles(result.language) : guess?.lang) ?? "fre";
      const forced = result ? result.foreign_parts_only : (guess?.forced ?? false);
      const sdh = result ? result.hearing_impaired : (guess?.sdh ?? false);
      return { lang, forced, sdh, title: defaultSubTitle(lang, { forced, sdh }), outputPath: "next-to-video", customDir: "" };
    }),
  );
  const sync = session.sync;
  const form = session.form;
  const stage = useStage();
  const video = stage.video;
  const sourceLabel = untrack(() => (result ? `OpenSubtitles · ${result.release || result.file_name || "sous-titre"}` : `Fichier local · ${(srtPath ?? "").split(/[\\/]/).pop() ?? ""}`));

  const alreadyAdded = $derived(!!sync.srtPath && file.external_subs?.some((s) => s.path === sync.srtPath));
  /** Échelle ou répliques modifiées : l'ajout passe par un SRT corrigé enregistré sur le disque. */
  const needsFile = $derived(sync.status === "ready" && (sync.scale !== 1 || sync.edited));
  const canAddNow = $derived(!alreadyAdded && (needsFile || sync.canAdd));
  const addBlockedReason = $derived.by(() => {
    if (alreadyAdded) return "Ce sous-titre est déjà ajouté à cette vidéo.";
    if (sync.status === "ready" && !needsFile && !sync.canAdd) return "Décalage hors plage : ±10 minutes au maximum.";
    return null;
  });
  let adding = $state(false);
  let addOpen = $state(false);

  // Piste audio entendue pendant le calage (écoute seulement : la piste n'est pas modifiée), mémorisée par fichier.
  const audioOptions = untrack(() => audioOptionsFromStreams(file.streams, langName));
  // Piste écoutée : celle de la scène (commune au calage audio), changée ici par le choix de la barre de décalage.
  const listenRank = $derived(stage.listenRank);
  async function pickAudio(rank: number) {
    stage.listenRank = rank;
    rememberListenTrack(file.path, rank);
  }

  onMount(() => {
    // Session rouverte : le sous-titre est déjà chargé et calé, on ne le relit pas (un chargement interrompu reprend).
    if (sync.status !== "ready") void sync.open({ videoPath: file.path, fileId: result?.file_id ?? 0, knownPath: srtPath });
  });
  onDestroy(() => {
    session.resumeMs = sync.currentTimeMs > 0 ? sync.currentTimeMs : null;
    sync.close(); // débranche la lecture ; l'état (calage, position…) est conservé
  });

  let offsetMessage = $state<string | null>(null);
  function setOffset(ms: number) { offsetMessage = sync.setOffset(ms); }

  async function confirmDiscard(): Promise<boolean> {
    const text = "Abandonner les modifications ? Le calage en cours sera perdu.";
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(text, { title: "Caler le sous-titre", kind: "warning" });
    } catch {
      return window.confirm(text);
    }
  }
  async function cancel() {
    if (sync.dirty && !(await confirmDiscard())) return;
    dropSession(key);
    onclose();
  }

  async function add() {
    if (!canAddNow || adding) return;
    let entry: { path: string; codec: "ass" | "subrip"; offset_ms: number };
    if (needsFile) {
      adding = true;
      try {
        const options = buildSaveOptions({ lang: form.lang, title: form.title, forced: form.forced, sdh: form.sdh, outputPath: form.outputPath, customDir: form.customDir });
        const r = await sync.saveToDisk(options, { outputDir, outputName: file.output_name, confirmReplace });
        if (!r.ok) { notice.show(`Ajout impossible : ${r.error}`, { ms: 8000 }); return; }
        entry = { path: r.path, codec: /\.ass$/i.test(r.path) ? "ass" : "subrip", offset_ms: 0 };
      } finally {
        adding = false;
      }
    } else {
      if (!sync.srtPath) return;
      entry = { path: sync.srtPath, codec: /\.(ass|ssa)$/i.test(sync.srtPath) ? "ass" : "subrip", offset_ms: sync.offsetMs };
    }
    filesStore.addExternalSub(file.path, { ...entry, language: form.lang, title: form.title.trim() });
    const current = filesStore.subSelFor(file);
    if (!current.has(form.lang)) filesStore.setFileLangSel(file.path, null, new Set([...current, form.lang]));
    dropSession(key); // consommé : le sous-titre est désormais une piste externe du fichier
    onclose();
  }

  // ── Enregistrement disque ──────────────────────────────────────────────────────────────────────────
  const outputDir = $derived((settingsConfig.form.default_output_dir ?? "").trim());
  async function pickDir(): Promise<boolean> {
    try {
      const dir = await invoke<string | null>("choose_subtitle_dir");
      if (!dir) return false;
      form.customDir = dir;
      return true;
    } catch (e) {
      notice.show(`Dossier inaccessible : ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }
  async function confirmReplace(name: string): Promise<boolean> {
    const text = `Le fichier ${name} existe déjà. Remplacer ?`;
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(text, { title: "Enregistrer le sous-titre", kind: "warning", okLabel: "Remplacer", cancelLabel: "Garder les deux" });
    } catch {
      return window.confirm(text);
    }
  }
  async function save() {
    if (sync.status !== "ready" || sync.saveState.state === "saving") return;
    const options = buildSaveOptions({ lang: form.lang, title: form.title, forced: form.forced, sdh: form.sdh, outputPath: form.outputPath, customDir: form.customDir });
    const r = await sync.saveToDisk(options, { outputDir, outputName: file.output_name, confirmReplace });
    if (r.ok) {
      notice.show(`Sous-titre enregistré : ${fileNameOf(r.path)}`, { action: { label: "Afficher dans l'Explorateur", run: () => void revealPath(r.path) } });
    } else {
      notice.show(`Enregistrement impossible : ${r.error}`, { ms: 8000 });
    }
  }

  // ── Raccourcis du calage (actifs tant qu'il est affiché) ──────────────────────────────────────────
  function toggleVideo() {
    const el = document.querySelector<HTMLVideoElement>(".studio-frame video");
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  }
  const ACTIONS: Partial<Record<ShortcutId, () => void>> = {
    "sub-play-pause": toggleVideo,
    "sub-back-5s": () => sync.stepTime(-5000),
    "sub-forward-5s": () => sync.stepTime(5000),
    "sub-volume-up": () => playerVolume.step(VOLUME_STEP),
    "sub-volume-down": () => playerVolume.step(-VOLUME_STEP),
    "sub-mute": () => playerVolume.toggleMute(),
    "sub-seek-start": () => sync.stepTime(-sync.currentTimeMs),
    "sub-seek-end": () => sync.stepTime(endMs() - sync.currentTimeMs),
    "sub-offset-minus-100": () => setOffset(sync.offsetMs - 100),
    "sub-offset-plus-100": () => setOffset(sync.offsetMs + 100),
    "sub-offset-minus-1s": () => setOffset(sync.offsetMs - 1000),
    "sub-offset-plus-1s": () => setOffset(sync.offsetMs + 1000),
    "sub-save": () => void save(),
    "sub-add": () => void add(),
    "sub-undo": () => sync.undo(),
    "sub-redo": () => sync.redo(),
  };
  const SHORTCUT_IDS: ShortcutId[] = ["sub-play-pause", "sub-back-5s", "sub-forward-5s", "sub-volume-up", "sub-volume-down", "sub-mute", "sub-seek-start", "sub-seek-end", "sub-offset-minus-100", "sub-offset-plus-100", "sub-offset-minus-1s", "sub-offset-plus-1s", "sub-save", "sub-add", "sub-undo", "sub-redo"];

  const endMs = () => Math.max(0, Math.round(file.duration_secs * 1000) - 2000);

  function onKeydown(e: KeyboardEvent) {
    if (e.repeat && (e.key === "s" || e.key === "Enter")) return;
    if (shortcutsStore.capturing) return;
    // Les raccourcis (Espace, Ctrl+Entrée…) ne valent que dans le calage, jamais pour le reste de l'app.
    // Calage ouvert : le clavier est pour lui même si le focus est resté sur la liste ou l'inspecteur (hors saisie).
    const zone = viewKeyTarget(e.target, document.querySelector(".studio-frame"));
    if (!zone.owns) return;
    // Studio sans onglets : seul l’outil qui a la main traite le clavier (sauf ses touches rapides).
    if (!stage.ownsKey("subtitle", e.key)) return;
    const pressed = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey, key: eventKey(e) };
    const hit = shortcutsStore.shortcuts.find((sc) => sc.group === SUBTITLE_MODAL_GROUP && bindingEquals(sc.binding, pressed));
    if (!hit) return;
    const typing = isEditableTarget(e.target);
    if (typing && !pressed.ctrl) return;
    if (typing && (hit.id === "sub-undo" || hit.id === "sub-redo")) return; // annulation native du champ
    if (typing && (pressed.key === "ArrowLeft" || pressed.key === "ArrowRight")) return;
    if ((e.target as HTMLElement | null)?.closest?.("[role='slider'], [role='listbox']") && (pressed.key === "ArrowLeft" || pressed.key === "ArrowRight")) return;
    if (zone.inside && !pressed.ctrl && (e.target as HTMLElement | null)?.closest?.("button, [role='tab'], [role='switch']") && pressed.key === " ") return;
    const run = ACTIONS[hit.id];
    if (!run) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // ni Pause/Reprise de l'encodage, ni Lancer l'encodage
    if (!zone.inside) document.querySelector<HTMLElement>(".studio-frame")?.focus({ preventScroll: true });
    run();
  }
  onMount(() => {
    window.addEventListener("keydown", onKeydown, true);
    return () => window.removeEventListener("keydown", onKeydown, true);
  });

  const ready = $derived(sync.status === "ready");
  const firstCueMs = $derived(sync.originalTrack.cues[0]?.startMs ?? 0);

  // ── Studio sans onglets : l'aperçu calé (sous-titre téléchargé ou local) tient la rangée Sous-titres ──
  // Il ne s'écrit pas par « Appliquer » : on l'ajoute au fichier (« Ajouter au fichier », barre de tête).
  stage.register(() => ({
    id: "subtitle",
    label: "Sous-titre à ajouter",
    side,
    controls: ready ? delayBar : undefined,
    extra: addAction,
    host: sync,
    help: SHORTCUT_IDS,
    dirty: false,
    discard: () => dropSession(key),
    player: {
      resumeMs: session.resumeMs,
      startAtMs: firstCueMs > 0 ? Math.max(0, firstCueMs - 500) : null,
      overlay: ready ? sync.currentTrack : null,
      display: sync.display,
      // Rien à signaler : pas de pastille, comme la vue audio.
      badge: ready ? [sync.edited && "Modifié", sync.scale !== 1 ? `Échelle ${sync.scale.toFixed(4)} · ${describeDelay(sync.offsetMs)}` : sync.offsetMs !== 0 && `Décalé · ${describeDelay(sync.offsetMs)}`].filter(Boolean).join(" · ") : "",
      before: ready ? sync.originalTrack.cues : null,
      after: ready ? sync.currentTrack.cues : null,
      selected: sync.selectedCueIndex,
      onpick: (i) => { sync.selectCue(i); sync.setTimeMs(sync.currentTrack.cues[i].startMs); },
      onretime: ready ? (i, s, e) => void sync.setCueTimes(i, s, e) : undefined,
      contextItems: ready ? cueCtx : undefined,
    },
  }));
</script>


  {#snippet addAction()}
    <Flyout label="Ajouter au fichier" bind:open={addOpen} variant="primary" placement="bottom-end" width={380} disabled={!ready} title={addBlockedReason ?? "Vérifier la langue, le titre et la destination, puis ajouter (Ctrl+Entrée ajoute directement)"}>
      {#snippet trigger()}Ajouter au fichier<ChevronDown class="ico" aria-hidden="true" />{/snippet}
      <SubtitleFileForm bind:lang={form.lang} bind:title={form.title} bind:forced={form.forced} bind:sdh={form.sdh} bind:outputPath={form.outputPath} customDir={form.customDir} {outputDir} onpickdir={pickDir} />
      {#if addBlockedReason}<Note tone="warn">{addBlockedReason}</Note>
      {:else if needsFile}<Note tone="info">Échelle, répliques ou style modifiés : le sous-titre corrigé ({sync.styled ? ".ass" : ".srt"}) est d'abord enregistré à cette destination, puis ajouté.</Note>{/if}
      <div class="add-foot">
        <Button size="sm" variant="secondary" busy={sync.saveState.state === "saving"} onclick={() => void save()} title="Enregistrer le sous-titre calé sans l'ajouter (Ctrl+S)">Enregistrer seulement</Button>
        <Button size="sm" variant="primary" disabled={!canAddNow} busy={adding} onclick={() => { addOpen = false; void add(); }} title={addBlockedReason ?? "Ajouter au fichier (Ctrl+Entrée)"}>Ajouter</Button>
      </div>
    </Flyout>
  {/snippet}

  {#snippet side()}
    {#if sync.status === "loading" || sync.status === "idle"}
      <p class="state" role="status"><Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} /> Chargement du sous-titre…</p>
    {:else if sync.status === "error"}
      <div class="state"><Note tone="warn">{sync.error}</Note></div>
    {:else}
      {#if !sync.utf8}
        <div class="state"><Note tone="warn">Le fichier n'est pas en UTF-8 : FFmpeg lit les sous-titres en UTF-8, les accents risquent d'être abîmés dans la sortie.</Note></div>
      {/if}
      <CueList {sync} mp4={encoder.container === "mp4"} />
      <section class="calage" aria-label="Caler sur la parole">
        <h3>Caler sur la parole</h3>
        <p>Sélectionnez une réplique, placez la lecture où elle est dite, puis :</p>
        <div class="calage-row">
          <SubtitleMethods {sync} />
        </div>
      </section>
    {/if}
  {/snippet}

{#snippet cueCtx(t: TimelineTarget, act: (fn: () => void) => void)}
  {#if t.kind === "cue"}
    <CueMenuItems {sync} index={t.index} run={(fn) => act(() => { sync.selectCue(t.index); const m = fn(t.index); if (m) notice.show(m); })} />
  {:else if t.kind === "empty"}
    <MenuItem onclick={() => act(() => { sync.setTimeMs(t.ms); const m = sync.insertCueAtPlayhead(); if (m) notice.show(m); })}>
      <Plus class="ico-sm shrink-0" /> Nouvelle réplique ici
    </MenuItem>
  {/if}
{/snippet}

{#snippet delayBar()}
  <DelayBar kind="subtitle" delayMs={sync.offsetMs} initialMs={0} onchange={setOffset} message={offsetMessage} {audioOptions} audio={listenRank} onaudio={(r) => void pickAudio(r)}>
  </DelayBar>
{/snippet}

<style>
  /* Maquette L3-07 : « Caler sur la parole » sous la liste des répliques. */
  .calage { flex: none; display: flex; flex-direction: column; gap: var(--sp-3); padding: var(--sp-5) var(--sp-5) var(--sp-6); border-top: 1px solid var(--color-border); }
  .calage h3 { margin: 0; font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .calage p { margin: 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .calage-row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--sp-3); }
  .add-foot { display: flex; justify-content: flex-end; gap: var(--sp-3); padding-top: var(--sp-4); border-top: 1px solid var(--color-border); }
  .state { display: flex; align-items: center; gap: var(--sp-3); margin: 0; padding: var(--sp-4) var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); border-bottom: 1px solid var(--color-border); }
</style>
