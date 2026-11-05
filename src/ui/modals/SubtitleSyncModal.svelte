<!--
  SubtitleSyncModal — caler un sous-titre téléchargé (Phases 4-6 : aperçu image ou lecture vidéo).
  Sections : aperçu · liste des répliques · panneau de calage · affichage de l'aperçu · pied (langue, titre, drapeaux).
  - « Ajouter au fichier » réutilise le flux existant (`filesStore.addExternalSub`) avec le SRT en cache et le
    décalage en `offset_ms` ; une échelle (calage à deux points, cadence) n'y est pas exprimable → bouton désactivé.
  - « Enregistrer » (Phase 7) : écrit le SRT calé (`sync.saveToDisk`) à côté de la vidéo, dans le dossier de sortie ou
    dans un dossier choisi ; la modale reste ouverte. Raccourcis de la modale : écouteur en capture, actif tant qu'elle existe.
  - Aperçu : lecteur vidéo (direct, sinon proxy ffmpeg) ou image statique (Phases 5-6).
  Les réglages d'affichage et la position ne sont pas persistés.
-->
<script lang="ts">
  import { onDestroy, onMount, untrack } from "svelte";
  import { Modal, Note, Segmented } from "#components/base";
  import Loader from "#components/Loader.svelte";
  import { Captions } from "@lucide/svelte";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { notice } from "#lib/stores/app/notice.svelte";
  import { settingsConfig } from "#lib/stores/app/settingsConfig.svelte";
  import { revealPath } from "#lib/revealPath";
  import { eventKey, shortcutsStore, bindingEquals, SUBTITLE_MODAL_GROUP, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { isEditableTarget } from "#lib/ui/focusZones";
  import { buildSaveOptions } from "#lib/subtitles/syncModel";
  import { fileNameOf, type SaveOutputPath } from "#lib/subtitles/saveModel";
  import { defaultSubTitle } from "#lib/stores/files/externalSub";
  import type { AppFile } from "#lib/stores/types";
  import type { SubtitleSearchResult } from "#lib/subtitles/searchModel";
  import { createSyncStore } from "#lib/subtitles/syncStore.svelte";
  import { createVideoStore } from "#lib/subtitles/videoStore.svelte";
  import { appLangFromOpenSubtitles } from "#lib/subtitles/syncModel";
  import CuePreview from "./subtitleSync/CuePreview.svelte";
  import VideoPlayer from "./subtitleSync/VideoPlayer.svelte";
  import CueList from "./subtitleSync/CueList.svelte";
  import SyncPanel from "./subtitleSync/SyncPanel.svelte";
  import DisplaySettings from "./subtitleSync/DisplaySettings.svelte";
  import SyncFooter from "./subtitleSync/SyncFooter.svelte";

  interface Props {
    file: AppFile;
    result: SubtitleSearchResult;
    /** Chemin du SRT déjà téléchargé (cache disque), s'il est connu. */
    srtPath: string | null;
    onclose: () => void;
  }
  let { file, result, srtPath, onclose }: Props = $props();

  const sync = createSyncStore();
  const video = createVideoStore();
  /** « Vidéo » : lecture directe ou proxy. « Image » : aperçu statique (repli, ou si l'on préfère). */
  let view = $state<"video" | "image">("video");

  // Valeurs initiales du pied de modale : lues une seule fois à l'ouverture (la modale est recréée pour chaque résultat).
  const init = untrack(() => ({
    lang: appLangFromOpenSubtitles(result.language) ?? "fre",
    forced: result.foreign_parts_only,
    sdh: result.hearing_impaired,
  }));
  let lang = $state(init.lang);
  let forced = $state(init.forced);
  let sdh = $state(init.sdh);
  let title = $state(defaultSubTitle(init.lang, { forced: init.forced, sdh: init.sdh }));

  const alreadyAdded = $derived(!!sync.srtPath && file.external_subs?.some((s) => s.path === sync.srtPath));
  const addBlockedReason = $derived.by(() => {
    if (alreadyAdded) return "Ce sous-titre est déjà ajouté à cette vidéo.";
    if (sync.status === "ready" && sync.scale !== 1) {
      return "Une échelle (calage à deux points ou cadence) ne peut pas être ajoutée telle quelle : « Enregistrer » la prend en charge.";
    }
    if (sync.status === "ready" && !sync.canAdd) return "Décalage hors plage : ±10 minutes au maximum.";
    return null;
  });

  onMount(() => void sync.open({ videoPath: file.path, fileId: result.file_id, knownPath: srtPath }));
  onDestroy(() => sync.close());

  /** Confirmation native avant d'abandonner un calage non enregistré. */
  async function confirmDiscard(): Promise<boolean> {
    const text = "Abandonner les modifications ?";
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(text, { title: "Caler le sous-titre", kind: "warning" });
    } catch {
      return window.confirm(text);
    }
  }

  async function requestClose() {
    if (!sync.dirty || (await confirmDiscard())) onclose();
  }

  /** Coche la langue dans les sous-titres retenus de CE fichier (comme `ExternalSubModal`). */
  function activateLang(code: string) {
    const current = filesStore.fileSelSubs.get(file.path) ?? filesStore.selSubs;
    if (current.has(code)) return;
    filesStore.setFileLangSel(file.path, null, new Set([...current, code]));
  }

  function add() {
    if (!sync.canAdd || alreadyAdded || !sync.srtPath) return;
    filesStore.addExternalSub(file.path, {
      path: sync.srtPath,
      language: lang,
      title: title.trim(),
      codec: "subrip",
      offset_ms: sync.offsetMs,
    });
    activateLang(lang);
    onclose();
  }

  // ── Enregistrement disque ──────────────────────────────────────────────────────────────────────────
  let outputPath = $state<SaveOutputPath>("next-to-video");
  let customDir = $state("");
  const outputDir = $derived((settingsConfig.form.default_output_dir ?? "").trim());

  async function pickDir(): Promise<boolean> {
    try {
      const dir = await invoke<string | null>("choose_subtitle_dir");
      if (!dir) return false;
      customDir = dir;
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
    const options = buildSaveOptions({ lang, title, forced, sdh, outputPath, customDir });
    const r = await sync.saveToDisk(options, { outputDir, outputName: file.output_name, confirmReplace });
    if (r.ok) {
      notice.show(`Sous-titre enregistré : ${fileNameOf(r.path)}`, {
        action: { label: "Afficher dans l'Explorateur", run: () => void revealPath(r.path) },
      });
    } else {
      notice.show(`Enregistrement impossible : ${r.error}`, { ms: 8000 });
    }
  }

  // ── Raccourcis de la modale (actifs tant qu'elle est ouverte) ──────────────────────────────────────
  function toggleVideo() {
    const el = document.querySelector<HTMLVideoElement>('[aria-modal="true"] video');
    if (!el) return;
    if (el.paused) void el.play().catch(() => {});
    else el.pause();
  }

  function offsetBy(delta: number) {
    const err = sync.setOffset(sync.offsetMs + delta);
    if (err) notice.show(err);
  }

  const MODAL_ACTIONS: Partial<Record<ShortcutId, () => void>> = {
    "sub-play-pause": toggleVideo,
    "sub-back-5s": () => sync.stepTime(-5000),
    "sub-forward-5s": () => sync.stepTime(5000),
    "sub-offset-minus-100": () => offsetBy(-100),
    "sub-offset-plus-100": () => offsetBy(100),
    "sub-offset-minus-1s": () => offsetBy(-1000),
    "sub-offset-plus-1s": () => offsetBy(1000),
    "sub-save": () => void save(),
    "sub-add": add,
  };

  function onKeydown(e: KeyboardEvent) {
    if (e.repeat && (e.key === "s" || e.key === "Enter")) return;
    if (shortcutsStore.capturing) return;
    const pressed = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey, alt: e.altKey, key: eventKey(e) };
    const hit = shortcutsStore.shortcuts.find((sc) => sc.group === SUBTITLE_MODAL_GROUP && bindingEquals(sc.binding, pressed));
    if (!hit) return;
    // Dans un champ de saisie, les touches d'édition (flèches, Espace) restent au champ ; Ctrl+… reste à nous.
    const typing = isEditableTarget(e.target);
    if (typing && !pressed.ctrl) return;
    if (typing && (pressed.key === "ArrowLeft" || pressed.key === "ArrowRight")) return;
    // Espace / Entrée sur un bouton : l'activation native du bouton prime.
    if (!pressed.ctrl && (e.target as HTMLElement | null)?.closest?.("button, [role='tab'], [role='switch']") && pressed.key === " ") return;
    const run = MODAL_ACTIONS[hit.id];
    if (!run) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // ni Pause/Reprise de l'encodage, ni Lancer l'encodage
    run();
  }

  onMount(() => {
    window.addEventListener("keydown", onKeydown, true);
    return () => window.removeEventListener("keydown", onKeydown, true);
  });
