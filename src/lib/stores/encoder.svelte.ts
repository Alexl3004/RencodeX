import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { tick } from "svelte";
import { batchSummaryUi } from "./encoding/batchSummaryUi.svelte";
import { prefs } from "./prefs/prefs.store.svelte";
import { filesStore, type SimilarOptions } from "./files/files.store.svelte";
import { encodingStore } from "./encoding/encoding.store.svelte";
import { extraction } from "./extraction/extraction.store.svelte";
import { applySeFormat, computeVideoCodecTag, templateHasVar, withTmdbIdVar } from "./naming";
import { tmdbNamingOf } from "./tmdbNaming";
import type { PresetGroup } from "./prefs/encodePresets";
import type { AppFile, EncodePreset, NamingOptions, MediaKind, LibraryFileMode, LibraryCustomTypeId, RemoteMediaType } from "./types";
import type { EncodeSettings } from "./encoding/filePreset";
import type { TmdbPreview } from "./files/remoteKind";
import type { PresetImportStrategy } from "./prefs/presetTransfer";
import { resolveFilePreset } from "./encoding/filePreset";
import { stats } from "./app/stats.svelte";
import { AUTO_TYPE, PERSONAL, mediaTypeName, type MediaTypeId } from "./files/personalVideo";
import { AUTO_OVERRIDES, overridesFromProfileKey } from "../inspector/profileOverrides";
import { notice } from "./app/notice.svelte";
import { rowFlash } from "./app/rowFlash.svelte";
import { duplicateNotice, ignoredNotice } from "../fileTable/videoFormats";
import { setAppLogSink } from "./app/appLog";
import { donePaths, clearDoneMessage } from "../fileTable/doneFiles";
import { History, MAX_HISTORY, filesLabel, isHistoryIdle } from "./files/sessionHistory";

// ─── Façade encoder ───────────────────────────────────────────────────────────
// Colle les trois stores ensemble et expose l'API publique utilisée par les
// composants Svelte. Gère aussi init, outputDir, reset, clearSession.

type FfmpegCheckResult = {
  path: string;
  exists: boolean;
  executable: boolean;
  version: string | null;
};

