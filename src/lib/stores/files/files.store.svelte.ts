import { assignPersonal, isPersonal } from "./personalVideo";
import { invoke } from "@tauri-apps/api/core";
import type { EncodeSettings } from "../encoding/filePreset";
import type { AppFile, FileAnalysis, CleanedName, ChapterInfo, CutRange, ExternalAudioTrack, ExternalSubtitleTrack, MediaKind, NamingTemplate, LibraryFileMode, LibraryCustomTypeId, FileTrackEdits } from "../types";
import { expandAllLangs, presentLangsOf } from "../encoding/allLangs";
import { cloneTrackEdits, isEmptyTrackEdits, keepSyncDelays, resolveUnmatchedLangs } from "../encoding/trackEdits";
import {
  cloneChapters,
  editedChapters,
  transferChapters,
  DEFAULT_CHAPTER_COPY_MODE,
  type ChapterCopyMode,
} from "../encoding/chapterEdits";
import {
  collectCorrections,
  correctionLabels,
  findSameStructure,
  planSameStructure,
  hasCorrections,
  type FileCorrections,
  type SimilarPlan,
} from "./sameStructure";

/** Réglages de « appliquer aux fichiers de même structure ». */
export interface SimilarOptions {
  /** Recopier les chapitres édités de la source (défaut : oui, s'il y en a). */
  chapters?: boolean;
  /** Comment replacer les chapitres sur des durées différentes (défaut : proportionnel). */
  chapterMode?: ChapterCopyMode;
}
import { ignoredNotice, isSupportedVideo } from "#lib/fileTable/videoFormats";
import { notice } from "../app/notice.svelte";
import { unmatchedAudioLogs } from "./unmatchedAudio";
import { explainAnalysisError, isUnreadable } from "../encoding/analysisError";
import { detectProfileKey } from "../encoding/contentProfiles";
import { errorText } from "../encoding/errorExplain";
import { resolveTrackSelection, trackRuleSelection, type TrackKind, type TrackOrigin, type TrackRuleSelection } from "../encoding/autoTracks";
import { detectMediaKind, formatDuration, formatMb, isAnimeFile, langName, originalNameOf, sortedLangs } from "../naming";
import { prefs } from "../prefs/prefs.store.svelte";
import { analysisConcurrency, runWithConcurrency } from "./concurrency";
import { applyTrackInclusion, computeFileOutputName, isNameLocked, langInputOf, outputExtOf } from "./outputName";
import {
  assignFilePreset,
  assignFileSettings,
  clearFileSettings,
  assignContentKind,
  assignAnimation,
  reapplyAuto,
  releaseToAuto,
  dropPresetRefs,
  presetRefsOf,
  restorePresetRefs as restorePresetRefsPure,
  type PresetRef,
  canSetFilePreset,
  canSetContentKind,
} from "./presetAssign";
import { assignFileOutputDir, canSetFileOutputDir } from "./outputDir";
import { assignFileLibrary, assignFileLibraryType, canSetFileLibrary } from "../encoding/librarySort";
import { createRemoteDetection } from "./remoteDetection.svelte";
import { createSessionPersist, type SavedSession } from "./sessionPersist.svelte";
import {
  serializeSession,
  objToMap,
  cloneSetMap,
  pruneRecord,
  pruneSetMap,
  type SessionState,
} from "./sessionModel";
import {
  toggled,
  without,
  mapFile,
  reorder,
  patchExternalSub,
  normalizeOffsetMs,
  baseName,
} from "./fileOps";

// ─── Store fichiers ───────────────────────────────────────────────────────────
// Façade réactive ($state) : la logique pure vit dans les modules voisins
// (outputName, presetAssign, sessionModel, fileOps, concurrency).

