<!--
  SubtitleSyncView — caler un sous-titre téléchargé (OpenSubtitles) ou choisi sur le disque, avant de l'ajouter au fichier.
  Affiché EN PLACE dans la colonne centrale (SyncShell, direction Studio). Logique inchangée :
  - « Ajouter au fichier » réutilise le flux existant (`filesStore.addExternalSub`) avec le SRT en cache et le décalage en
    `offset_ms` ; une échelle (deux points, cadence) n'y est pas exprimable → « Enregistrer » la prend en charge.
  - Échelle ou répliques modifiées (CueEditor, frise, CleanupTools) : le SRT en cache ne les contient pas ; « Ajouter au
    fichier » enregistre d'abord le SRT corrigé (destination choisie) puis ajoute CE fichier, sans décalage.
  - « Enregistrer » écrit le SRT calé (`sync.saveToDisk`) à côté de la vidéo, dans le dossier de sortie ou un dossier choisi.
  - La vidéo (direct, sinon proxy ffmpeg progressif) se prépare dès l'ouverture, en parallèle du téléchargement du SRT.
  - ← File d'attente / Échap reviennent à la file sans rien perdre (`syncSessions`) ; « Annuler » abandonne le calage.
  - Raccourcis : ceux du calage des sous-titres (dont Ctrl+S, Ctrl+Entrée), actifs seulement quand le focus est dans le calage.
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { Button, Note } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { Captions } from "@lucide/svelte";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { settingsConfig } from "#lib/stores/app/settingsConfig.svelte";
  import { revealPath } from "#lib/revealPath";
  import { eventKey, shortcutsStore, bindingEquals, SUBTITLE_MODAL_GROUP, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import { appLangFromOpenSubtitles, buildSaveOptions } from "#lib/subtitles/syncModel";
  import { fileNameOf } from "#lib/subtitles/saveModel";
  import { defaultSubTitle, guessSubFile } from "#lib/stores/files/externalSub";
  import { describeDelay } from "#lib/audio/audioSyncModel";
  import type { AppFile } from "#lib/stores/types";
  import type { SubtitleSearchResult } from "#lib/subtitles/searchModel";
  import { dropSession, getSession, sessionKey } from "#lib/subtitles/syncSessions.svelte";
  import { createVideoStore, webViewCanPlay } from "#lib/subtitles/videoStore.svelte";
  import SyncShell from "./SyncShell.svelte";
  import SyncSection from "./SyncSection.svelte";
  import StudioPlayer from "./StudioPlayer.svelte";
  import DelayControl from "./DelayControl.svelte";
  import SubtitleTools from "./SubtitleTools.svelte";
  import SubtitleFileForm from "./SubtitleFileForm.svelte";
  import CueBrowser from "./CueBrowser.svelte";
  import CueEditor from "./CueEditor.svelte";
  import CleanupTools from "./CleanupTools.svelte";
  import StyleEditor from "./StyleEditor.svelte";
  import { encoder } from "#lib/stores/encoder.svelte";
  import PreviewDisplay from "./PreviewDisplay.svelte";
  import SyncShortcuts from "./SyncShortcuts.svelte";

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
  const video = createVideoStore();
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

  onMount(() => {
    // Session rouverte : le sous-titre est déjà chargé et calé, on ne le relit pas (un chargement interrompu reprend).
    if (sync.status !== "ready") void sync.open({ videoPath: file.path, fileId: result?.file_id ?? 0, knownPath: srtPath });
    void video.open(file.path, webViewCanPlay);
  });
  onDestroy(() => {
    session.resumeMs = sync.currentTimeMs > 0 ? sync.currentTimeMs : null;
    sync.close(); // débranche la lecture ; l'état (calage, position…) est conservé
    void video.close();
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
    const current = filesStore.fileSelSubs.get(file.path) ?? filesStore.selSubs;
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
    const el = document.querySelector<HTMLVideoElement>(".sub-sync-view video");
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  }
  const ACTIONS: Partial<Record<ShortcutId, () => void>> = {
    "sub-play-pause": toggleVideo,
    "sub-back-5s": () => sync.stepTime(-5000),
    "sub-forward-5s": () => sync.stepTime(5000),
    "sub-offset-minus-100": () => setOffset(sync.offsetMs - 100),
    "sub-offset-plus-100": () => setOffset(sync.offsetMs + 100),
    "sub-offset-minus-1s": () => setOffset(sync.offsetMs - 1000),
    "sub-offset-plus-1s": () => setOffset(sync.offsetMs + 1000),
    "sub-save": () => void save(),
    "sub-add": () => void add(),
    "sub-undo": () => sync.undo(),
    "sub-redo": () => sync.redo(),
  };
  const SHORTCUT_IDS: ShortcutId[] = ["sub-play-pause", "sub-back-5s", "sub-forward-5s", "sub-offset-minus-100", "sub-offset-plus-100", "sub-offset-minus-1s", "sub-offset-plus-1s", "sub-save", "sub-add", "sub-undo", "sub-redo"];

  function onKeydown(e: KeyboardEvent) {
    if (e.repeat && (e.key === "s" || e.key === "Enter")) return;
    if (shortcutsStore.capturing) return;
    // Les raccourcis (Espace, Ctrl+Entrée…) ne valent que dans le calage, jamais pour le reste de l'app.
    if (!(e.target as Element | null)?.closest?.(".sub-sync-view")) return;
    const pressed = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey, key: eventKey(e) };
    const hit = shortcutsStore.shortcuts.find((sc) => sc.group === SUBTITLE_MODAL_GROUP && bindingEquals(sc.binding, pressed));
    if (!hit) return;
    const typing = isEditableTarget(e.target);
    if (typing && !pressed.ctrl) return;
    if (typing && (hit.id === "sub-undo" || hit.id === "sub-redo")) return; // annulation native du champ
    if (typing && (pressed.key === "ArrowLeft" || pressed.key === "ArrowRight")) return;
    if ((e.target as HTMLElement | null)?.closest?.("[role='slider'], [role='listbox']") && (pressed.key === "ArrowLeft" || pressed.key === "ArrowRight")) return;
    if (!pressed.ctrl && (e.target as HTMLElement | null)?.closest?.("button, [role='tab'], [role='switch']") && pressed.key === " ") return;
    const run = ACTIONS[hit.id];
    if (!run) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // ni Pause/Reprise de l'encodage, ni Lancer l'encodage
    run();
  }
  onMount(() => {
    window.addEventListener("keydown", onKeydown, true);
    return () => window.removeEventListener("keydown", onKeydown, true);
  });

  const ready = $derived(sync.status === "ready");
  const firstCueMs = $derived(sync.originalTrack.cues[0]?.startMs ?? 0);
</script>

<SyncShell title="Caler le sous-titre" {file} trackLabel={sourceLabel} icon={Captions} class="sub-sync-view" onclose={onclose}>
  {#snippet actions()}
    <Button size="sm" variant="ghost" onclick={() => void cancel()}>Annuler</Button>
    <Button size="sm" variant="secondary" disabled={!ready} busy={sync.saveState.state === "saving"} onclick={() => void save()} title="Enregistrer le sous-titre calé (Ctrl+S)">Enregistrer</Button>
    <Button size="sm" variant="primary" disabled={!canAddNow} busy={adding} onclick={() => void add()} title={addBlockedReason ?? (needsFile ? "Enregistrer le sous-titre corrigé puis l'ajouter au fichier (Ctrl+Entrée)" : "Ajouter au fichier (Ctrl+Entrée)")}>Ajouter au fichier</Button>
  {/snippet}

  <StudioPlayer
    host={sync}
    {video}
    path={file.path}
    resumeMs={session.resumeMs}
    startAtMs={firstCueMs > 0 ? Math.max(0, firstCueMs - 500) : null}
    durationMs={Math.round(file.duration_secs * 1000)}
    fps={file.fps}
    overlay={ready ? sync.currentTrack : null}
    display={sync.display}
    badge={ready ? (sync.edited ? "Modifié · " : "") + (sync.scale !== 1 ? `Échelle ${sync.scale.toFixed(4)} · ${describeDelay(sync.offsetMs)}` : `Décalé · ${describeDelay(sync.offsetMs)}`) : ""}
    before={ready ? sync.originalTrack.cues : null}
    after={ready ? sync.currentTrack.cues : null}
    selected={sync.selectedCueIndex}
    onpick={(i) => { sync.selectCue(i); sync.setTimeMs(sync.currentTrack.cues[i].startMs); }}
    onretime={ready ? (i, s, e) => void sync.setCueTimes(i, s, e) : undefined}
  />

  {#snippet panel()}
    {#if sync.status === "loading" || sync.status === "idle"}
      <p class="state" role="status"><Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} /> Chargement du sous-titre…</p>
    {:else if sync.status === "error"}
      <div class="state"><Note tone="warn">{sync.error}</Note></div>
    {:else}
      {#if !sync.utf8}
        <div class="state"><Note tone="warn">Le fichier n'est pas en UTF-8 : FFmpeg lit les sous-titres en UTF-8, les accents risquent d'être abîmés dans la sortie.</Note></div>
      {/if}
      <SyncSection title="Décalage" aside={sync.dirty ? "Modifié" : ""}>
        <DelayControl kind="subtitle" delayMs={sync.offsetMs} initialMs={0} onchange={setOffset} />
        {#if offsetMessage}<Note tone="warn">{offsetMessage}</Note>{/if}
      </SyncSection>
      <SyncSection title="Calage"><SubtitleTools {sync} /></SyncSection>
      <SyncSection title="Édition" aside={sync.edited ? "Modifié" : ""}><CueEditor {sync} /></SyncSection>
      <SyncSection title="Style" aside={sync.styled ? "ASS" : ""}><StyleEditor {sync} mp4={encoder.container === "mp4"} /></SyncSection>
      <SyncSection title="Ajout au fichier">
        <SubtitleFileForm bind:lang={form.lang} bind:title={form.title} bind:forced={form.forced} bind:sdh={form.sdh} bind:outputPath={form.outputPath} customDir={form.customDir} {outputDir} onpickdir={pickDir} />
        {#if addBlockedReason}<Note tone="warn">{addBlockedReason}</Note>
        {:else if needsFile}<Note tone="info">Échelle, répliques ou style modifiés : « Ajouter au fichier » enregistre d'abord le sous-titre corrigé ({sync.styled ? ".ass" : ".srt"}) à cette destination, puis l'ajoute.</Note>{/if}
      </SyncSection>
      <SyncSection title="Répliques" aside={`${sync.currentTrack.cues.length}`}><CueBrowser {sync} /></SyncSection>
      <SyncSection title="Nettoyage"><CleanupTools {sync} /></SyncSection>
      <SyncSection title="Aperçu du texte"><PreviewDisplay display={sync.display} onchange={(p) => sync.setDisplay(p)} /></SyncSection>
    {/if}
    <SyncSection title="Raccourcis"><SyncShortcuts ids={SHORTCUT_IDS} /></SyncSection>
  {/snippet}
</SyncShell>

<style>
  .state { display: flex; align-items: center; gap: var(--sp-3); margin: 0; padding: var(--sp-4) var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); border-bottom: 1px solid var(--color-border); }
</style>
