<!--
  SubtitleSyncModal — caler un sous-titre téléchargé (Phases 4-6 : aperçu image ou lecture vidéo).
  Sections : aperçu · liste des répliques · panneau de calage · affichage de l'aperçu · pied (langue, titre, drapeaux).
  - « Ajouter au fichier » réutilise le flux existant (`filesStore.addExternalSub`) avec le SRT en cache et le
    décalage en `offset_ms` ; une échelle (calage à deux points, cadence) n'y est pas exprimable → bouton désactivé.
  - « Enregistrer » (Phase 7) : écrit le SRT calé (`sync.saveToDisk`) à côté de la vidéo, dans le dossier de sortie ou
    dans un dossier choisi ; la modale reste ouverte. Raccourcis de la modale : écouteur en capture, actif tant qu'elle existe.
  - Aperçu : lecteur vidéo (direct, sinon proxy ffmpeg progressif) ou image statique (Phases 5-6). La préparation
    de la vidéo démarre dès l'ouverture de la modale, en parallèle du téléchargement du sous-titre.
  - Fenêtre NON MODALE (déplaçable, l'application derrière reste utilisable : onglet Pistes, liste…). × / Échap la
    FERMENT sans rien perdre : la session (`syncSessions`) garde décalage, échelle, position, affichage et champs du
    pied ; « Prévisualiser / Caler » la rouvre dans l'état laissé. « Annuler » abandonne le calage (session supprimée).
  - Raccourcis : actifs seulement quand le focus est dans la fenêtre (elle ne capte plus tout l'écran).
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
  import { fileNameOf } from "#lib/subtitles/saveModel";
  import { defaultSubTitle, guessSubFile } from "#lib/stores/files/externalSub";
  import type { AppFile } from "#lib/stores/types";
  import type { SubtitleSearchResult } from "#lib/subtitles/searchModel";
  import { dropSession, getSession, sessionKey } from "#lib/subtitles/syncSessions.svelte";
  import { createVideoStore, webViewCanPlay } from "#lib/subtitles/videoStore.svelte";
  import { appLangFromOpenSubtitles } from "#lib/subtitles/syncModel";
  import CuePreview from "./subtitleSync/CuePreview.svelte";
  import VideoPlayer from "./subtitleSync/VideoPlayer.svelte";
  import CueList from "./subtitleSync/CueList.svelte";
  import SyncPanel from "./subtitleSync/SyncPanel.svelte";
  import DisplaySettings from "./subtitleSync/DisplaySettings.svelte";
  import SyncFooter from "./subtitleSync/SyncFooter.svelte";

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
  /** « Vidéo » : lecture directe ou proxy. « Image » : aperçu statique (repli, ou si l'on préfère). */
  let view = $state<"video" | "image">("video");

  const alreadyAdded = $derived(!!sync.srtPath && file.external_subs?.some((s) => s.path === sync.srtPath));
  const addBlockedReason = $derived.by(() => {
    if (alreadyAdded) return "Ce sous-titre est déjà ajouté à cette vidéo.";
    if (sync.status === "ready" && sync.scale !== 1) {
      return "Une échelle (calage à deux points ou cadence) ne peut pas être ajoutée telle quelle : « Enregistrer » la prend en charge.";
    }
    if (sync.status === "ready" && !sync.canAdd) return "Décalage hors plage : ±10 minutes au maximum.";
    return null;
  });

  // Le SRT et la vidéo se préparent EN MÊME TEMPS : l'analyse (et, au besoin, le premier extrait du proxy) tourne
  // pendant le téléchargement du sous-titre, au lieu de ne démarrer qu'à l'affichage du lecteur.
  onMount(() => {
    // Session rouverte : le sous-titre est déjà chargé et calé, on ne le relit pas (un chargement interrompu reprend).
    if (sync.status !== "ready") void sync.open({ videoPath: file.path, fileId: result?.file_id ?? 0, knownPath: srtPath });
    void video.open(file.path, webViewCanPlay);
  });
  onDestroy(() => {
    rememberPosition();
    sync.close(); // débranche la lecture et les miniatures ; l'état (calage, position…) est conservé
    void video.close();
  });

  /** Mémorise où reprendre la vidéo (fermeture, ou passage en « Image »). */
  function rememberPosition() {
    session.resumeMs = sync.currentTimeMs > 0 ? sync.currentTimeMs : null;
  }

  /** Confirmation native avant d'abandonner un calage non enregistré (bouton « Annuler » seulement). */
  async function confirmDiscard(): Promise<boolean> {
    const text = "Abandonner les modifications ? Le calage en cours sera perdu.";
    try {
      const { ask } = await import("@tauri-apps/plugin-dialog");
      return await ask(text, { title: "Caler le sous-titre", kind: "warning" });
    } catch {
      return window.confirm(text);
    }
  }

  /** × / Échap : ferme la fenêtre, la session est gardée (rien n'est perdu). */
  function requestClose() {
    onclose();
  }

  /** « Annuler » : abandonne le calage (confirmation s'il y en a un) ; la prochaine ouverture repart de zéro. */
  async function cancel() {
    if (sync.dirty && !(await confirmDiscard())) return;
    dropSession(key);
    onclose();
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
      language: form.lang,
      title: form.title.trim(),
      codec: /\.(ass|ssa)$/i.test(sync.srtPath) ? "ass" : "subrip",
      offset_ms: sync.offsetMs,
    });
    activateLang(form.lang);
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
      notice.show(`Sous-titre enregistré : ${fileNameOf(r.path)}`, {
        action: { label: "Afficher dans l'Explorateur", run: () => void revealPath(r.path) },
      });
    } else {
      notice.show(`Enregistrement impossible : ${r.error}`, { ms: 8000 });
    }
  }

  // ── Raccourcis de la modale (actifs tant qu'elle est ouverte) ──────────────────────────────────────
  function toggleVideo() {
    const el = document.querySelector<HTMLVideoElement>(".sync-modal video");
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
    // Fenêtre non modale : les raccourcis (Espace, Ctrl+Entrée…) ne valent que dans la fenêtre, jamais pour l'app derrière.
    if (!(e.target as Element | null)?.closest?.(".sync-modal")) return;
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

<Modal title="Caler le sous-titre" subtitle={file.filename} icon={Captions} width={1000} modeless class="sync-modal" onclose={requestClose}>
  {#if sync.status === "loading" || sync.status === "idle"}
    <p class="state" role="status"><Loader size={14} stroke={2} color="var(--color-accent)" speed={0.8} /> Chargement du sous-titre…</p>
  {:else if sync.status === "error"}
    <Note tone="warn">{sync.error}</Note>
  {:else}
    <div class="body">
      {#if !sync.utf8}
        <Note tone="warn">Le fichier n'est pas en UTF-8 : FFmpeg lit les sous-titres en UTF-8, les accents risquent d'être abîmés dans la sortie.</Note>
      {/if}
      <div class="cols">
        <div class="col">
          <Segmented
            compact
            label="Type d'aperçu"
            value={view}
            onchange={(v) => { if (v === "image") rememberPosition(); view = v; }}
            options={[{ id: "video", label: "Vidéo" }, { id: "image", label: "Image" }]}
          />
          {#if view === "video"}
            <VideoPlayer host={sync} {sync} {video} path={file.path} resumeMs={session.resumeMs} />
          {:else}
            <CuePreview {sync} />
          {/if}
          <DisplaySettings {sync} />
        </div>
        <div class="col">
          <CueList {sync} />
          <SyncPanel {sync} />
        </div>
      </div>
    </div>
  {/if}

  {#snippet footer()}
    <SyncFooter
      bind:lang={form.lang}
      bind:title={form.title}
      bind:forced={form.forced}
      bind:sdh={form.sdh}
      canAdd={sync.canAdd && !alreadyAdded}
      bind:outputPath={form.outputPath}
      customDir={form.customDir}
      {outputDir}
      saving={sync.saveState.state === "saving"}
      onpickdir={pickDir}
      {addBlockedReason}
      oncancel={() => void cancel()}
      onadd={add}
      onsave={save}
    />
  {/snippet}
</Modal>

<style>
  /* Jetons --sp-N : sp-5 = 12 px, sp-6 = 16 px. Une colonne en dessous de 860 px de contenu, deux au-dessus
     (vidéo + affichage à gauche, répliques + calage à droite) : la fenêtre tient dans la hauteur sans double défilement
     et ne recouvre plus la barre de menus. */
  .body { container: sync / inline-size; display: flex; flex-direction: column; gap: var(--sp-5); }
  .cols { display: flex; flex-direction: column; gap: var(--sp-5); }
  .col { display: flex; flex-direction: column; gap: var(--sp-5); min-width: 0; }
  @container sync (min-width: 860px) {
    .cols { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); align-items: start; gap: var(--sp-6); }
  }
  .state { margin: 0; display: flex; align-items: center; gap: var(--sp-2, 8px); font-size: var(--fs-sm); color: var(--color-subtext); }
</style>