function createFilesStore() {
  let files      = $state<AppFile[]>([]);
  let audioLangs = $state<Set<string>>(new Set());
  let subLangs   = $state<Set<string>>(new Set());

  // null = suivre les prefs, Set = override manuel de la session
  let selAudioOverride = $state<Set<string> | null>(null);
  let selSubsOverride  = $state<Set<string> | null>(null);

  // Getters calculés — pas de rune $derived pour rester compatible hors composant
  function getSelAudio() { return selAudioOverride ?? new Set(prefs.defaultAudioLangs); }
  function getSelSubs()  { return selSubsOverride  ?? new Set(prefs.defaultSubLangs);  }

  // Surcharges par fichier (chemin → Set de langues sélectionnées)
  let fileSelAudio = $state<Map<string, Set<string>>>(new Map());
  let fileSelSubs  = $state<Map<string, Set<string>>>(new Map());

  // Sélection effective d'un fichier : choix manuel (`fileSel*`) > règle de pistes (type détecté…) > globale.
  // Les règles sont celles du préréglage du fichier s'il en embarque, sinon les règles globales.
  // Recalculée à chaque lecture : une règle modifiée s'applique tout de suite, et effacer le choix manuel
  // (`clearFileLangSel`) rend le fichier aux règles.
  function ruleSelFor(f: Pick<AppFile, "streams" | "preset_id"> & Parameters<typeof detectProfileKey>[0]): TrackRuleSelection {
    const t = prefs.trackRulesFor(f.preset_id);
    if (!t.enabled) return { ruleIndex: -1, audio: null, subs: null };
    return trackRuleSelection(f.streams ?? [], detectProfileKey(f), t.rules, true);
  }
  /** Langues demandées pour un fichier, qu'il en contienne ou non (« toutes les langues » = celles du fichier). */
  function wantedSelFor(f: AppFile, kind: TrackKind): { langs: Set<string>; origin: TrackOrigin } {
    const rule = ruleSelFor(f);
    const sel = kind === "audio"
      ? resolveTrackSelection(fileSelAudio.get(f.path), rule.audio, getSelAudio())
      : resolveTrackSelection(fileSelSubs.get(f.path), rule.subs, getSelSubs());
    const present = kind === "audio"
      ? presentLangsOf(f.streams ?? [], "audio", audioOverrides[f.path])
      : presentLangsOf(f.streams ?? [], "subtitle", subOverrides[f.path]);
    return { ...sel, langs: expandAllLangs(sel.langs, present) };
  }
  /**
   * Langues réellement gardées. `unmatched` = langues demandées dont aucune n'est dans le fichier : toutes ses pistes de
   * ce type sont alors gardées (voir `resolveUnmatchedLangs`) ; absent sinon. Sous-titres : même règle que l'audio, sauf
   * réglage strict, choix fait à la main, aucune langue demandée, ou sous-titre externe dans une langue demandée.
   */
  function trackSelFor(f: AppFile, kind: TrackKind): { langs: Set<string>; origin: TrackOrigin; unmatched?: Set<string> } {
    const wanted = wantedSelFor(f, kind);
    if (kind === "subs" && (wanted.origin === "manual" || !_keepsUnmatchedSubs(wanted.langs, f.external_subs))) return wanted;
    const r = kind === "audio"
      ? resolveUnmatchedLangs(f.streams ?? [], "audio", wanted.langs, audioOverrides[f.path], trackEdits[f.path])
      : resolveUnmatchedLangs(f.streams ?? [], "subtitle", wanted.langs, subOverrides[f.path], trackEdits[f.path]);
    return r.unmatched ? { langs: r.langs, origin: wanted.origin, unmatched: wanted.langs } : wanted;
  }
  const _keepsUnmatchedSubs = (wanted: ReadonlySet<string>, external: AppFile["external_subs"]) =>
    prefs.keepUnmatchedSubs && wanted.size > 0 && !(external ?? []).some((e) => wanted.has(e.language));
  /** Langues de sous-titres DEMANDÉES, sans repli : l'extraction n'écrit que celles-là. */
  const wantedSubsFor = (f: AppFile): Set<string> => wantedSelFor(f, "subs").langs;
  const audioSelFor = (f: AppFile): Set<string> => trackSelFor(f, "audio").langs;
  const subSelFor   = (f: AppFile): Set<string> => trackSelFor(f, "subs").langs;

  // Overrides de langues et codecs sur les streams
  let audioOverrides      = $state<Record<string, Record<string, string>>>({});
  let subOverrides        = $state<Record<string, Record<string, string>>>({});
  // Région forcée par piste audio (chemin → index de stream → "FR" | "CA" | "").
  // "" = « aucune région » forcée. Map SÉPARÉE de audioOverrides : audioOverrides
  // est réécrit tel quel dans -metadata language=… (code ISO attendu par ffmpeg),
  // alors que la région n'influence jamais que le NOM de fichier.
  let regionOverrides     = $state<Record<string, Record<string, string>>>({});
  let globalCodecOverride = $state<Record<string, string>>({});
  // Corrections manuelles par fichier (panneau « Pistes ») : ordre de sortie, titres, drapeaux
  // « défaut » / « forcé ». Absent = le fichier suit les règles automatiques.
  let trackEdits = $state<Record<string, FileTrackEdits>>({});

  // Sélection extraction
  let selectedForExtraction = $state<Set<string>>(new Set());
  let extractSelectionMode  = $state(false);

  // Sélection encodage
  let encodeSelectionMode  = $state(false);
  let selectedForEncoding  = $state<Set<string>>(new Set());
  // Fichiers NON prêts (échec, annulé, ignoré, terminé) cochés dans le même mode sélection : ils ne
  // comptent pas dans « Encoder (N) » mais servent aux actions groupées du menu (Réessayer, Relancer,
  // Ouvrir la destination). Vidée avec le mode sélection.
  let selectedForState     = $state<Set<string>>(new Set());

  // ─── Log callback (injecté par la façade) ────────────────────────────────

  let _log: (msg: string, level?: "info" | "warn" | "error" | "success") => void =
    (msg) => console.log(msg);

  function setLogger(fn: typeof _log) {
    _log = fn;
  }

  // ─── Helpers internes ────────────────────────────────────────────────────

  /** Entrée du calcul du nom : langues cochées (par fichier sinon globales) et overrides. */
  function _nameInput(f: AppFile) {
    // Les pistes décochées à la main (panneau « Pistes ») ne figurent pas dans le nom.
    const kept = applyTrackInclusion(
      f.streams,
      audioSelFor(f),
      subSelFor(f),
      audioOverrides[f.path],
      subOverrides[f.path],
      trackEdits[f.path],
    );
    return {
      filename:        f.filename,
      cleaned:         f.cleaned!,
      streams:         kept.streams,
      presetId:        f.preset_id,
      settings:        f.encode_settings ? prefs.fileSettings(f) : undefined,
      hdrFormat:       f.hdr_format,
      selAudio:        kept.selAudio,
      selSubs:         kept.selSubs,
      audioOverrides:  audioOverrides[f.path],
      subOverrides:    subOverrides[f.path],
      regionOverrides: regionOverrides[f.path],
      remote:          f.remote_kind ?? null,
      remoteState:     f.remote_state ?? null,
      externalSubLangs: (f.external_subs ?? []).map((e) => e.language),
      // Le type (correction manuelle, sinon détection) choisit le gabarit du nom.
      kind:            f.content_kind_override ?? detectMediaKind(f.cleaned, isAnimeFile(f)),
      outputExt:       _extFor(f),
    };
  }

  /** Extension de sortie d'un fichier d'après son conteneur effectif (réglages propres, préréglage ou globaux). */
  function _extFor(f: AppFile): string {
    return outputExtOf(prefs.fileSettings(f).container);
  }

  /** Nom de sortie d'un fichier d'après son `cleaned` et les réglages courants. */
  function _nameFor(f: AppFile): string {
    if (isPersonal(f)) return originalNameOf(f.filename); // vidéo personnelle : son nom ne change pas
    return computeFileOutputName(prefs, _nameInput(f));
  }

  /** Nom de sortie si la vidéo est copiée au lieu d'être réencodée (codec et 10 bits du nom). `undefined` : même nom,
   *  ou nom choisi à la main. */
  function copyNameFor(f: AppFile): string | undefined {
    if (isPersonal(f) || !f.cleaned || _nameFor(f) !== f.output_name) return undefined;
    const name = computeFileOutputName(prefs, { ..._nameInput(f), settings: { ...prefs.fileSettings(f), videoMode: "copy" } });
    return name && name !== f.output_name ? name : undefined;
  }

  /** Nom de sortie que recevrait `f` avec ce `cleaned` (mêmes règles que le tableau ; ne modifie rien). */
  function previewNameFor(f: AppFile, cleaned: CleanedName): string {
    return _nameFor({ ...f, cleaned });
  }

  /** Nom que donneraient ces modèles à `f`, calculé comme celui de la file (ne modifie rien). */
  function nameWithTemplates(f: AppFile, templates: NamingTemplate): string {
    if (isPersonal(f)) return _nameFor(f);
    return f.cleaned ? computeFileOutputName(prefs, _nameInput(f), templates) : f.output_name;
  }

  /** Pistes de `f` comptées par les règles de langue (Nommage › Langues). */
  function langInputFor(f: AppFile) {
    return langInputOf(prefs, _nameInput(f));
  }

  /** Nom d'un fichier qui n'est pas dans la file (Banc d'essai) : toutes les langues de `f` sont supposées gardées. */
  function trialNameFor(f: AppFile, templates: NamingTemplate = prefs.namingTemplates): string {
    if (!f.cleaned) return "";
    return computeFileOutputName(prefs, { ..._nameInput(f), selAudio: new Set(f.audio_langs), selSubs: new Set(f.sub_langs) }, templates);
  }

  function rebuildLangs() {
    const a = new Set<string>(), s = new Set<string>();
    files.forEach((f) => {
      f.audio_langs.forEach((l) => a.add(l));
      f.sub_langs.forEach((l)   => s.add(l));
    });
    // Trier selon l'ordre configurable (prefs.langOrder) plutôt que l'ordre d'insertion
    audioLangs = new Set(sortedLangs([...a], prefs.langOrder));
    subLangs   = new Set(sortedLangs([...s], prefs.langOrder));
  }

  // ─── Rafraîchissement des noms ────────────────────────────────────────────

  /**
   * Recalcule le nom et l'extension de sortie des fichiers analysés et non verrouillés.
   * Un nom édité à la main (`output_name_edited`) est conservé, sauf `force: true`
   * (action explicite de l'utilisateur : « Régénérer les noms »), qui l'écrase.
   */
  function refreshOutputNames(opts: { force?: boolean } = {}) {
    const force = opts.force === true;
    files = files.map((f) => {
      if (!f.cleaned || isNameLocked(f)) return f;
      const output_ext = _extFor(f);
      if (f.output_name_edited === true && !force) return f.output_ext === output_ext ? f : { ...f, output_ext };
      // Le nom est recalculé par les réglages : il n'est plus « édité à la main ».
      const { output_name_edited: _e, ...rest } = f;
      return { ...rest, output_name: _nameFor(f), output_ext };
    });
  }

  // ─── Recalcul ciblé des noms (re-nettoyage) ───────────────────────────────

  /**
   * Relance `clean_filename` (backend) sur le nom d'origine des fichiers
   * indiqués, puis reconstruit leur nom de sortie. Sert à appliquer un
   * nouveau groupe de release aux fichiers déjà présents dans la file.
   *
   * Ignore les fichiers non analysés ou en cours / déjà encodés.
   * Un renommage manuel (`output_name_edited`) est conservé : `cleaned` est
   * mis à jour mais `output_name` reste intact, sauf `force: true` qui l'écrase.
   */
  async function recomputeNames(
    paths: string[],
    opts: { force?: boolean } = {},
  ): Promise<{ total: number; changed: number }> {
    const force = opts.force === true;
    const wanted = new Set(paths);
    const targets = files.filter(
      (f) => wanted.has(f.path) && f.cleaned && !isNameLocked(f),
    );
    if (targets.length === 0) return { total: 0, changed: 0 };

    const results = new Map<string, CleanedName>();
    await Promise.all(
      targets.map(async (f) => {
        try {
          const cleaned = await invoke<CleanedName>("clean_filename", {
            raw: f.filename,
            audioLangs: f.audio_langs,
            subLangs: f.sub_langs,
          });
          // Même règle qu'à l'ajout : métadonnées ffprobe prioritaires pour le HDR
          results.set(f.path, { ...cleaned, hdr: f.hdr_format || cleaned.hdr || "" });
        } catch (e) {
          _log(`Erreur recalcul : ${f.filename} — ${e}`, "error");
        }
      }),
    );

    let changed = 0;
    files = files.map((f) => {
      const cleaned = results.get(f.path);
      if (!cleaned) return f;
      // Le fichier a pu passer en "encoding"/"done" pendant l'attente
      if (isNameLocked(f)) return f;
      // Nom édité à la main : on garde `cleaned` à jour (pour une régénération ultérieure) mais pas le nom.
      if (f.output_name_edited === true && !force) return { ...f, cleaned };
      const { output_name_edited: _e, ...rest } = f;   // recalculé : plus « édité à la main »
      const next = { ...rest, cleaned };
      const name = _nameFor(next);
      if (name !== f.output_name) changed++;
      return { ...next, output_name: name };
    });

    return { total: results.size, changed };
  }

  // ─── Détection distante (verdicts de la base de métadonnées) ──────────────
  // Logique dans remoteDetection.svelte.ts ; le store lui prête la liste, le journal et le calcul des noms.
  // `autoPresetFor` et `analysisEpoch` sont déclarés plus bas : lus à l'appel, jamais à la création.
  const {
    setDetectionEnabledProbe,
    setCacheLookupProbe,
    isKindPending,
    isKindRefreshing,
    refreshKinds,
    searchTmdb,
    previewTmdbId,
    applyTmdbIdentification,
    listenKindLookup,
    startKindLookup: _startKindLookup,
    resetKindLookup: _resetKindLookup,
  } = createRemoteDetection({
    getFiles: () => files,
    setFiles: (v) => { files = v; },
    log: (msg, level) => _log(msg, level),
    nameFor: (f) => _nameFor(f),
    autoPresetFor: (streams, kind) => autoPresetFor(streams, kind),
    epoch: () => analysisEpoch,
  });

  // ─── Ajout de fichiers ────────────────────────────────────────────────────

  const MAX_CONCURRENT_ANALYSIS = analysisConcurrency();

  // ─── Analyse par lot ──────────────────────────────────────────────────────
  // Les fichiers ajoutés ne sont PAS insérés dans la liste au fil de l'eau : leurs analyses
  // s'accumulent en mémoire, et le lot entier est ajouté d'un seul coup quand tout est prêt.
  // Avant, chaque résultat réécrivait `files` (donc re-tri, re-filtre, titres, langues…) :
  // sur un gros lot, le tableau bougeait en permanence et l'interface saccadait.
  // Pendant l'analyse, le tableau affiche une animation (cf. `analysis`, exposé plus bas).
  let analysisTotal = $state(0);
  let analysisDone  = $state(0);
  // Chemins en cours d'analyse (anti-doublon si on dépose deux fois les mêmes fichiers).
  const analysisPaths = new Set<string>();
  // Incrémenté quand la liste est vidée : les lots en cours sont alors abandonnés.
  let analysisEpoch = 0;

  type AnalysisOutcome =
    | { ok: true; analysis: FileAnalysis; cleaned: CleanedName }
    | { ok: false; error: string; sizeMb: number };

  /** Construit la ligne « prête » d'un fichier analysé (nom de sortie, préréglage auto, HDR…). */
  function _buildAnalysedFile(path: string, analysis: FileAnalysis, cleaned: CleanedName): AppFile {
    // Si cleaned.hdr est vide (nom de fichier sans tag HDR) mais analysis.hdr_format
    // est rempli (vraies métadonnées ffprobe), on utilise la valeur ffprobe.
    const hdrTag = analysis.hdr_format || cleaned.hdr || "";
    const cleanedWithHdr = { ...cleaned, hdr: hdrTag };

    // Règles automatiques : préréglage attribué d'après la source (résolution, codec).
    // Le type de contenu (film / série / animé) fait aussi partie des critères : il vient
    // de l'analyse + du nom nettoyé.
    const contentKind = detectProfileKey({
      audio_langs:   analysis.audio_langs,
      filename:      analysis.filename,
      path,
      duration_secs: analysis.duration_secs,
      cleaned:       cleanedWithHdr,
      format_tags:   analysis.format_tags,
    });
    const autoPresetId = prefs.autoPresetFor(analysis.streams, contentKind);
    // Pas de `hdrFormat` ici (le HDR vient de `cleanedWithHdr`). Aucune sélection par fichier à ce
    // stade : langues de la règle de pistes si une correspond, sinon les globales.
    // Règles de pistes du préréglage attribué (sinon globales).
    const trackRules = prefs.trackRulesFor(autoPresetId);
    const trackRule = trackRules.enabled
      ? trackRuleSelection(analysis.streams, contentKind, trackRules.rules, true)
      : null;
    const wantedAudio = expandAllLangs(trackRule?.audio ? new Set(trackRule.audio) : getSelAudio(), presentLangsOf(analysis.streams, "audio", audioOverrides[path]));
    const wantedSubs = expandAllLangs(trackRule?.subs ? new Set(trackRule.subs) : getSelSubs(), presentLangsOf(analysis.streams, "subtitle", subOverrides[path]));
    const outExt = outputExtOf(prefs.settingsFor(autoPresetId ?? undefined).container);
    const outName = isPersonal(analysis) ? originalNameOf(analysis.filename) : computeFileOutputName(prefs, {
      filename:        analysis.filename,
      cleaned:         cleanedWithHdr,
      streams:         analysis.streams,
      presetId:        autoPresetId ?? undefined,
      selAudio:        resolveUnmatchedLangs(analysis.streams, "audio", wantedAudio, audioOverrides[path], trackEdits[path]).langs,
      selSubs:         _keepsUnmatchedSubs(wantedSubs, [])
        ? resolveUnmatchedLangs(analysis.streams, "subtitle", wantedSubs, subOverrides[path], trackEdits[path]).langs
        : wantedSubs,
      audioOverrides:  audioOverrides[path],
      subOverrides:    subOverrides[path],
      regionOverrides: regionOverrides[path],
      kind:            detectMediaKind(cleanedWithHdr, isAnimeFile({
        audio_langs:   analysis.audio_langs,
        filename:      analysis.filename,
        duration_secs: analysis.duration_secs,
        cleaned:       cleanedWithHdr,
      })),
      outputExt:       outExt,
    });

    return {
      ...analysis,
      path,
      status: "ready",
      output_name: outName,
      output_ext: outExt,
      cleaned: cleanedWithHdr,
      sub_extract_status: "none",
      hdr_format:      hdrTag,
      color_primaries: analysis.color_primaries,
      color_transfer:  analysis.color_transfer,
      color_space:     analysis.color_space,
      external_subs: [],
      ...(autoPresetId ? { preset_id: autoPresetId, preset_auto: true } : {}),
    };
  }

  /** Ligne affichée pour un fichier dont l'analyse a échoué. */
  function _buildFailedFile(path: string, error: string, sizeMb: number): AppFile {
    return {
      path,
      filename: baseName(path),
      size_mb: sizeMb,
      duration_secs: 0,
      fps: 25,
      audio_langs: [],
      sub_langs: [],
      streams: [],
      status: "error",
      analysis_error: error,
      output_name: baseName(path).replace(/\.[^.]+$/, ""),
      output_ext: /\.[^.]+$/.exec(baseName(path))?.[0] ?? "", // rien ne sera produit : la liste montre le nom d'origine
      sub_extract_status: "none",
      external_subs: [],
    };
  }

  /** Abandonne toutes les analyses en cours : le lot n'est pas ajouté, aucun nouvel ffprobe n'est lancé. */
  function _abortAnalysis() {
    analysisEpoch++;
    analysisPaths.clear();
    analysisTotal = 0;
    analysisDone  = 0;
    _resetKindLookup();
  }

  /** Annule l'analyse en cours (bouton « Annuler » du tableau). Les fichiers du lot ne sont pas ajoutés. */
  function cancelAnalysis() {
    if (analysisTotal === 0) return;
    const left = analysisTotal - analysisDone;
    _abortAnalysis();
    _log(`Analyse annulée (${left} fichier${left > 1 ? "s" : ""} non analysé${left > 1 ? "s" : ""}) — aucun fichier du lot ajouté`, "warn");
    void _startKindLookup();   // les recherches en vol de l'époque précédente sont abandonnées : on relance celles des fichiers déjà listés
  }

  /** Lit un fichier (pistes, durée, nom proposé) et l'écrit au journal. Ne lève jamais : l'échec porte sa cause. */
  async function _analyse(path: string): Promise<AnalysisOutcome> {
    const name = baseName(path);
    try {
      const analysis = await invoke<FileAnalysis>("analyze_file", { path });
      const cleaned = await invoke<CleanedName>("clean_filename", {
        raw: analysis.filename,
        audioLangs: analysis.audio_langs,
        subLangs: analysis.sub_langs,
      });
      const dur   = formatDuration(analysis.duration_secs);
      const size  = formatMb(analysis.size_mb);
      const audio = analysis.audio_langs.map((l) => l.toUpperCase()).join("+") || "—";
      const subs  = analysis.sub_langs.map((l) => l.toUpperCase()).join("+") || "aucun";
      _log(
        `Analysé : ${analysis.filename} — ${size}${dur ? `, ${dur}` : ""}, audio [${audio}], sous-titres [${subs}]`,
        "info",
      );
      return { ok: true, analysis, cleaned };
    } catch (e) {
      const error = errorText(e);
      _log(`Fichier illisible : ${name} — ${explainAnalysisError(error, path).message} (${error})`, "error");
      const sizeMb = await invoke<number | null>("file_size_mb", { path }).catch(() => null);
      return { ok: false, error, sizeMb: typeof sizeMb === "number" ? sizeMb : 0 };
    }
  }

  async function addFiles(paths: string[]) {
    const text = ignoredNotice(paths);
    if (text) {
      const refused = paths.filter((p) => !isSupportedVideo(p));
      notice.show(text);
      _log(`${text} (${refused.slice(0, 5).map(baseName).join(", ")}${refused.length > 5 ? "…" : ""})`, "warn");
    }
    const known = new Set(files.map((f) => f.path));
    const valid = [
      ...new Set(
        paths.filter(
          (p) => isSupportedVideo(p) && !known.has(p) && !analysisPaths.has(p),
        ),
      ),
    ];
    if (valid.length === 0) return;
    if (valid.length === 1)
      _log(`Ajout : ${baseName(valid[0])}`, "info");
    else
      _log(`Ajout de ${valid.length} fichiers…`, "info");

    const epoch = analysisEpoch;
    valid.forEach((p) => analysisPaths.add(p));
    analysisTotal += valid.length;

    const outcomes = new Map<string, AnalysisOutcome>();

    // Analyser tous les fichiers, avec au plus MAX_CONCURRENT_ANALYSIS
    // analyses ffprobe en vol simultanément (voir runWithConcurrency).
    // Aucune écriture dans `files` ici : on ne fait que remplir `outcomes`.
    await runWithConcurrency(valid, MAX_CONCURRENT_ANALYSIS, async (path) => {
      // Analyse annulée (ou liste vidée) : on ne lance plus de nouveau ffprobe pour ce lot.
      if (epoch !== analysisEpoch) return;
      outcomes.set(path, await _analyse(path));
      if (epoch === analysisEpoch) analysisDone++;
    });

    // La liste a été vidée pendant l'analyse : ce lot n'a plus de raison d'être ajouté.
    if (epoch !== analysisEpoch) return;

    const analysed = [...outcomes.values()].flatMap((o) => (o.ok ? [o.analysis] : []));
    for (const l of unmatchedAudioLogs(analysed, getSelAudio())) _log(l.msg, l.level);

    // Ajout du lot en une seule écriture, dans l'ordre demandé (pas dans l'ordre d'arrivée).
    const present = new Set(files.map((f) => f.path));
    const added: AppFile[] = [];
    for (const path of valid) {
      if (present.has(path)) continue;
      const out = outcomes.get(path);
      if (!out) continue;
      added.push(out.ok ? _buildAnalysedFile(path, out.analysis, out.cleaned) : _buildFailedFile(path, out.error, out.sizeMb));
    }

    valid.forEach((p) => analysisPaths.delete(p));
    files = [...files, ...added];
    rebuildLangs();
    // Verdicts de la base : en arrière-plan, l'analyse n'attend jamais le réseau.
    void _startKindLookup();
    // Plus aucun lot en cours : on remet les compteurs à zéro (l'animation disparaît).
    if (analysisPaths.size === 0) {
      analysisTotal = 0;
      analysisDone  = 0;
    }
  }

  /**
   * Relit des fichiers illisibles (téléchargement terminé entre-temps, disque rebranché…). Chacun garde sa place dans
   * la liste ; ceux qui restent illisibles reprennent leur état d'erreur, avec la nouvelle cause.
   */
  async function retryAnalysis(paths: readonly string[]) {
    const wanted = new Set(paths);
    const targets = files.filter((f) => wanted.has(f.path) && isUnreadable(f)).map((f) => f.path);
    if (targets.length === 0) return;
    const epoch = analysisEpoch;
    const targeted = new Set(targets);
    files = files.map((f) => (targeted.has(f.path) ? { ...f, status: "analysing" as const } : f));
    const outcomes = new Map<string, AnalysisOutcome>();
    await runWithConcurrency(targets, MAX_CONCURRENT_ANALYSIS, async (path) => {
      outcomes.set(path, await _analyse(path));
    });
    // Fichier retiré de la liste pendant la lecture : rien à remettre. Liste remplacée : les nouvelles lignes font foi.
    files = files.map((f) => {
      const out = targeted.has(f.path) && f.status === "analysing" ? outcomes.get(f.path) : undefined;
      if (!out) return f;
      return out.ok ? _buildAnalysedFile(f.path, out.analysis, out.cleaned) : _buildFailedFile(f.path, out.error, out.sizeMb);
    });
    rebuildLangs();
    if (epoch === analysisEpoch) void _startKindLookup();
  }

  // ─── Suppression ─────────────────────────────────────────────────────────

  /** Oublie tout l'état propre aux fichiers retirés (sinon un fichier réajouté retrouve d'anciennes corrections). */
  function _dropFileState(gone: ReadonlySet<string>) {
    const dropMap = <V>(m: Map<string, V>) => {
      if (![...gone].some((p) => m.has(p))) return m;
      const next = new Map(m);
      for (const p of gone) next.delete(p);
      return next;
    };
    const dropRec = <V>(r: Record<string, V>) => {
      if (![...gone].some((p) => p in r)) return r;
      const next = { ...r };
      for (const p of gone) delete next[p];
      return next;
    };
    fileSelAudio    = dropMap(fileSelAudio);
    fileSelSubs     = dropMap(fileSelSubs);
    audioOverrides  = dropRec(audioOverrides);
    subOverrides    = dropRec(subOverrides);
    regionOverrides = dropRec(regionOverrides);
    trackEdits      = dropRec(trackEdits);
  }

  /**
   * Le fichier a été renommé sur le disque (mode « renommage seul ») : même entrée, nouveau chemin. Les réglages
   * propres au fichier (pistes, langues, sélections) suivent le nouveau chemin.
   */
  function renamePaths(pairs: ReadonlyMap<string, string>) {
    if (pairs.size === 0) return;
    const to = (p: string) => pairs.get(p) ?? p;
    files = files.map((f) => (pairs.has(f.path) ? { ...f, path: to(f.path), filename: baseName(to(f.path)) } : f));
    const reSet = (s: Set<string>) => ([...s].some((p) => pairs.has(p)) ? new Set([...s].map(to)) : s);
    const reMap = <V>(m: Map<string, V>) => ([...m.keys()].some((p) => pairs.has(p)) ? new Map([...m].map(([k, v]) => [to(k), v] as const)) : m);
    const reRec = <V>(r: Record<string, V>) =>
      (Object.keys(r).some((p) => pairs.has(p)) ? Object.fromEntries(Object.entries(r).map(([k, v]) => [to(k), v])) as Record<string, V> : r);
    selectedForExtraction = reSet(selectedForExtraction);
    selectedForEncoding   = reSet(selectedForEncoding);
    selectedForState      = reSet(selectedForState);
    fileSelAudio    = reMap(fileSelAudio);
    fileSelSubs     = reMap(fileSelSubs);
    audioOverrides  = reRec(audioOverrides);
    subOverrides    = reRec(subOverrides);
    regionOverrides = reRec(regionOverrides);
    trackEdits      = reRec(trackEdits);
  }

  function removeFile(path: string) {
    markUserEmptied();
    const f = files.find((f) => f.path === path);
    if (f) _log(`Retiré : ${f.filename}`, "info");
    files = files.filter((f) => f.path !== path);

    selectedForExtraction = without(selectedForExtraction, path);
    selectedForEncoding   = without(selectedForEncoding, path);
    selectedForState      = without(selectedForState, path);
    _dropFileState(new Set([path]));
    rebuildLangs();
  }

  /**
   * Retire plusieurs fichiers en un seul passage (O(n)) : une seule écriture par état réactif,
   * un seul recalcul des langues et un seul message de log. Appeler `removeFile` en boucle
   * est quadratique et fige l'interface dès quelques centaines de fichiers.
   */
  function removeFiles(paths: string[]) {
    if (paths.length === 0) return;
    markUserEmptied();
    const gone = new Set(paths);
    const before = files.length;
    files = files.filter((f) => !gone.has(f.path));
    const removed = before - files.length;
    if (removed === 0) return;

    const prune = (set: Set<string>) => {
      if (set.size === 0) return set;
      let hit = false;
      for (const p of set) if (gone.has(p)) { hit = true; break; }
      if (!hit) return set;
      const next = new Set<string>();
      for (const p of set) if (!gone.has(p)) next.add(p);
      return next;
    };
    selectedForExtraction = prune(selectedForExtraction);
    selectedForEncoding   = prune(selectedForEncoding);
    selectedForState      = prune(selectedForState);
    _dropFileState(gone);

    rebuildLangs();
    _log(removed === 1 ? "Retiré : 1 fichier" : `Retirés : ${removed} fichiers`, "info");
  }

  // ─── Sélection de langues globales ───────────────────────────────────────

  function toggleAudioLang(lang: string) {
    const s = toggled(expandAllLangs(getSelAudio(), audioLangs), lang);
    selAudioOverride = s;
    refreshOutputNames();
    _log(`Piste audio : ${langName(lang)} ${s.has(lang) ? "activée" : "désactivée"}`, "info");
  }

  function toggleSubLang(lang: string) {
    const s = toggled(expandAllLangs(getSelSubs(), subLangs), lang);
    selSubsOverride = s;
    refreshOutputNames();
    _log(`Sous-titres : ${langName(lang)} ${s.has(lang) ? "activés" : "désactivés"}`, "info");
  }

  // ─── Sélection de langues par fichier ─────────────────────────────────────

  function setFileLangSel(path: string, audio: Set<string> | null, subs: Set<string> | null) {
    setBatchFileLangSel([path], audio, subs);
  }

  function setBatchFileLangSel(
    paths: string[],
    audio: Set<string> | null,
    subs: Set<string> | null,
  ) {
    if (audio !== null) {
      const m = new Map(fileSelAudio);
      for (const path of paths) {
        if (audio.size === 0) m.delete(path); else m.set(path, audio);
      }
      fileSelAudio = m;
    }
    if (subs !== null) {
      const m = new Map(fileSelSubs);
      for (const path of paths) {
        if (subs.size === 0) m.delete(path); else m.set(path, subs);
      }
      fileSelSubs = m;
    }
    refreshOutputNames();
  }

  /** Garde tous les sous-titres de ces fichiers (choix à la main, valable même si le réglage est strict). */
  function keepAllSubs(paths: readonly string[]) {
    const wanted = new Set(paths);
    const m = new Map(fileSelSubs);
    for (const f of files) {
      if (!wanted.has(f.path)) continue;
      const langs = f.streams.filter((s) => s.codec_type === "subtitle").map((s) => subOverrides[f.path]?.[String(s.index)] ?? s.language);
      if (langs.length > 0) m.set(f.path, new Set(langs));
    }
    fileSelSubs = m;
    refreshOutputNames();
  }

  // ─── Préréglage d'encodage par fichier ────────────────────────────────────

  /**
   * Attribue le préréglage `presetId` (null = réglages globaux) aux fichiers
   * `paths`. Les fichiers non éligibles sont ignorés. Retourne le nombre de
   * fichiers réellement modifiés.
   */
  function setFilePreset(paths: string[], presetId: string | null): number {
    const r = assignFilePreset(files, paths, presetId);
    files = r.files;
    if (r.changed > 0) refreshOutputNames();
    return r.changed;
  }

  /** Donne aux fichiers `paths` leurs propres paramètres d'encodage (voir `assignFileSettings`). */
  function setFileSettings(paths: string[], settingsOf: (f: AppFile) => EncodeSettings): number {
    const r = assignFileSettings(files, paths, settingsOf);
    files = r.files;
    if (r.changed > 0) refreshOutputNames();
    return r.changed;
  }

  /** « Revenir au préréglage » : retire les paramètres propres de `paths`. */
  function resetFileSettings(paths: string[]): number {
    const r = clearFileSettings(files, paths, autoPresetFor);
    files = r.files;
    if (r.changed > 0) refreshOutputNames();
    return r.changed;
  }

  /** « Rendre aux règles » : les préréglages choisis à la main de `paths` repassent sous l'attribution automatique. */
  function releaseFilePresets(paths: string[]): number {
    const r = releaseToAuto(files, paths, autoPresetFor);
    files = r.files;
    if (r.changed > 0) refreshOutputNames();
    return r.changed;
  }

  // ─── Dossier de sortie par fichier ────────────────────────────────────────

  /** Dossier de sortie propre aux fichiers `paths` (null = dossier global). Retourne le nombre de fichiers modifiés. */
  function setFileOutputDir(paths: string[], dir: string | null): number {
    const r = assignFileOutputDir(files, paths, dir);
    files = r.files;
    return r.changed;
  }

  // ─── Tri en bibliothèque par fichier ──────────────────────────────────────

  /**
   * Surcharge du tri en bibliothèque pour `paths` : « auto » (règles globales), « off » (jamais trié) ou
   * « custom » (dossier `dir` imposé, absolu). Retourne le nombre de fichiers modifiés.
   */
  function setFileLibrary(paths: string[], mode: LibraryFileMode, dir: string | null = null): number {
    const r = assignFileLibrary(files, paths, mode, dir);
    files = r.files;
    return r.changed;
  }

  /** Affecte à la main un type personnalisé de bibliothèque à `paths` (`null` = détection normale). */
  function setFileLibraryType(paths: string[], typeId: LibraryCustomTypeId | null): number {
    const r = assignFileLibraryType(files, paths, typeId);
    files = r.files;
    return r.changed;
  }

  // ─── Type de contenu (film / série / animé) ──────────────────────────────

  const autoPresetFor = (streams: AppFile["streams"], kind: Parameters<typeof prefs.autoPresetFor>[1]) =>
    prefs.autoPresetFor(streams, kind);

  /**
   * Force le type de contenu de `paths` (null = retour à la détection automatique).
   *
   * Corrige les fichiers que la détection a mal classés. Si le préréglage du fichier vient des
   * règles automatiques (ou s'il n'en a pas), les règles sont rejouées avec le nouveau type ;
   * un préréglage choisi à la main n'est jamais touché.
   * Retourne le nombre de fichiers dont le type ET/OU le préréglage a changé.
   */
  function setContentKind(
    paths: string[],
    kind: MediaKind | null,
  ): { changed: number; presetChanged: number } {
    const r = assignContentKind(files, paths, kind ?? null, autoPresetFor);
    files = r.files;
    if (r.changed > 0) refreshOutputNames();
    return { changed: r.changed, presetChanged: r.presetChanged };
  }

  /** « Vidéo personnelle » : choisie (true), écartée (false) ou reconnue au nom (null). Retourne le nombre de fichiers modifiés. */
  function setPersonal(paths: string[], value: boolean | null): number {
    const r = assignPersonal(files, paths, value, canSetContentKind);
    files = r.files;
    if (r.changed > 0) refreshOutputNames();
    return r.changed;
  }

  /**
   * Force « animation » (true) ou « prise de vue réelle » (false) pour `paths`, ou rétablit la détection
   * automatique (null). Ne change que le profil de préréglage : le nommage et l'audio par défaut gardent
   * le type film / série / animé. Un préréglage choisi à la main n'est jamais touché.
   * Retourne le nombre de fichiers modifiés et dont le préréglage a changé.
   */
  function setAnimation(
    paths: string[],
    value: boolean | null,
  ): { changed: number; presetChanged: number } {
    const r = assignAnimation(files, paths, value ?? null, autoPresetFor);
    files = r.files;
    if (r.changed > 0) refreshOutputNames();
    return { changed: r.changed, presetChanged: r.presetChanged };
  }

  /**
   * Rejoue l'attribution automatique (liste de règles : type de contenu, source) sur les
   * fichiers déjà dans la liste. À appeler quand un réglage d'attribution change, pour que le tableau
   * reflète tout de suite le nouveau résultat. Ne touche ni aux préréglages choisis à la main, ni aux
   * fichiers en file / en cours / terminés. Retourne le nombre de fichiers dont le préréglage a changé.
   */
  function reapplyAutoPresets(): number {
    const r = reapplyAuto(files, autoPresetFor);
    files = r.files;
    if (r.changed > 0) refreshOutputNames();
    return r.changed;
  }

  /** Retire un préréglage supprimé de tous les fichiers qui l'utilisaient. */
  /** Fichiers qui utilisent `presetId` (à garder pour annuler une suppression de préréglage). */
  function presetRefs(presetId: string): PresetRef[] { return presetRefsOf(files, presetId); }
  /** Annule clearPresetRefs (voir restorePresetRefs). */
  function restorePresetRefs(presetId: string, refs: PresetRef[]): number {
    const r = restorePresetRefsPure(files, presetId, refs);
    files = r.files;
    if (r.changed > 0) refreshOutputNames();
    return r.changed;
  }

  function clearPresetRefs(presetId: string): number {
    const r = dropPresetRefs(files, presetId);
    files = r.files;
    if (r.changed > 0) refreshOutputNames();
    return r.changed;
  }

  function clearFileLangSel(path: string) {
    const ma = new Map(fileSelAudio); ma.delete(path);
    const ms = new Map(fileSelSubs);  ms.delete(path);
    fileSelAudio = ma;
    fileSelSubs  = ms;
    refreshOutputNames();
  }

  // ─── Overrides streams ────────────────────────────────────────────────────

  function setAudioOverride(filePath: string, streamIndex: number, newLang: string) {
    audioOverrides = {
      ...audioOverrides,
      [filePath]: { ...(audioOverrides[filePath] ?? {}), [streamIndex]: newLang },
    };
    const name = files.find((f) => f.path === filePath)?.filename ?? filePath;
    _log(`Override audio stream ${streamIndex} → ${newLang.toUpperCase()} sur ${name}`, "info");
    refreshOutputNames();
  }

  /**
   * Force la région d'une piste audio ("FR", "CA", ou "" = aucune région).
   * N'affecte QUE le nom de sortie : `audioOverrides` (donc les métadonnées
   * ffmpeg) n'est jamais touché, et la région n'est pas envoyée à l'encodage.
   */
  function setRegionOverride(filePath: string, streamIndex: number, region: string) {
    regionOverrides = {
      ...regionOverrides,
      [filePath]: { ...(regionOverrides[filePath] ?? {}), [streamIndex]: region.toUpperCase() },
    };
    const name = files.find((f) => f.path === filePath)?.filename ?? filePath;
    _log(`Région de la piste ${streamIndex} → ${region ? region.toUpperCase() : "aucune"} sur ${name}`, "info");
    refreshOutputNames();
  }

  /** Retire la région forcée d'UNE piste (retour à la détection automatique). */
  function clearRegionOverride(filePath: string, streamIndex: number) {
    const cur = regionOverrides[filePath];
    if (!cur || !(streamIndex in cur)) return;
    const { [streamIndex]: _removed, ...rest } = cur;
    regionOverrides = { ...regionOverrides, [filePath]: rest };
    refreshOutputNames();
  }

  /** Supprime les régions forcées d'un fichier (ou de tous si `filePath` est omis). */
  function clearRegionOverrides(filePath?: string) {
    if (filePath === undefined) {
      regionOverrides = {};
    } else {
      const { [filePath]: _removed, ...rest } = regionOverrides;
      regionOverrides = rest;
    }
    refreshOutputNames();
  }

  // ─── Corrections manuelles de pistes (panneau « Pistes ») ─────────────────

  /**
   * Remplace les corrections de pistes d'un fichier (ordre, titres, drapeaux).
   * Une valeur vide (rien de corrigé) retire l'entrée : le fichier retombe sur les règles auto.
   * Le nom de sortie est recalculé (une piste décochée n'y figure plus) ; un nom édité à la main est conservé.
   */
  function setFileTrackEdits(filePath: string, edits: FileTrackEdits) {
    if (isEmptyTrackEdits(edits)) {
      clearFileTrackEdits(filePath);
      return;
    }
    trackEdits = { ...trackEdits, [filePath]: cloneTrackEdits(edits) };
    const name = files.find((f) => f.path === filePath)?.filename ?? filePath;
    _log(`Pistes corrigées à la main sur ${name}`, "info");
    refreshOutputNames();
  }

  function clearFileTrackEdits(filePath: string) {
    if (!(filePath in trackEdits)) return;
    const { [filePath]: _removed, ...rest } = trackEdits;
    trackEdits = rest;
    refreshOutputNames();
  }

  // ─── Chapitres édités (fenêtre « Chapitres » de la fiche fichier) ─────────

  /**
   * Remplace les chapitres de SORTIE d'un fichier (renommés, supprimés ou générés).
   * `null`, ou une liste identique à celle de la source, rétablit les chapitres d'origine.
   * Stocké sur le fichier (donc persisté avec la session) ; sans effet sur le nom de sortie.
   * Refusé hors statut « prêt » : un fichier en file ou en cours d'encodage ne doit plus bouger.
   */
  function setFileChapters(filePath: string, chapters: ChapterInfo[] | null): boolean {
    const f = files.find((x) => x.path === filePath);
    if (!f || f.status !== "ready") return false;
    const next = chapters === null ? null : editedChapters(chapters, f.chapters, f.duration_secs);
    if (next === null && f.custom_chapters == null) return true;
    files = files.map((x) =>
      x.path === filePath ? { ...x, custom_chapters: next === null ? undefined : cloneChapters(next) } : x,
    );
    _log(
      next === null
        ? `Chapitres d'origine rétablis sur ${f.filename}`
        : `Chapitres édités sur ${f.filename} (${next.length})`,
      "info",
    );
    return true;
  }

  // ─── Corrections recopiées sur les fichiers de même structure ─────────────

  /** Corrections propres à un fichier (vide = il suit les réglages globaux). */
  function correctionsOf(path: string): FileCorrections {
    const f = files.find((x) => x.path === path);
    if (!f) return {};
    return collectCorrections(f, { fileSelAudio, fileSelSubs, audioOverrides, subOverrides, regionOverrides, trackEdits });
  }

  /** Fichiers que « appliquer aux fichiers de même structure » modifierait depuis `path`. */
  function similarFiles(path: string): AppFile[] {
    const src = files.find((x) => x.path === path);
    return src ? findSameStructure(src, files, canSetContentKind) : [];
  }

  /** Aperçu de « appliquer aux fichiers de même structure » : cibles, fichiers ignorés (et pourquoi). */
  function similarPlan(path: string): SimilarPlan {
    const src = files.find((x) => x.path === path);
    return src ? planSameStructure(src, files, canSetContentKind) : { targets: [], blocked: [], different: [] };
  }

  /**
   * Recopie les corrections de `sourcePath` sur chaque fichier de même structure (mêmes pistes audio /
   * sous-titres, mêmes index, mêmes codecs et langues), analysé et pas encore en file ni encodé.
   * `onlyPaths` restreint la copie à ces fichiers (ceux que l'aperçu a laissés cochés).
   *
   * Seules les catégories corrigées sur la source sont recopiées : une catégorie intacte sur la
   * source laisse celle des cibles telle quelle. Une catégorie recopiée REMPLACE celle de la cible.
   *
   * Chapitres : copiés par défaut quand la source en a d'édités ; `options.chapters === false` les laisse
   * de côté. Leurs timecodes sont replacés sur la durée de chaque cible selon `options.chapterMode`
   * (épisodes de durées différentes) ; un chapitre qui sortirait du fichier est écarté.
   */
  function applyCorrectionsToSimilar(
    sourcePath: string,
    onlyPaths?: readonly string[],
    options: SimilarOptions = {},
  ): {
    targets: number;
    labels: string[];
    presetChanged: number;
    chaptersDropped: number;
  } {
    const c = correctionsOf(sourcePath);
    if (options.chapters === false) { delete c.chapters; delete c.chaptersDuration; }
    const allowed = onlyPaths ? new Set(onlyPaths) : null;
    const paths = similarFiles(sourcePath)
      .filter((f) => !allowed || allowed.has(f.path))
      .map((f) => f.path);
    const labels = correctionLabels(c);
    if (paths.length === 0 || !hasCorrections(c)) return { targets: 0, labels, presetChanged: 0, chaptersDropped: 0 };

    const spread = <T>(rec: Record<string, T>, value: T | undefined, clone: (v: T) => T) =>
      value === undefined ? rec : { ...rec, ...Object.fromEntries(paths.map((p) => [p, clone(value)])) };

    if (c.audioOverrides) audioOverrides = spread(audioOverrides, c.audioOverrides, (v) => ({ ...v }));
    if (c.subOverrides)   subOverrides   = spread(subOverrides,   c.subOverrides,   (v) => ({ ...v }));
    if (c.regionOverrides) regionOverrides = spread(regionOverrides, c.regionOverrides, (v) => ({ ...v }));
    if (c.trackEdits) {
      // Les décalages de synchro propres à chaque cible sont conservés (la copie ne porte pas ceux de la source).
      const incoming = c.trackEdits;
      trackEdits = {
        ...trackEdits,
        ...Object.fromEntries(paths.map((p) => [p, keepSyncDelays(cloneTrackEdits(incoming), trackEdits[p])])),
      };
    }

    if (c.selAudio || c.selSubs) {
      const aud = c.selAudio ? new Map(fileSelAudio) : fileSelAudio;
      const sub = c.selSubs ? new Map(fileSelSubs) : fileSelSubs;
      for (const p of paths) {
        if (c.selAudio) aud.set(p, new Set(c.selAudio));
        if (c.selSubs) sub.set(p, new Set(c.selSubs));
      }
      fileSelAudio = aud;
      fileSelSubs = sub;
    }

    let presetChanged = 0;
    if (c.contentKind) presetChanged += setContentKind(paths, c.contentKind).presetChanged;
    if (typeof c.animation === "boolean") presetChanged += setAnimation(paths, c.animation).presetChanged;

    let chaptersDropped = 0;
    if (c.chapters) {
      const chapters = c.chapters;
      const mode = options.chapterMode ?? DEFAULT_CHAPTER_COPY_MODE;
      const srcDuration = c.chaptersDuration ?? 0;
      const wanted = new Set(paths);
      files = files.map((f) => {
        if (!wanted.has(f.path)) return f;
        const moved = transferChapters(chapters, srcDuration, f.duration_secs, mode);
        chaptersDropped += moved.dropped;
        // `editedChapters` renvoie null quand le résultat redonne les chapitres de la cible : rien d'édité.
        const next = editedChapters(moved.chapters, f.chapters, f.duration_secs);
        return { ...f, custom_chapters: next === null ? undefined : cloneChapters(next) };
      });
    }

    refreshOutputNames();
    return { targets: paths.length, labels, presetChanged, chaptersDropped };
  }

  function setSubOverride(filePath: string, streamIndex: number, newLang: string) {
    subOverrides = {
      ...subOverrides,
      [filePath]: { ...(subOverrides[filePath] ?? {}), [streamIndex]: newLang },
    };
    const name = files.find((f) => f.path === filePath)?.filename ?? filePath;
    _log(`Override sous-titre stream ${streamIndex} → ${newLang.toUpperCase()} sur ${name}`, "info");
    refreshOutputNames();
  }

  function setGlobalCodecOverride(sourceCodec: string, targetCodec: string) {
    globalCodecOverride = { ...globalCodecOverride, [sourceCodec]: targetCodec };
    _log(`Codec audio : toutes les pistes ${sourceCodec.toUpperCase()} → ${targetCodec}`, "info");
  }

  // ─── Renommage manuel ─────────────────────────────────────────────────────

  function renameFile(path: string, newName: string) {
    const f = files.find((f) => f.path === path);
    if (f) _log(`Renommé : ${f.output_name} → ${newName}`, "info");
    // Nom validé à la main : un verdict distant tardif ne le recalcule plus (valider le même nom n'est pas une édition).
    files = mapFile(files, path, (f) =>
      ({ ...f, output_name: newName, ...(newName !== f.output_name || f.output_name_edited ? { output_name_edited: true } : {}) }));
  }

  // ─── Réordonnancement manuel (drag & drop des lignes) ──────────────────────

  function reorderFiles(fromPath: string, toPath: string) {
    const next = reorder(files, fromPath, toPath);
    if (next !== files) files = next;
  }

  /** Impose l'ordre de `paths` (le reste suit, ordre inchangé) — ex. figer un tri affiché. */
  function setFileOrder(paths: string[]) {
    const byPath = new Map(files.map((f) => [f.path, f]));
    const seen = new Set(paths);
    const head = paths.map((p) => byPath.get(p)).filter((f): f is AppFile => !!f);
    files = [...head, ...files.filter((f) => !seen.has(f.path))];
  }

  // ─── Sélections extraction ────────────────────────────────────────────────

  function setExtractSelectionMode(value: boolean) {
    extractSelectionMode = value;
    if (!value) selectedForExtraction = new Set();
  }
  function toggleExtractSelection(path: string) { selectedForExtraction = toggled(selectedForExtraction, path); }
  function setExtractSelection(paths: string[])  { selectedForExtraction = new Set(paths); }
  function clearExtractSelection()               { selectedForExtraction = new Set(); }

  // ─── Sélections encodage ──────────────────────────────────────────────────

  function setEncodeSelectionMode(value: boolean) {
    encodeSelectionMode = value;
    if (!value) { selectedForEncoding = new Set(); selectedForState = new Set(); }
  }
  function toggleEncodeSelection(path: string) { selectedForEncoding = toggled(selectedForEncoding, path); }
  function setEncodeSelection(paths: string[])   { selectedForEncoding = new Set(paths); }
  // « Aucun » / désélectionner tout vide aussi les fichiers non prêts cochés.
  function clearEncodeSelection()                { selectedForEncoding = new Set(); selectedForState = new Set(); }

  // ─── Sélection des fichiers non prêts (actions groupées) ──────────────────

  function toggleStateSelection(path: string) { selectedForState = toggled(selectedForState, path); }
  function setStateSelection(paths: string[])    { selectedForState = new Set(paths); }
  function clearStateSelection()                 { selectedForState = new Set(); }

  // ─── Sous-titres externes ─────────────────────────────────────────────────

  function addExternalSub(filePath: string, track: ExternalSubtitleTrack) {
    const file = files.find((f) => f.path === filePath);
    if (!file) return;
    // Éviter les doublons (même chemin de fichier)
    if (file.external_subs.some((s) => s.path === track.path)) return;
    files = mapFile(files, filePath, (f) => ({ ...f, external_subs: [...f.external_subs, track] }));
    refreshOutputNames();
    _log(`Sous-titre externe ajouté : ${baseName(track.path)} (${track.language.toUpperCase()}) sur ${file.filename}`, "info");
  }

  function updateExternalSubLang(filePath: string, trackPath: string, lang: string) {
    files = patchExternalSub(files, filePath, trackPath, { language: lang });
    refreshOutputNames();
  }

  function updateExternalSubTitle(filePath: string, trackPath: string, title: string) {
    files = patchExternalSub(files, filePath, trackPath, { title });
  }

  /** Décalage de synchronisation d'une piste externe, en ms (arrondi ; non fini → 0). */
  function updateExternalSubOffset(filePath: string, trackPath: string, offsetMs: number) {
    files = patchExternalSub(files, filePath, trackPath, { offset_ms: normalizeOffsetMs(offsetMs) });
  }

  /** Règle une piste externe. « Par défaut » est exclusif : les autres pistes externes du fichier le perdent. */
  function updateExternalSub(filePath: string, trackPath: string, patch: Partial<Omit<ExternalSubtitleTrack, "path">>) {
    if (patch.default) clearExternalSubDefaults(filePath);
    files = patchExternalSub(files, filePath, trackPath, patch);
    if (patch.language !== undefined) refreshOutputNames();
  }

  /** Une autre piste devient « par défaut » : aucune piste externe ne le reste. */
  function clearExternalSubDefaults(filePath: string) {
    if (!files.find((f) => f.path === filePath)?.external_subs.some((s) => s.default)) return;
    files = mapFile(files, filePath, (f) => ({ ...f, external_subs: f.external_subs.map((s) => (s.default ? { ...s, default: undefined } : s)) }));
  }

  // ─── Studio : coupes et pistes audio externes ─────────────────────────────

  /** Passages retirés du fichier (déjà normalisés par l'écran Couper) ; vide = fichier entier. */
  function setCuts(filePath: string, cuts: readonly CutRange[]) {
    files = mapFile(files, filePath, (f) => ({ ...f, cuts: cuts.length ? cuts.map((c) => ({ ...c })) : undefined }));
  }

  function addExternalAudio(filePath: string, track: ExternalAudioTrack) {
    const file = files.find((f) => f.path === filePath);
    if (!file || (file.external_audios ?? []).some((a) => a.path === track.path)) return;
    files = mapFile(files, filePath, (f) => ({ ...f, external_audios: [...(f.external_audios ?? []), track] }));
    _log(`Piste audio externe ajoutée : ${baseName(track.path)} (${track.language.toUpperCase()}) sur ${file.filename}`, "info");
  }

  function updateExternalAudio(filePath: string, trackPath: string, patch: Partial<Omit<ExternalAudioTrack, "path">>) {
    files = mapFile(files, filePath, (f) => ({
      ...f,
      external_audios: (f.external_audios ?? []).map((a) => (a.path === trackPath ? { ...a, ...patch } : a)),
    }));
  }

  function removeExternalAudio(filePath: string, trackPath: string) {
    files = mapFile(files, filePath, (f) => {
      const next = (f.external_audios ?? []).filter((a) => a.path !== trackPath);
      return { ...f, external_audios: next.length ? next : undefined };
    });
    _log(`Piste audio externe retirée : ${baseName(trackPath)}`, "info");
  }

  function removeExternalSub(filePath: string, trackPath: string) {
    files = mapFile(files, filePath, (f) => ({
      ...f,
      external_subs: f.external_subs.filter((s) => s.path !== trackPath),
    }));
    refreshOutputNames();
    const file = files.find((f) => f.path === filePath);
    _log(`Sous-titre externe retiré : ${baseName(trackPath)}${file ? ` de ${file.filename}` : ""}`, "info");
  }

  // ─── Persistance de la session ────────────────────────────────────────────
  // La liste de fichiers (avec analyses ffprobe, noms de sortie, overrides…) est sauvegardée automatiquement dans
  // localStorage et restaurée au démarrage : logique dans sessionPersist.svelte.ts, format dans sessionModel.

  function _snapshot() {
    return serializeSession({
      files:               $state.snapshot(files) as AppFile[],
      selAudioOverride,
      selSubsOverride,
      fileSelAudio,
      fileSelSubs,
      audioOverrides:      $state.snapshot(audioOverrides),
      subOverrides:        $state.snapshot(subOverrides),
      regionOverrides:     $state.snapshot(regionOverrides),
      trackEdits:          $state.snapshot(trackEdits),
      globalCodecOverride: $state.snapshot(globalCodecOverride),
    });
  }

  /** Range une session relue (voir sessionPersist) : fichiers à la suite, overrides des fichiers disparus écartés. */
  function _applyRestored(data: SavedSession, restored: AppFile[], keep: Set<string>) {
    // Extension relue des réglages : les anciennes sessions l'enregistraient toujours en .mkv.
    files               = [...files, ...restored.map((f) => isNameLocked(f) || isUnreadable(f) ? f : { ...f, output_ext: _extFor(f) })];
    selAudioOverride    = data.selAudioOverride ? new Set(data.selAudioOverride) : null;
    selSubsOverride     = data.selSubsOverride  ? new Set(data.selSubsOverride)  : null;
    // Nettoyage des overrides orphelins (fichiers disparus)
    fileSelAudio        = pruneSetMap(objToMap(data.fileSelAudio), keep);
    fileSelSubs         = pruneSetMap(objToMap(data.fileSelSubs),  keep);
    audioOverrides      = pruneRecord(data.audioOverrides  ?? {}, keep);
    subOverrides        = pruneRecord(data.subOverrides    ?? {}, keep);
    regionOverrides     = pruneRecord(data.regionOverrides ?? {}, keep);
    trackEdits          = pruneRecord(data.trackEdits      ?? {}, keep);
    globalCodecOverride = data.globalCodecOverride ?? {};

    rebuildLangs();
  }

  const { startAutoSave, flushSession, restoreSession, markUserEmptied } = createSessionPersist({
    serialize: _snapshot,
    fileCount: () => files.length,
    currentPaths: () => new Set(files.map((f) => f.path)),
    applyRestored: _applyRestored,
    log: (msg, level) => _log(msg, level),
    addFiles: (paths) => addFiles(paths),
    startKindLookup: () => { void _startKindLookup(); },
  });

  // ─── Reset ────────────────────────────────────────────────────────────────

  function _resetState() {
    _abortAnalysis();
    files                 = [];
    audioLangs            = new Set();
    subLangs              = new Set();
    selAudioOverride      = null;
    selSubsOverride       = null;
    fileSelAudio          = new Map();
    fileSelSubs           = new Map();
    audioOverrides        = {};
    subOverrides          = {};
    regionOverrides       = {};
    trackEdits            = {};
    globalCodecOverride   = {};
    selectedForExtraction = new Set();
    selectedForEncoding   = new Set();
    selectedForState      = new Set();
  }

  /** Vide les données ; les modes de sélection restent. */
  function clearAll() {
    markUserEmptied();
    _resetState();
  }

  /** Vide les données ET sort des modes de sélection. */
  function clearSession() {
    markUserEmptied();
    _resetState();
    extractSelectionMode = false;
    encodeSelectionMode  = false;
  }

  // ─── Instantané de session (annulation de « Vider la session ») ────────────

  /** Copie indépendante de tout l'état de la liste de fichiers. */
  function takeSnapshot(): SessionState {
    return {
      files:                 $state.snapshot(files) as AppFile[],
      audioLangs:            new Set(audioLangs),
      subLangs:              new Set(subLangs),
      selAudioOverride:      selAudioOverride ? new Set(selAudioOverride) : null,
      selSubsOverride:       selSubsOverride  ? new Set(selSubsOverride)  : null,
      fileSelAudio:          cloneSetMap(fileSelAudio),
      fileSelSubs:           cloneSetMap(fileSelSubs),
      audioOverrides:        $state.snapshot(audioOverrides),
      subOverrides:          $state.snapshot(subOverrides),
      regionOverrides:       $state.snapshot(regionOverrides),
      trackEdits:            $state.snapshot(trackEdits),
      globalCodecOverride:   $state.snapshot(globalCodecOverride),
      selectedForExtraction: new Set(selectedForExtraction),
      selectedForEncoding:   new Set(selectedForEncoding),
      selectedForState:      new Set(selectedForState),
    };
  }

  function applySnapshot(s: SessionState) {
    files                 = s.files;
    audioLangs            = new Set(s.audioLangs);
    subLangs              = new Set(s.subLangs);
    selAudioOverride      = s.selAudioOverride ? new Set(s.selAudioOverride) : null;
    selSubsOverride       = s.selSubsOverride  ? new Set(s.selSubsOverride)  : null;
    fileSelAudio          = new Map(s.fileSelAudio);
    fileSelSubs           = new Map(s.fileSelSubs);
    audioOverrides        = s.audioOverrides;
    subOverrides          = s.subOverrides;
    regionOverrides       = s.regionOverrides;
    trackEdits            = s.trackEdits ?? {};
    globalCodecOverride   = s.globalCodecOverride;
    selectedForExtraction = new Set(s.selectedForExtraction);
    selectedForEncoding   = new Set(s.selectedForEncoding);
    selectedForState      = new Set(s.selectedForState ?? []);
  }

  // ─── Exports ──────────────────────────────────────────────────────────────

  return {
    get files()      { return files; },
    set files(v)     { files = v; },  // accès écriture pour encoding.store
    /** Analyse en cours : le lot n'apparaît dans la liste qu'une fois entièrement analysé. */
    get analysis()   { return { active: analysisTotal > 0, done: analysisDone, total: analysisTotal }; },
    get audioLangs() { return audioLangs; },
    get subLangs()   { return subLangs; },
    get selAudio()   { return getSelAudio(); },
    get selSubs()    { return getSelSubs(); },
    get fileSelAudio()   { return fileSelAudio; },
    /** Sélection effective d'un fichier (choix manuel > règle de pistes > globale). */
    audioSelFor,
    subSelFor,
    wantedSubsFor,
    /** Sélection effective et son origine (« manual » | « rule » | « global »). */
    trackSelFor,
    /** Règle de pistes qui s'applique au fichier (interrupteur coupé ou aucune : `ruleIndex` = -1). */
    ruleSelFor,
    get fileSelSubs()    { return fileSelSubs; },
    get audioOverrides() { return audioOverrides; },
    get subOverrides()   { return subOverrides; },
    get regionOverrides() { return regionOverrides; },
    get trackEdits()      { return trackEdits; },
    get globalCodecOverride() { return globalCodecOverride; },

    get selectedForExtraction() { return selectedForExtraction; },
    get extractSelectionMode()  { return extractSelectionMode; },
    get encodeSelectionMode()   { return encodeSelectionMode; },
    get selectedForEncoding()   { return selectedForEncoding; },
    set selectedForEncoding(v)  { selectedForEncoding = v; },
    get selectedForState()      { return selectedForState; },
    set encodeSelectionMode(v)  { encodeSelectionMode = v; },

    setLogger,
    restoreSession,
    startAutoSave,
    flushSession,
    addFiles,
    cancelAnalysis,
    retryAnalysis,
    removeFile,
    removeFiles,
    renamePaths,
    clearAll,
    clearSession,
    takeSnapshot,
    applySnapshot,
    refreshOutputNames,
    previewNameFor,
    copyNameFor,
    trialNameFor,
    nameWithTemplates,
    langInputFor,
    recomputeNames,
    toggleAudioLang,
    toggleSubLang,
    setFileLangSel,
    setBatchFileLangSel,
    keepAllSubs,
    canSetFilePreset,
    setFilePreset,
    canSetFileOutputDir,
    setFileOutputDir,
    canSetFileLibrary,
    setFileLibrary,
    setFileLibraryType,
    canSetContentKind,
    setContentKind,
    setPersonal,
    setAnimation,
    reapplyAutoPresets,
    releaseFilePresets,
    setFileSettings,
    clearFileSettings: resetFileSettings,
    clearPresetRefs,
    presetRefs,
    restorePresetRefs,
    clearFileLangSel,
    setAudioOverride,
    setSubOverride,
    setRegionOverride,
    clearRegionOverride,
    clearRegionOverrides,
    setFileTrackEdits,
    clearFileTrackEdits,
    setFileChapters,
    correctionsOf,
    similarFiles,
    similarPlan,
    applyCorrectionsToSimilar,
    setGlobalCodecOverride,
    renameFile,
    listenKindLookup,
    refreshKinds,
    searchTmdb,
    previewTmdbId,
    applyTmdbIdentification,
    isKindRefreshing,
    isKindPending,
    setDetectionEnabledProbe,
    setCacheLookupProbe,
    reorderFiles,
    setFileOrder,
    setExtractSelectionMode,
    toggleExtractSelection,
    setExtractSelection,
    clearExtractSelection,
    setEncodeSelectionMode,
    toggleEncodeSelection,
    setEncodeSelection,
    clearEncodeSelection,
    toggleStateSelection,
    setStateSelection,
    clearStateSelection,
    addExternalSub,
    updateExternalSubLang,
    updateExternalSub,
    clearExternalSubDefaults,
    updateExternalSubTitle,
    updateExternalSubOffset,
    removeExternalSub,
    setCuts,
    addExternalAudio,
    updateExternalAudio,
    removeExternalAudio,
  };
}

export const filesStore = createFilesStore();