</script>

<Modal title="Caler le sous-titre" subtitle={file.filename} icon={Captions} width={760} onclose={() => void requestClose()}>
  {#if sync.status === "loading" || sync.status === "idle"}
    <p class="state" role="status"><Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} /> Chargement du sous-titre…</p>
  {:else if sync.status === "error"}
    <Note tone="warn">{sync.error}</Note>
  {:else}
    <div class="body">
      {#if !sync.utf8}
        <Note tone="warn">Le fichier n'est pas en UTF-8 : FFmpeg lit les sous-titres en UTF-8, les accents risquent d'être abîmés dans la sortie.</Note>
      {/if}
      <Segmented
        compact
        label="Type d'aperçu"
        value={view}
        onchange={(v) => (view = v)}
        options={[{ id: "video", label: "Vidéo" }, { id: "image", label: "Image" }]}
      />
      {#if view === "video"}
        <VideoPlayer {sync} {video} path={file.path} />
      {:else}
        <CuePreview {sync} />
      {/if}
      <CueList {sync} />
      <SyncPanel {sync} />
      <DisplaySettings {sync} />
    </div>
  {/if}

  {#snippet footer()}
    <SyncFooter
      bind:lang
      bind:title
      bind:forced
      bind:sdh
      canAdd={sync.canAdd && !alreadyAdded}
      bind:outputPath
      {customDir}
      {outputDir}
      saving={sync.saveState.state === "saving"}
      onpickdir={pickDir}
      {addBlockedReason}
      oncancel={() => void requestClose()}
      onadd={add}
      onsave={save}
    />
  {/snippet}
</Modal>

<style>
  .body { display: flex; flex-direction: column; gap: var(--sp-4, 16px); }
  .state { margin: 0; display: flex; align-items: center; gap: var(--sp-2, 8px); font-size: var(--fs-sm); color: var(--color-subtext); }
</style>