function createEncoder() {
  let outputDir        = $state("");
  let outputDirPresets = $state<string[]>([]);
  // Dossier de sortie par défaut choisi par l'utilisateur (persisté), utilisé
  // au démarrage à la place du dossier Téléchargements système. Vide = pas
  // de défaut personnalisé configuré.
  let defaultOutputDir = $state("");
  let forceUpdateCounter = $state(0);
  let selectedDetailPath = $state<string | null>(null);

  // Câble le logger des fichiers sur le log de l'encodage
  filesStore.setLogger((msg, level) => encodingStore.log(msg, level));
  // Journal accessible aux modules qui n'importent pas le store d'encodage (voir appLog.ts)
  setAppLogSink((msg, level, detail) => encodingStore.log(msg, level, detail));

  // ─── Init ─────────────────────────────────────────────────────────────────

  async function init() {
    await loadDirConfig();
    outputDir = await resolveStartupOutputDir();
    await prefs.load();
    encodingStore.log(`Dossier de sortie : ${outputDir}`, "info");
    await encodingStore.listenEvents();
    // Verdicts de la détection distante : écoute AVANT la restauration de session (qui lance des recherches).
    try {
      await filesStore.listenKindLookup();
    } catch (e) {
      encodingStore.log(`Détection distante indisponible (écoute des événements) : ${e}`, "warn");
    }
    stats.init();

    // Crash pendant un encodage lors de la session précédente ? Supprime le
    // fichier de sortie partiel resté sur le disque et prévient l'utilisateur.
    try {
      const rec = await invoke<{ path: string; name: string; deleted: boolean } | null>(
        "recover_from_crash",
      );
      if (rec) {
        const msg = rec.deleted
          ? `Encodage interrompu lors de la dernière session — fichier partiel supprimé : « ${rec.name} »`
          : `Encodage interrompu lors de la dernière session — impossible de supprimer le fichier partiel « ${rec.path} », supprimez-le manuellement`;
        encodingStore.log(`${msg}`, "warn");
        notice.show(rec.deleted
          ? `Le dernier encodage a été interrompu : « ${rec.name.replace(/\.part$/, "")} » n'est pas terminé. L'original n'a pas été touché : relancez-le.`
          : `Le dernier encodage a été interrompu. Un fichier inachevé est resté : ${rec.path}`, { ms: 20_000, tone: "warn" });
      }
    } catch (e) {
      encodingStore.log(`Vérification post-crash impossible : ${e}`, "warn");
    }

    // Restaure les fichiers de la session précédente, puis active la sauvegarde auto
    try {
      await filesStore.restoreSession();
    } catch (e) {
      encodingStore.log(`Restauration de la session impossible : ${e}`, "warn");
    }
    filesStore.startAutoSave();

    try {
      const ffCheck = await invoke<FfmpegCheckResult>("check_ffmpeg", { path: "" });
      if (!ffCheck.exists) {
        encodingStore.log(
          `FFmpeg introuvable : « ${ffCheck.path} » — configurez le chemin dans Paramètres › FFmpeg`,
          "warn",
        );
      } else if (!ffCheck.executable) {
        encodingStore.log(
          `FFmpeg présent mais non exécutable : « ${ffCheck.path} » — vérifiez les permissions`,
          "warn",
        );
      } else {
        encodingStore.log(
          `FFmpeg ${ffCheck.version ? ffCheck.version + "  " : ""}${ffCheck.path}`,
          "info",
        );
      }
    } catch (e) {
      encodingStore.log(`Impossible de vérifier FFmpeg : ${e}`, "warn");
    }

    const appWindow = getCurrentWindow();
    await appWindow.onCloseRequested(async (event) => {
      event.preventDefault();
      // Nom en cours de saisie : quitter le champ le valide, puis la session l'enregistre.
      (document.activeElement as HTMLElement | null)?.blur?.();
      await tick();
      try {
        await prefs.flush();
      } catch (e) {
        console.error("Erreur flush préférences à la fermeture :", e);
      }
      filesStore.flushSession();
      // Encodage actif : c'est le backend Rust qui affiche la confirmation, tue
      // FFmpeg, supprime le fichier partiel puis détruit la fenêtre. Appeler
      // destroy() ici contournerait cette confirmation et laisserait FFmpeg orphelin.
      if (!encodingStore.encoding) {
        await appWindow.destroy();
      }
    });
  }

  async function loadDirConfig() {
    try {
      const cfg = await invoke<Record<string, any>>("load_config");
      const g = (snake: string, camel: string) => cfg[snake] ?? cfg[camel];
      outputDirPresets =
        (g("output_dir_presets", "outputDirPresets") as string[] | undefined) ?? [];
      defaultOutputDir =
        (g("default_output_dir", "defaultOutputDir") as string | undefined) ?? "";
    } catch {
      outputDirPresets = [];
      defaultOutputDir = "";
    }
  }

  // Résout le dossier de sortie à utiliser à l'ouverture de l'app : le
  // défaut personnalisé si configuré et toujours présent sur le disque,
  // sinon repli sur Téléchargements (avec avertissement si un défaut avait
  // été configuré mais a disparu — dossier supprimé, disque externe
  // débranché, etc.).
  async function resolveStartupOutputDir(): Promise<string> {
    try {
      const res = await invoke<{
        path: string;
        fell_back: boolean;
        configured_path: string | null;
      }>("resolve_startup_output_dir", { defaultOutputDir });

      if (res.fell_back && res.configured_path) {
        const msg = `Dossier de sortie par défaut introuvable (« ${res.configured_path} ») — repli sur Téléchargements`;
        encodingStore.log(`${msg}`, "warn");
      }
      return res.path;
    } catch {
      return await invoke<string>("get_default_output_dir");
    }
  }

  // Définit (ou efface, avec `null`) le dossier de sortie par défaut
  // utilisé au prochain démarrage. Persisté immédiatement dans la config.
  async function setDefaultOutputDir(path: string | null) {
    const value = path?.trim() ?? "";
    try {
      const cfg = await invoke<Record<string, any>>("load_config");
      cfg.default_output_dir = value;
      await invoke("save_config", { config: cfg });
      defaultOutputDir = value;
      encodingStore.log(
        value
          ? `Dossier de sortie par défaut : ${value}`
          : "Dossier de sortie par défaut réinitialisé (Téléchargements)",
        "info",
      );
    } catch (e) {
      encodingStore.log(`Impossible d'enregistrer le dossier de sortie par défaut : ${e}`, "error");
    }
  }

  // ─── Helpers nommage ──────────────────────────────────────────────────────

  /**
   * Nom affiché d'un fichier. `templateOverride` : modèle libre à essayer à la place de celui enregistré (aperçu de
   * l'éditeur « Nom de sortie ») ; il remplace le gabarit, quel que soit le type de média détecté.
   */
  function getDisplayName(file: AppFile, templateOverride?: string): string {
    const fileSettings  = prefs.fileSettings(file);   // réglages ou préréglage propres au fichier, sinon globaux
    const fileVideoMode = fileSettings.videoMode;
    const codecTag = computeVideoCodecTag(file.streams, fileVideoMode, prefs.codecFormat, fileSettings.videoCodec);
    return applySeFormat(file, prefs.seasonEpisodeFormat, prefs.team, {
      resolutionCase:  prefs.resolutionCase,
      titleCase:       prefs.titleCase,
      codecFormat:     codecTag as import("./types").CodecFormat,
      sourceCase:      prefs.sourceCase,
      yearFormat:      prefs.yearFormat,
      webSourceFormat: prefs.webSourceFormat,
      dcpSourceFormat: prefs.dcpSourceFormat,
      tagSeparator:    prefs.tagSeparator,
      providerCase:    prefs.providerCase,
      keepJapaneseVer: prefs.keepJapaneseVer,
      stripAccents:    prefs.stripAccents,
      bitDepthFormat:  prefs.bitDepthFormat,
      audioCodecStyle: prefs.audioCodecStyle,
      videoMode:       fileVideoMode,
      videoCodec:      fileSettings.videoCodec,
      episodeFormat:   prefs.episodeFormat,
      tmdb:            tmdbNamingOf(file.remote_kind, file.remote_state, prefs.titleSource),
      tmdbYearFallback: prefs.tmdbYearFallback,
    } satisfies NamingOptions, templateOverride === undefined
      ? prefs.namingTemplates
      : { movie: templateOverride, series: templateOverride, anime: templateOverride });
  }

  // ─── Wrappers setters prefs ───────────────────────────────────────────────

  function setContainer(v: import("./types").ContainerFormat) {
    prefs.setContainer(v);
    filesStore.refreshOutputNames();   // extension et variable {container}
  }
  function setSeasonEpisodeFormat(v: import("./types").SeasonEpisodeFormat) {
    prefs.setSeasonEpisodeFormat(v);
    filesStore.refreshOutputNames();
  }
  function setEpisodeFormat(v: import("./types").EpisodeOnlyFormat) {
    prefs.setEpisodeFormat(v);
    filesStore.refreshOutputNames();
  }
  function setResolutionCase(v: import("./types").ResolutionCase) {
    prefs.setResolutionCase(v);
    filesStore.refreshOutputNames();
  }
  function setTitleCase(v: import("./types").TitleCaseMode) {
    prefs.setTitleCase(v);
    filesStore.refreshOutputNames();
  }
  function setCodecFormat(v: import("./types").CodecFormat) {
    prefs.setCodecFormat(v);
    filesStore.refreshOutputNames();
  }
  function setSourceCase(v: import("./types").SourceCase) {
    prefs.setSourceCase(v);
    filesStore.refreshOutputNames();
  }
  function setTitleSource(v: import("./types").TitleSource) {
    prefs.setTitleSource(v);
    filesStore.refreshOutputNames();
  }
  /** L'ID TMDB est dans le nom s'il figure dans un des gabarits ; l'interrupteur l'ajoute à tous ou le retire de tous. */
  function tmdbIdInName(): boolean {
    return Object.values(prefs.namingTemplates).some((t) => templateHasVar(t, "tmdbid"));
  }
  function setTmdbIdInName(v: boolean) {
    for (const kind of ["movie", "series", "anime"] as MediaKind[]) {
      const next = withTmdbIdVar(prefs.namingTemplates[kind], v);
      if (next !== prefs.namingTemplates[kind]) prefs.setNamingTemplate(kind, next);
    }
    filesStore.refreshOutputNames();
  }
  function setTmdbYearFallback(v: boolean) {
    prefs.setTmdbYearFallback(v);
    filesStore.refreshOutputNames();
  }
  function setYearFormat(v: import("./types").YearFormat) {
    prefs.setYearFormat(v);
    filesStore.refreshOutputNames();
  }
  function setWebSourceFormat(v: import("./types").WebSourceFormat) {
    prefs.setWebSourceFormat(v);
    filesStore.refreshOutputNames();
  }
  function setDcpSourceFormat(v: import("./types").DcpSourceFormat) {
    prefs.setDcpSourceFormat(v);
    filesStore.refreshOutputNames();
  }
  function setTagSeparator(v: import("./types").TagSeparator) {
    prefs.setTagSeparator(v);
    filesStore.refreshOutputNames();
  }
  function setProviderCase(v: import("./types").ProviderCase) {
    prefs.setProviderCase(v);
    filesStore.refreshOutputNames();
  }
  function setTeam(v: string) {
    prefs.setTeam(v);
    filesStore.refreshOutputNames();
  }
  function setKeepJapaneseVer(v: boolean) {
    prefs.setKeepJapaneseVer(v);
    filesStore.refreshOutputNames();
  }
  function setStripAccents(v: boolean) {
    prefs.setStripAccents(v);
    filesStore.refreshOutputNames();
  }
  function setBitDepthFormat(v: import("./types").BitDepthFormat) {
    prefs.setBitDepthFormat(v);
    filesStore.refreshOutputNames();
  }
  function setAudioCodecStyle(v: import("./types").AudioCodecStyle) {
    prefs.setAudioCodecStyle(v);
    filesStore.refreshOutputNames();
  }
  function setNamingTemplate(kind: MediaKind, tpl: string) {
    prefs.setNamingTemplate(kind, tpl);
    filesStore.refreshOutputNames();
  }
  function resetNamingTemplate(kind: MediaKind) {
    prefs.resetNamingTemplate(kind);
    filesStore.refreshOutputNames();
  }
  function resetFormatOptions() {
    prefs.resetFormatOptions();
    filesStore.refreshOutputNames();
  }

  // ─── Historique Annuler / Rétablir ────────────────────────────────────────
  // Instantanés de la liste avant chaque modification annulable : suppression de fichiers,
  // corrections de pistes (titres, langues, inclusion, ordre…), chapitres, session vidée.
  // Vidé dès qu'on ajoute des fichiers ou lance un encodage / une extraction (les statuts
  // changent : restaurer ferait revenir des fichiers en arrière). Logique pure : sessionHistory.ts.

  type SessionSnapshot = ReturnType<typeof filesStore.takeSnapshot>;
  const history = new History<SessionSnapshot>(MAX_HISTORY);
  let historyVersion = $state(0); // rend canUndo / canRedo / libellés réactifs
  let _recordOpen = false;
  let _lastDeleteId: number | null = null;

  const canRecord = () =>
    !encodingStore.encoding && !extraction.running && !filesStore.analysis.active && isHistoryIdle(filesStore.files.map((f) => f.status));

  /**
   * Empile l'état actuel AVANT une modification. Plusieurs appels dans le même tour (ex. une action
   * qui écrit pour chaque piste) ne font qu'UNE entrée. Retourne l'id de l'entrée, ou null si
   * l'historique est inactif (encodage / analyse en cours).
   */
  function recordHistory(label: string, onUndo?: () => void): number | null {
    if (!canRecord()) return null;
    if (_recordOpen) return history.undoId;
    const id = history.push(label, filesStore.takeSnapshot(), onUndo);
    _recordOpen = true;
    queueMicrotask(() => { _recordOpen = false; });
    historyVersion++;
    return id;
  }

  function clearHistory() {
    history.clear();
    _lastDeleteId = null;
    historyVersion++;
  }

  function afterRestore() {
    setTimeout(() => window.dispatchEvent(new Event("resize")), 10);
    forceUpdate();
    historyVersion++;
  }

  /** Annule la dernière modification ; retourne son libellé, ou null s'il n'y a rien à annuler. */
  function undo(): string | null {
    if (!history.canUndo || !canRecord()) return null;
    const e = history.undo(filesStore.takeSnapshot());
    if (!e) return null;
    filesStore.applySnapshot(e.state);
    e.onUndo?.();
    encodingStore.log(`Annulé : ${e.label}`, "info");
    afterRestore();
    return e.label;
  }

  /** Rétablit la dernière modification annulée ; retourne son libellé, ou null. */
  function redo(): string | null {
    if (!history.canRedo || !canRecord()) return null;
    const e = history.redo(filesStore.takeSnapshot());
    if (!e) return null;
    filesStore.applySnapshot(e.state);
    encodingStore.log(`Rétabli : ${e.label}`, "info");
    afterRestore();
    return e.label;
  }

  /** Annule `id` seulement s'il est encore la dernière entrée (bouton « Annuler » d'une notification). */
  function undoEntry(id: number | null): boolean {
    if (id === null || history.undoId !== id) {
      encodingStore.log("Annulation impossible : d'autres modifications ont eu lieu depuis (Ctrl+Z pour les défaire dans l'ordre)", "warn");
      return false;
    }
    return undo() !== null;
  }

  /** Enveloppe une écriture du store : l'état d'avant est mis dans l'historique. */
  function recorded<A extends unknown[], R>(label: string, fn: (...a: A) => R): (...a: A) => R {
    return (...a: A): R => { recordHistory(label); return fn(...a); };
  }

  // ─── Suppression de fichiers (annulable) ──────────────────────────────────

  function removeFiles(paths: string[]) {
    _lastDeleteId = recordHistory(`Retrait de ${filesLabel(paths.length)}`);
    filesStore.removeFiles(paths);
  }

  /** Retire de la liste les fichiers terminés (annulable). Renvoie le nombre de fichiers retirés. */
  function clearDone(): number {
    const paths = donePaths(filesStore.files);
    if (paths.length === 0) return 0;
    removeFiles(paths);
    encodingStore.log(clearDoneMessage(paths.length), "info");
    return paths.length;
  }

  /** Annule la dernière suppression si rien d'autre n'a été modifié depuis. */
  function undoLastDelete() { return undoEntry(_lastDeleteId); }

  // ─── Reset global ─────────────────────────────────────────────────────────

  function forceUpdate() { forceUpdateCounter++; }

  function resetToDefault() {
    filesStore.clearAll();
    encodingStore.clearSummary();
    encodingStore.clearLogs();
    prefs.resetToDefault();
    filesStore.refreshOutputNames();
    encodingStore.log("Interface réinitialisée aux paramètres par défaut", "info");
    setTimeout(() => window.dispatchEvent(new Event("resize")), 10);
    forceUpdate();
  }

  function clearSession() {
    // Jamais pendant un encodage / une extraction : la file en cours serait perdue.
    if (encodingStore.encoding || extraction.running) return;
    filesStore.clearSession();
    encodingStore.clearSummary();
    encodingStore.clearLogs();
    encodingStore.log("Session réinitialisée", "info");
    setTimeout(() => window.dispatchEvent(new Event("resize")), 10);
    forceUpdate();
  }

  /** Instantané de la liste pour pouvoir annuler « Vider la session ». */
  function snapshotSession() { return filesStore.takeSnapshot(); }
  function restoreSnapshot(snap: ReturnType<typeof filesStore.takeSnapshot>) {
    filesStore.applySnapshot(snap);
    encodingStore.log("Session restaurée", "info");
    setTimeout(() => window.dispatchEvent(new Event("resize")), 10);
    forceUpdate();
  }

  // ─── Exports ──────────────────────────────────────────────────────────────

  return {
    // Layout / répertoire
    get outputDir()        { return outputDir; },
    set outputDir(v)       { outputDir = v; },
    get outputDirPresets() { return outputDirPresets; },
    get defaultOutputDir() { return defaultOutputDir; },
    setDefaultOutputDir,
    resetOutputDirToDefault: async () => { outputDir = await resolveStartupOutputDir(); },
    get selectedDetailPath() { return selectedDetailPath; },
    setDetailFile(path: string | null) { selectedDetailPath = path === selectedDetailPath ? null : path; },
    get forceUpdateCounter() { return forceUpdateCounter; },
    loadDirConfig,

    // Fichiers
    get files()      { return filesStore.files; },
    /** Analyse d'un lot en cours (`done` / `total`) : la liste n'est mise à jour qu'à la fin. */
    get analysis()   { return filesStore.analysis; },
    cancelAnalysis:            () => filesStore.cancelAnalysis(),
    /** Relit des fichiers illisibles, sans les retirer de la liste. */
    retryAnalysis:             (paths: string[]) => { clearHistory(); return filesStore.retryAnalysis(paths); },
    get audioLangs() { return filesStore.audioLangs; },
    get subLangs()   { return filesStore.subLangs; },
    get selAudio()   { return filesStore.selAudio; },
    get selSubs()    { return filesStore.selSubs; },
    get fileSelAudio()          { return filesStore.fileSelAudio; },
    /** Sélection effective d'un fichier : choix manuel > règle de pistes > sélection globale. */
    audioSelFor: (f: import("./types").AppFile) => filesStore.audioSelFor(f),
    subSelFor:   (f: import("./types").AppFile) => filesStore.subSelFor(f),
    trackSelFor: (f: import("./types").AppFile, kind: import("./encoding/autoTracks").TrackKind) => filesStore.trackSelFor(f, kind),
    ruleSelFor:  (f: import("./types").AppFile) => filesStore.ruleSelFor(f),
    get fileSelSubs()           { return filesStore.fileSelSubs; },
    get audioOverrides()        { return filesStore.audioOverrides; },
    get subOverrides()          { return filesStore.subOverrides; },
    get trackEdits()            { return filesStore.trackEdits; },
    get regionOverrides()       { return filesStore.regionOverrides; },
    get globalCodecOverride()   { return filesStore.globalCodecOverride; },
    get selectedForExtraction() { return filesStore.selectedForExtraction; },
    get extractSelectionMode()  { return filesStore.extractSelectionMode; },
    get encodeSelectionMode()   { return filesStore.encodeSelectionMode; },
    get selectedForEncoding()   { return filesStore.selectedForEncoding; },
    get selectedForState()      { return filesStore.selectedForState; },
    addFiles:                  async (paths: string[]) => {
      clearHistory();
      const before = new Set(filesStore.files.map((f) => f.path));
      const known = [...new Set(paths)].filter((p) => before.has(p));
      await filesStore.addFiles(paths);
      // Nouveaux fichiers pour le prochain lot : retour à la file, l'ancien bilan reste derrière « Dernier bilan ».
      if (filesStore.files.some((f) => !before.has(f.path))) batchSummaryUi.close();
      if (known.length > 0) {
        const added = filesStore.files.filter((f) => !before.has(f.path)).length;
        const text = duplicateNotice(known.map((p) => p.split(/[\\/]/).pop() ?? p), added);
        notice.show([ignoredNotice(paths), text].filter(Boolean).join(" · "));
        encodingStore.log(text, "info");
        if (added === 0) rowFlash.reveal(known);
      }
      // En arrière-plan : l'ajout n'attend pas la lecture des dossiers. Import différé : sideActions lit ce store.
      void import("#lib/subtitles/sideActions").then((m) => m.announceSideSubs(paths));
    },
    removeFile:                (path: string)    => { _lastDeleteId = recordHistory("Retrait d'un fichier"); filesStore.removeFile(path); },
    removeFiles,
    clearDone,
    undoLastDelete,
    // Historique Annuler / Rétablir
    /** L'historique enregistre-t-il en ce moment ? Non pendant un encodage, une analyse ou avec des fichiers en file. */
    get historyActive() { historyVersion; return canRecord(); },
    get canUndo()   { historyVersion; return history.canUndo && canRecord(); },
    get canRedo()   { historyVersion; return history.canRedo && canRecord(); },
    get undoLabel() { historyVersion; return history.undoLabel; },
    get redoLabel() { historyVersion; return history.redoLabel; },
    recordHistory, undo, redo, undoEntry, clearHistory,
    clearAll:                  ()               => filesStore.clearAll(),
    toggleAudioLang:           (l: string)      => filesStore.toggleAudioLang(l),
    toggleSubLang:             (l: string)      => filesStore.toggleSubLang(l),
    setFileLangSel:            recorded("Sélection de pistes", filesStore.setFileLangSel),
    setBatchFileLangSel:       filesStore.setBatchFileLangSel,
    keepAllSubs:               recorded("Sous-titres gardés", filesStore.keepAllSubs),
    clearFileLangSel:          recorded("Sélection de pistes", filesStore.clearFileLangSel),
    setAudioOverride:          recorded("Langue de piste", filesStore.setAudioOverride),
    setSubOverride:            recorded("Langue de piste", filesStore.setSubOverride),
    setRegionOverride:         recorded("Région de piste", filesStore.setRegionOverride),
    clearRegionOverride:       recorded("Région de piste", filesStore.clearRegionOverride),
    setFileTrackEdits:         recorded("Modification de pistes", filesStore.setFileTrackEdits),
    clearFileTrackEdits:       recorded("Réinitialisation des pistes", filesStore.clearFileTrackEdits),
    setFileChapters:           recorded("Modification des chapitres", filesStore.setFileChapters),
    // Corrections d'un fichier recopiées sur les fichiers de même structure (saison d'épisodes)
    correctionsOf:             (path: string) => filesStore.correctionsOf(path),
    similarFiles:              (path: string) => filesStore.similarFiles(path),
    similarPlan:               (path: string) => filesStore.similarPlan(path),
    /**
     * Recopie les corrections sur `onlyPaths` (ou tous les fichiers compatibles). UNE entrée d'historique
     * pour tout le lot : Ctrl+Z (ou le bouton de la notification, via `historyId`) le défait d'un coup.
     */
    applyCorrectionsToSimilar: (path: string, onlyPaths?: readonly string[], options?: SimilarOptions) => {
      const n = onlyPaths ? onlyPaths.length : filesStore.similarFiles(path).length;
      const historyId = recordHistory(`Corrections copiées sur ${filesLabel(n)}`);
      return { ...filesStore.applyCorrectionsToSimilar(path, onlyPaths, options), historyId };
    },
    setGlobalCodecOverride:    filesStore.setGlobalCodecOverride,
    renameFile:                filesStore.renameFile,
    recomputeNames:            filesStore.recomputeNames,
    previewNameFor:            filesStore.previewNameFor,
    trialNameFor:              filesStore.trialNameFor,
    nameWithTemplates:         filesStore.nameWithTemplates,
    langInputFor:              filesStore.langInputFor,
    // Préréglage d'encodage par fichier
    canSetFilePreset:          filesStore.canSetFilePreset,
    setFilePreset:             (paths: string[], presetId: string | null) => filesStore.setFilePreset(paths, presetId),
    /** « Rendre aux règles » : préréglages choisis à la main → attribution automatique. Retourne le nombre de fichiers. */
    // Paramètres d'encodage propres au fichier (« Personnalisé ») ; `clear` = revenir au préréglage
    setFileSettings:           (paths: string[], settingsOf: (f: AppFile) => EncodeSettings) => filesStore.setFileSettings(paths, settingsOf),
    clearFileSettings:         (paths: string[]) => filesStore.clearFileSettings(paths),
    releaseFilePresets:        (paths: string[]) => filesStore.releaseFilePresets(paths),
    // Dossier de sortie par fichier (onglet Sortie)
    canSetFileOutputDir:       filesStore.canSetFileOutputDir,
    setFileOutputDir:          (paths: string[], dir: string | null) => filesStore.setFileOutputDir(paths, dir),
    // Tri en bibliothèque par fichier (onglet Sortie)
    canSetFileLibrary:         filesStore.canSetFileLibrary,
    setFileLibrary:            (paths: string[], mode: LibraryFileMode, dir?: string | null) => filesStore.setFileLibrary(paths, mode, dir ?? null),
    setFileLibraryType:        (paths: string[], typeId: LibraryCustomTypeId | null) => filesStore.setFileLibraryType(paths, typeId),
    // Type de contenu (film / série / animé) : correction manuelle de la détection
    canSetContentKind:         filesStore.canSetContentKind,
    setContentKind:            (paths: string[], kind: MediaKind | null) => filesStore.setContentKind(paths, kind),
    /** Type choisi dans un sélecteur « Type » : « auto », « personal » ou un profil. */
    setMediaType:              (paths: string[], type: MediaTypeId | typeof AUTO_TYPE) => {
      const o = type === AUTO_TYPE || type === PERSONAL ? AUTO_OVERRIDES : overridesFromProfileKey(type);
      filesStore.setPersonal(paths, type === AUTO_TYPE ? null : type === PERSONAL);
      filesStore.setContentKind(paths, o.content_kind_override);
      filesStore.setAnimation(paths, o.animation_override);
      const n = paths.length;
      encodingStore.log(type === AUTO_TYPE ? "Détection automatique du type rétablie" : `Type « ${mediaTypeName(type)} » appliqué${n > 1 ? ` à ${n} fichiers` : ""}`, "success");
    },
    setAnimation:              (paths: string[], value: boolean | null) => filesStore.setAnimation(paths, value),
    // Détection distante : « Relancer la détection » (recherche sans cache, non bloquante)
    refreshKinds:              (paths: string[]) => filesStore.refreshKinds(paths),
    // Détection distante : identification manuelle par identifiant TMDB (série / film)
    searchTmdb:                (title: string, year: number | null, mediaType: RemoteMediaType | null) => filesStore.searchTmdb(title, year, mediaType),
    previewTmdbId:             (tmdbId: number, mediaType: RemoteMediaType) => filesStore.previewTmdbId(tmdbId, mediaType),
    applyTmdbIdentification:   (paths: string[], preview: TmdbPreview) => filesStore.applyTmdbIdentification(paths, preview),
    isKindRefreshing:          (path: string) => filesStore.isKindRefreshing(path),
    isKindPending:             (path: string) => filesStore.isKindPending(path),
    settingsFor:               (presetId?: string | null) => prefs.settingsFor(presetId),
    fileSettings:              (f?: AppFile | null) => prefs.fileSettings(f),
    filePresetState:           (f: AppFile) => resolveFilePreset(f.preset_id, prefs.allEncodePresets(), f.encode_settings),
    reorderFiles:              filesStore.reorderFiles,
    setFileOrder:              filesStore.setFileOrder,
    // Réordonnancement pendant l'encodage : distinct de `reorderFiles` (qui
    // ne fait que réordonner le tableau local) — celui-ci répercute aussi le
    // déplacement dans la file d'attente côté backend Rust, seul endroit qui
    // détermine l'ordre réel d'encodage une fois le batch démarré.
    reorderQueue:              (fromPath: string, toPath: string) => encodingStore.reorderQueue(fromPath, toPath),
    setExtractSelectionMode:   filesStore.setExtractSelectionMode,
    toggleExtractSelection:    filesStore.toggleExtractSelection,
    setExtractSelection:       filesStore.setExtractSelection,
    clearExtractSelection:     filesStore.clearExtractSelection,
    setEncodeSelectionMode:    filesStore.setEncodeSelectionMode,
    toggleEncodeSelection:     filesStore.toggleEncodeSelection,
    setEncodeSelection:        filesStore.setEncodeSelection,
    clearEncodeSelection:      filesStore.clearEncodeSelection,
    toggleStateSelection:      filesStore.toggleStateSelection,
    setStateSelection:         filesStore.setStateSelection,
    clearStateSelection:       filesStore.clearStateSelection,

    // Encodage
    get encoding()           { return encodingStore.encoding; },
    get paused()             { return encodingStore.paused; },
    get pausePending()       { return encodingStore.pausePending; },
    get progress()           { return encodingStore.progress; },
    get currentPath()        { return encodingStore.currentPath; },
    get summary()            { return encodingStore.summary; },
    get batchJobs()          { return encodingStore.batchJobs; },
    get cancelCleanup()      { return encodingStore.cancelCleanup; },
    get currentCommand()     { return encodingStore.currentCommand; },
    get logs()               { return encodingStore.logs; },
    get extractingSubs()     { return extraction.running; },
    get extractPaused()      { return extraction.paused; },
    get subExtractProgress() {
      const p = extraction.progress;
      if (!p) return null;
      // Format attendu par ProgressStrip (SubExtractProgress).
      return { file_index: p.fileIndex, file_total: p.fileTotal, file_name: p.path.split(/[\\/]/).pop() ?? p.path, percent: p.percent };
    },
    startEncoding:            () => { clearHistory(); selectedDetailPath = null; return encodingStore.startEncoding(outputDir); },
    retryFailed:              (paths?: string[]) => { clearHistory(); selectedDetailPath = null; return encodingStore.retryFailed(outputDir, paths); },
    /** Encode ce seul fichier (prêt, annulé ou passé à la main). */
    encodeOnly:               (path: string) => { clearHistory(); selectedDetailPath = null; return encodingStore.encodeOnly(outputDir, path); },
    encodeMany:               (paths: string[]) => { selectedDetailPath = null; return encodingStore.encodeMany(outputDir, paths); },
    /** Ré-encode un fichier déjà encodé avec un autre CQ / préréglage (rapport de vérification). */
    reencodeFile:             (path: string, opts: { crf?: number; presetId?: string | null }) => encodingStore.reencodeMany(outputDir, [path], opts),
    reencodeMany:             (paths: string[], opts: { presetId?: string | null }) => encodingStore.reencodeMany(outputDir, paths, opts),
    previewFfmpegCommand:     (file: AppFile) => encodingStore.previewCommand(file, outputDir),
    previewJobs:              (paths?: readonly string[]) => encodingStore.previewJobs(outputDir, paths),
    cancelEncoding:           () => encodingStore.cancelEncoding(),
    pauseEncoding:            () => encodingStore.pauseEncoding(),
    resumeEncoding:           () => encodingStore.resumeEncoding(),
    skipEncoding:             () => encodingStore.skipEncoding(),
    // Ouvre la fenêtre d'extraction (plan + options) au lieu de lancer à l'aveugle.
    startSubtitleExtraction:  () => { clearHistory(); return extraction.openForSelection(); },
    cancelSubtitleExtraction: () => extraction.cancel(),
    showExtractionPanel:      () => extraction.show(),
    pauseSubtitleExtraction:  () => extraction.pause(),
    resumeSubtitleExtraction: () => extraction.resume(),
    skipSubtitleExtraction:   () => extraction.skip(),
    clearLogs:                () => encodingStore.clearLogs(),
    log:                      (m: string, l?: "info"|"warn"|"error"|"success", detail?: string) =>
                                encodingStore.log(m, l, detail),

    // Prefs — lecture
    get crf()                  { return prefs.crf; },
    get preset()               { return prefs.preset; },
    get seasonEpisodeFormat()  { return prefs.seasonEpisodeFormat; },
    get episodeFormat()        { return prefs.episodeFormat; },
    get resolutionCase()       { return prefs.resolutionCase; },
    get titleCase()            { return prefs.titleCase; },
    get titleSource()          { return prefs.titleSource; },
    get tmdbIdInName()         { return tmdbIdInName(); },
    get tmdbYearFallback()     { return prefs.tmdbYearFallback; },
    get codecFormat()          { return prefs.codecFormat; },
    get sourceCase()           { return prefs.sourceCase; },
    get yearFormat()           { return prefs.yearFormat; },
    get webSourceFormat()      { return prefs.webSourceFormat; },
    get dcpSourceFormat()      { return prefs.dcpSourceFormat; },
    get tagSeparator()         { return prefs.tagSeparator; },
    get providerCase()         { return prefs.providerCase; },
    get team()                 { return prefs.team; },
    get keepJapaneseVer()      { return prefs.keepJapaneseVer; },
    get stripAccents()         { return prefs.stripAccents; },
    get bitDepthFormat()       { return prefs.bitDepthFormat; },
    get audioCodecStyle()      { return prefs.audioCodecStyle; },
    get namingTemplates()      { return prefs.namingTemplates; },
    get preserveDv()           { return prefs.preserveDv; },
    get onOutputExists()       { return prefs.onOutputExists; },
    get videoMode()            { return prefs.videoMode; },
    get videoCodec()           { return prefs.videoCodec; },
    get audioCodecRules()      { return prefs.audioCodecRules; },
    get subtitleCodecRules()   { return prefs.subtitleCodecRules; },
    get audioBitrate()         { return prefs.audioBitrate; },
    get spatialAq()            { return prefs.spatialAq; },
    get temporalAq()           { return prefs.temporalAq; },
    get aqStrength()           { return prefs.aqStrength; },
    get multipass()            { return prefs.multipass; },
    get container()            { return prefs.container; },
    get containerDefault()     { return prefs.containerDefault; },
    get titleMode()            { return prefs.titleMode; },
    get encoderTag()           { return prefs.encoderTag; },
    get trackTitleMode()       { return prefs.trackTitleMode; },
    get chaptersMode()         { return prefs.chaptersMode; },
    get metadataMode()         { return prefs.metadataMode; },
    get attachmentsMode()      { return prefs.attachmentsMode; },
    get verifyEnabled()          { return prefs.verifyEnabled; },
    get verifyDurationTolSecs()  { return prefs.verifyDurationTolSecs; },
    get verifyDurationTolPct()   { return prefs.verifyDurationTolPct; },
    get verifyCheckOverrides()   { return prefs.verifyCheckOverrides; },
    get sizeGuardMode()          { return prefs.sizeGuardMode; },
    get sourceAction()           { return prefs.sourceAction; },
    get sourceMoveDir()          { return prefs.sourceMoveDir; },
    get librarySort()            { return prefs.librarySort; },
    get libraryProfiles()        { return prefs.libraryProfiles; },
    get qualityMetric()          { return prefs.qualityMetric; },
    get qualityThresholdMode()   { return prefs.qualityThresholdMode; },
    get qualityThreshold()       { return prefs.qualityThreshold; },
    get audioCheckEnabled()      { return prefs.audioCheckEnabled; },
    get subtitleStyle()          { return prefs.subtitleStyle; },
    get defaultAudioLangs()    { return prefs.defaultAudioLangs; },
    get defaultSubLangs()      { return prefs.defaultSubLangs; },
    get defaultSubLang()       { return prefs.defaultSubLang; },
    get defaultAudioRules()    { return prefs.defaultAudioRules; },
    get subExtractFormat()     { return prefs.subExtractFormat; },
    get subExtractNaming()     { return prefs.subExtractNaming; },
    get subExtractPathMode()   { return prefs.subExtractPathMode; },
    get subExtractCustomPath() { return prefs.subExtractCustomPath; },
    get showExtractButton()    { return prefs.showExtractButton; },
    get batchSummaryAuto()     { return prefs.batchSummaryAuto; },
    get batchRunAuto()         { return prefs.batchRunAuto; },
    get startRecapAuto()       { return prefs.startRecapAuto; },
    get nativeNotifyFile()     { return prefs.nativeNotifyFile; },
    get nativeNotifyBatch()    { return prefs.nativeNotifyBatch; },
    get autoPresetEnabled()    { return prefs.autoPresetEnabled; },
    get autoPresetRules()      { return prefs.autoPresetRules; },
    // Chaque changement d'attribution est rejoué sur les fichiers déjà listés (le tableau se met à jour).
    setAutoPresetEnabled:      (v: boolean) => { prefs.setAutoPresetEnabled(v); filesStore.reapplyAutoPresets(); },
    setAutoPresetRules:        (r: import("./encoding/autoPreset").AutoPresetRule[]) => { prefs.setAutoPresetRules(r); filesStore.reapplyAutoPresets(); },
    resetAutoPresetRules:      () => { prefs.resetAutoPresetRules(); filesStore.reapplyAutoPresets(); },
    /** Préréglage « Sinon » (aucune règle ne correspond) ; null = réglages globaux. */
    get autoFallbackPresetId() { return prefs.autoFallbackPresetId; },
    setAutoFallbackPreset:     (id: string | null) => { prefs.setAutoFallbackPreset(id); filesStore.reapplyAutoPresets(); },
    // Mode d'attribution : "rules" = chaque fichier suit la liste de règles (type de contenu, source),
    // "none" = préréglage fixe (celui du sélecteur « Préréglage »).
    get assignMode(): "rules" | "none" {
      return prefs.autoPresetEnabled ? "rules" : "none";
    },
    setAssignMode: (m: "rules" | "none") => {
      prefs.setAutoPresetEnabled(m === "rules");
      filesStore.reapplyAutoPresets();
    },
    // Sélection automatique des pistes : lue à la volée (`audioSelFor`…), seuls les noms de sortie sont à recalculer.
    get autoTracksEnabled()    { return prefs.autoTracksEnabled; },
    get autoTrackRules()       { return prefs.autoTrackRules; },
    /** Règles de pistes d'un fichier : celles de son préréglage s'il en embarque, sinon les globales. */
    trackRulesFor:             (presetId?: string | null) => prefs.trackRulesFor(presetId),
    setAutoTracksEnabled:      (v: boolean) => { prefs.setAutoTracksEnabled(v); filesStore.refreshOutputNames(); },
    setAutoTrackRules:         (r: import("./encoding/autoTracks").TrackRule[]) => { prefs.setAutoTrackRules(r); filesStore.refreshOutputNames(); },
    resetAutoTrackRules:       () => { prefs.resetAutoTrackRules(); filesStore.refreshOutputNames(); },
    get activePresetId()       { return prefs.activePresetId; },
    get defaultPresetId()      { return prefs.defaultPresetId; },
    get builtinsCustomized()   { return prefs.builtinsCustomized; },
    get customPresets()        { return prefs.customPresets; },
    get customAudioPresets()   { return prefs.customAudioPresets; },

    // Prefs — écriture
    applyPreset:             (id: string) => { prefs.applyPreset(id); filesStore.refreshOutputNames(); },
    markCustom:              () => prefs.markCustom(),
    snapshotGlobals:         () => {
      const snap = prefs.snapshotGlobals();
      return {
        restoreGroup: (g: PresetGroup) => { snap.restoreGroup(g); filesStore.refreshOutputNames(); },
        restore: (keep?: ReadonlySet<PresetGroup>) => { snap.restore(keep); filesStore.refreshOutputNames(); },
      };
    },
    allEncodePresets:        () => prefs.allEncodePresets(),
    effectiveBuiltinPresets: () => prefs.effectiveBuiltinPresets(),
    saveEncodePreset:        (label: string, opts?: { includeContainer?: boolean; includeLangs?: boolean; includeNaming?: boolean }) =>
                               prefs.saveEncodePreset(label, opts),
    overwriteEncodePreset:   (id: string, opts?: { includeContainer?: boolean; includeLangs?: boolean; includeNaming?: boolean }) => {
                               prefs.overwriteEncodePreset(id, opts);
                               filesStore.refreshOutputNames();   // des fichiers peuvent utiliser ce préréglage
                             },
    renameEncodePreset:      (id: string, label: string) => prefs.renameEncodePreset(id, label),
    setEncodePresetIcon:     (id: string, icon: string | null) => prefs.setEncodePresetIcon(id, icon),
    /** Retourne de quoi annuler la suppression (préréglage et fichiers qui l'utilisaient), ou null. */
    deleteEncodePreset:      (id: string): (() => void) | null => {
                               const refs = filesStore.presetRefs(id);
                               const undo = prefs.deleteEncodePreset(id);
                               filesStore.clearPresetRefs(id);    // les fichiers qui l'utilisaient repassent en global
                               if (!undo) return null;
                               return () => { undo(); filesStore.restorePresetRefs(id, refs); };
                             },
    duplicateEncodePreset:   (id: string) => prefs.duplicateEncodePreset(id),
    importEncodePreset:      (p: EncodePreset, strategy: PresetImportStrategy) => {
                               const plan = prefs.importEncodePreset(p, strategy);
                               if (plan.replaces) filesStore.refreshOutputNames();   // des fichiers peuvent utiliser ce préréglage
                               return plan;
                             },
    restoreBuiltinPreset:    (id: string) => { prefs.restoreBuiltinPreset(id); filesStore.refreshOutputNames(); },
    restoreBuiltinPresets:   () => { prefs.restoreBuiltinPresets(); filesStore.refreshOutputNames(); },
    setDefaultPreset:        (id: string) => prefs.setDefaultPreset(id),
    resetDefaultPreset:      () => prefs.resetDefaultPreset(),
    allAudioPresets:         () => prefs.allAudioPresets(),
    applyAudioPreset:        prefs.applyAudioPreset,
    saveAudioPreset:         prefs.saveAudioPreset,
    renameAudioPreset:       prefs.renameAudioPreset,
    deleteAudioPreset:       prefs.deleteAudioPreset,
    setCrf:                  prefs.setCrf,
    setPreset:               prefs.setPreset,
    setSeasonEpisodeFormat,
    setEpisodeFormat,
    setResolutionCase,
    setTitleCase,
    setTitleSource,
    setTmdbIdInName,
    setTmdbYearFallback,
    setCodecFormat,
    setSourceCase,
    setYearFormat,
    setWebSourceFormat,
    setDcpSourceFormat,
    setTagSeparator,
    setProviderCase,
    setTeam,
    setKeepJapaneseVer,
    setStripAccents,
    setBitDepthFormat,
    setAudioCodecStyle,
    setNamingTemplate,
    resetNamingTemplate,
    setPreserveDv:           prefs.setPreserveDv,
    setOnOutputExists:       prefs.setOnOutputExists,
    setVideoMode:            prefs.setVideoMode,
    setVideoCodec:           prefs.setVideoCodec,
    setAudioCodecRule:       prefs.setAudioCodecRule,
    setSubtitleCodecRule:    prefs.setSubtitleCodecRule,
    setAudioBitrate:         prefs.setAudioBitrate,
    setSpatialAq:            prefs.setSpatialAq,
    setTemporalAq:           prefs.setTemporalAq,
    setAqStrength:           prefs.setAqStrength,
    setMultipass:            prefs.setMultipass,
    setContainer,
    setTitleMode:            prefs.setTitleMode,
    setEncoderTag:           prefs.setEncoderTag,
    setTrackTitleMode:       prefs.setTrackTitleMode,
    setChaptersMode:         prefs.setChaptersMode,
    setMetadataMode:         prefs.setMetadataMode,
    setAttachmentsMode:      prefs.setAttachmentsMode,
    setVerifyEnabled:          prefs.setVerifyEnabled,
    setVerifyDurationTolSecs:  prefs.setVerifyDurationTolSecs,
    setVerifyDurationTolPct:   prefs.setVerifyDurationTolPct,
    setVerifyCheckOverride:    prefs.setVerifyCheckOverride,
    resetVerifyCheckOverrides: prefs.resetVerifyCheckOverrides,
    setSizeGuardMode:          prefs.setSizeGuardMode,
    setSourceAction:           prefs.setSourceAction,
    setSourceMoveDir:          prefs.setSourceMoveDir,
    setLibrarySort:            prefs.setLibrarySort,
    patchLibrarySort:          prefs.patchLibrarySort,
    setLibraryRule:            prefs.setLibraryRule,
    setLibraryProfiles:        prefs.setLibraryProfiles,
    setQualityMetric:          prefs.setQualityMetric,
    setQualityThresholdMode:   prefs.setQualityThresholdMode,
    setQualityThreshold:       prefs.setQualityThreshold,
    setAudioCheckEnabled:      prefs.setAudioCheckEnabled,
    setSubtitleStyle:          prefs.setSubtitleStyle,
    setSubExtractFormat:     prefs.setSubExtractFormat,
    setSubExtractNaming:     prefs.setSubExtractNaming,
    setSubExtractPathMode:   prefs.setSubExtractPathMode,
    setSubExtractCustomPath: prefs.setSubExtractCustomPath,
    setShowExtractButton:    prefs.setShowExtractButton,
    setBatchSummaryAuto:     prefs.setBatchSummaryAuto,
    setBatchRunAuto:         prefs.setBatchRunAuto,
    setStartRecapAuto:       prefs.setStartRecapAuto,
    setNativeNotifyFile:     prefs.setNativeNotifyFile,
    setNativeNotifyBatch:    prefs.setNativeNotifyBatch,
    resetFormatOptions,

    // Nommage
    getDisplayName,

    // Lifecycle
    init,
    resetToDefault,
    clearSession,
    snapshotSession,
    restoreSnapshot,
  };
}

export const encoder = createEncoder();