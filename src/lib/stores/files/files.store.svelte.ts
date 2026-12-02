import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { AppFile, FileAnalysis, CleanedName, ChapterInfo, CutRange, ExternalAudioTrack, ExternalSubtitleTrack, MediaKind, LibraryFileMode, LibraryCustomTypeId, FileTrackEdits, KindLookup, RemoteMediaType } from "../types";
import { cloneTrackEdits, isEmptyTrackEdits, keepSyncDelays } from "../encoding/trackEdits";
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
import { detectProfileKey } from "../encoding/contentProfiles";
import { resolveTrackSelection, trackRuleSelection, type TrackKind, type TrackOrigin, type TrackRuleSelection } from "../encoding/autoTracks";
import { detectMediaKind, formatDuration, formatMb, isAnimeFile, langName, sortedLangs } from "../naming";
import { prefs } from "../prefs/prefs.store.svelte";
import { analysisConcurrency, runWithConcurrency } from "./concurrency";
import { applyTrackInclusion, computeFileOutputName, isNameLocked } from "./outputName";
import {
  assignFilePreset,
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
import {
  applyKindLookup,
  buildLookupPlan,
  buildRefreshPlan,
  describeChange,
  LOOKUP_FRONT_TIMEOUT_MS,
  lookupTitleOf,
  type LookupPlan,
} from "./remoteLookup";
import { isKindLookup, isTmdbPreview, type TmdbPreview } from "./remoteKind";
import { detectionHistory } from "../prefs/detectionHistory.svelte";
import { describeLookup, errorEntry, type HistoryCommand, type NewHistoryEntry } from "../prefs/detectionHistory";
import {
  SESSION_KEY,
  SESSION_BACKUP_KEY,
  SAVE_DEBOUNCE_MS,
  backupAction,
  savedFileCount,
  serializeSession,
  parseSession,
  planRestore,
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
  function trackSelFor(f: AppFile, kind: TrackKind): { langs: Set<string>; origin: TrackOrigin } {
    const rule = ruleSelFor(f);
    return kind === "audio"
      ? resolveTrackSelection(fileSelAudio.get(f.path), rule.audio, getSelAudio())
      : resolveTrackSelection(fileSelSubs.get(f.path), rule.subs, getSelSubs());
  }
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
      cleaned:         f.cleaned!,
      streams:         kept.streams,
      presetId:        f.preset_id,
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
      outputExt:       f.output_ext,
    };
  }

  /** Nom de sortie d'un fichier d'après son `cleaned` et les réglages courants. */
  function _nameFor(f: AppFile): string {
    return computeFileOutputName(prefs, _nameInput(f));
  }

  /** Nom de sortie que recevrait `f` avec ce `cleaned` (mêmes règles que le tableau ; ne modifie rien). */
  function previewNameFor(f: AppFile, cleaned: CleanedName): string {
    return _nameFor({ ...f, cleaned });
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
   * Recalcule le nom de sortie des fichiers analysés et non verrouillés.
   * Un nom édité à la main (`output_name_edited`) est conservé, sauf `force: true`
   * (action explicite de l'utilisateur : « Régénérer les noms »), qui l'écrase.
   */
  function refreshOutputNames(opts: { force?: boolean } = {}) {
    const force = opts.force === true;
    files = files.map((f) => {
      if (!f.cleaned || isNameLocked(f)) return f;
      if (f.output_name_edited === true && !force) return f;
      // Le nom est recalculé par les réglages : il n'est plus « édité à la main ».
      const { output_name_edited: _e, ...rest } = f;
      return { ...rest, output_name: _nameFor(f) };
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
  // Le réseau n'est JAMAIS sur le chemin d'analyse : `lookup_kinds` rend la main tout de suite, les
  // verdicts arrivent par événements (`kind-lookup-result`) et sont rangés sur `AppFile.remote_kind`.
  // Toute la décision (type, animation) reste dans `resolveDetection` ; la logique de données est dans
  // `remoteLookup.ts` (pur, testé). Ici : état transitoire en mémoire, minuterie, journal, abonnements.

  /** Fichiers dont la recherche est partie et n'a pas encore de réponse (mémoire seulement, jamais persisté). */
  const lookupPending = new Set<string>();
  /** Version réactive de `lookupPending` (l'Inspector affiche « recherche en cours »). */
  let pendingVersion = $state(0);
  const _bumpPending = () => { pendingVersion++; };
  /** Chemin représentant d'une recherche → tous les fichiers qu'elle couvre (dédoublonnage côté front). */
  const lookupGroups = new Map<string, string[]>();
  const lookupTimers = new Set<ReturnType<typeof setTimeout>>();
  /** Détection activée ? Aucun réglage côté TS avant la page Paramètres (lot 5) : le Rust répond `disabled` sinon. */
  let detectionEnabled: () => boolean = () => true;

  function setDetectionEnabledProbe(fn: () => boolean) {
    detectionEnabled = fn;
  }

  /** Option « utiliser le cache même désactivée » : le lot part au Rust, qui ne lit alors que le cache local (aucun réseau). */
  let cacheLookupEnabled: () => boolean = () => false;

  function setCacheLookupProbe(fn: () => boolean) {
    cacheLookupEnabled = fn;
  }

  /** Fichiers dont une ACTUALISATION manuelle est en cours (réactif : l'Inspector / le menu grisent leur bouton). */
  let refreshing = $state.raw<ReadonlySet<string>>(new Set());

  function _setRefreshing(paths: readonly string[], on: boolean) {
    if (paths.length === 0) return;
    const next = new Set(refreshing);
    for (const p of paths) {
      if (on) next.add(p);
      else next.delete(p);
    }
    if (next.size !== refreshing.size) refreshing = next;
  }

  /** Une recherche distante (lot ou actualisation) est-elle en vol pour ce fichier ? Réactif. */
  function isKindPending(path: string): boolean {
    void pendingVersion;
    return lookupPending.has(path);
  }

  /** Une actualisation manuelle est-elle en cours pour ce fichier ? */
  function isKindRefreshing(path: string): boolean {
    return refreshing.has(path);
  }

  /** Titre / année envoyés pour le fichier représentant d'une recherche (jamais le chemin). */
  function _queryOf(path: string): { title: string; year: number | null } | null {
    const f = files.find((x) => x.path === path);
    const title = f ? lookupTitleOf(f) : null;
    if (!f || !title) return null;
    const m = /\d{4}/.exec(f.cleaned?.year ?? "");
    return { title, year: m ? Number(m[0]) : null };
  }

  /** Une ligne d'historique par titre distinct parmi `paths` (représentants ou fichiers d'un lot sans réponse). */
  function _recordHistory(paths: readonly string[], command: HistoryCommand, build: (base: Pick<NewHistoryEntry, "command" | "title" | "year" | "files">) => NewHistoryEntry | null) {
    const seen = new Set<string>();
    const rows: NewHistoryEntry[] = [];
    for (const p of paths) {
      const q = _queryOf(p);
      if (!q) continue;
      const key = `${q.title.toLowerCase()}|${q.year ?? ""}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const row = build({ command, title: q.title, year: q.year, files: lookupGroups.get(p)?.length ?? 1 });
      if (row) rows.push(row);
    }
    detectionHistory.record(rows);
  }

  function _resetKindLookup() {
    if (refreshing.size > 0) refreshing = new Set();
    lookupPending.clear();
    _bumpPending();
    lookupGroups.clear();
    lookupTimers.forEach((t) => clearTimeout(t));
    lookupTimers.clear();
  }

  /** Range un résultat sur `targets` ; journalise chaque fichier dont la détection a visiblement changé. */
  function _applyLookup(targets: Set<string>, lookup: KindLookup) {
    const r = applyKindLookup(files, targets, lookup, { autoPresetFor, nameFor: _nameFor });
    if (r.files !== files) files = r.files;
    for (const c of r.changes) _log(describeChange(c), "info");
  }

  /** Lot sans réponse (délai, erreur de commande) : les fichiers encore en attente passent « injoignables ». */
  function _expireLookup(epoch: number, paths: string[], reason = "Aucune réponse dans le délai imparti (60 s)") {
    if (epoch !== analysisEpoch) return;
    const left = paths.filter((p) => lookupPending.has(p));
    if (left.length === 0) return;
    _recordHistory(left, refreshing.has(left[0]) ? "refresh" : "lookup", (base) => errorEntry(base, reason));
    left.forEach((p) => lookupPending.delete(p));
    _bumpPending();
    _setRefreshing(left, false);
    _applyLookup(new Set(left), { state: "unreachable", remote: null });
    _log(`Détection distante : ${left.length} fichier${left.length > 1 ? "s" : ""} sans réponse — heuristique conservée`, "warn");
  }

  /**
   * Lance la recherche distante des fichiers prêts sans verdict (une seule commande, non bloquante).
   * Appelée après l'ajout d'un lot et à la reprise de session. Sans effet si rien à chercher.
   */
  async function _startKindLookup() {
    if (!detectionEnabled() && !cacheLookupEnabled()) return;
    await _dispatchLookup(buildLookupPlan(files, lookupPending), "lookup_kinds");
  }

  /**
   * Envoie un plan au Rust (`lookup_kinds` : lot normal, cache d'abord ; `refresh_kind` : actualisation, réseau d'abord)
   * et arme la minuterie de secours. Retourne le message d'erreur si la commande a échoué, sinon `null`.
   */
  async function _dispatchLookup(plan: LookupPlan, command: "lookup_kinds" | "refresh_kind", force = false): Promise<string | null> {
    if (plan.queries.length === 0) return null;

    const epoch = analysisEpoch;
    const sent: string[] = [];
    for (const [rep, members] of plan.groups) {
      lookupGroups.set(rep, members);
      for (const p of members) {
        lookupPending.add(p);
        sent.push(p);
      }
    }
    _bumpPending();
    if (command === "refresh_kind") _setRefreshing(sent, true);
    // Ceinture et bretelles : le Rust a son budget (60 s) ; si `kind-lookup-done` ne vient jamais, on bascule.
    const timer = setTimeout(() => {
      lookupTimers.delete(timer);
      _expireLookup(epoch, sent);
    }, LOOKUP_FRONT_TIMEOUT_MS);
    lookupTimers.add(timer);

    try {
      await invoke(command, force && command === "refresh_kind" ? { queries: plan.queries, epoch, force: true } : { queries: plan.queries, epoch });
      return null;
    } catch (e) {
      clearTimeout(timer);
      lookupTimers.delete(timer);
      _log(`Détection distante indisponible — ${e}`, "warn");
      _expireLookup(epoch, sent, String(e));
      return String(e);
    }
  }

  /**
   * « Actualiser les métadonnées » : relance la recherche distante de ces fichiers en ignorant le cache.
   * Non bloquant : le verdict arrive par `kind-lookup-result` comme pour une recherche normale. Un fichier déjà
   * classé garde son verdict si la base ne répond pas. `sent` = nombre de fichiers dont la recherche est partie.
   */
  async function refreshKinds(paths: string[], opts?: { force?: boolean }): Promise<{ sent: number; error: string | null }> {
    // `force` : détection demandée à la main sur ces fichiers seulement, même interrupteur coupé (le Rust exige alors une clé).
    if (!detectionEnabled() && !opts?.force) return { sent: 0, error: "La détection distante est désactivée (Paramètres › Détection)." };
    const wanted = new Set(paths);
    if (!files.some((f) => wanted.has(f.path))) return { sent: 0, error: "Fichier introuvable dans la liste." };
    const plan = buildRefreshPlan(files, wanted, lookupPending);
    if (plan.queries.length === 0) {
      const busy = paths.some((p) => lookupPending.has(p));
      return {
        sent: 0,
        error: busy
          ? "Actualisation déjà en cours pour ce fichier."
          : "Aucun fichier actualisable (en file, en cours, terminé, ou titre introuvable).",
      };
    }
    const count = [...plan.groups.values()].reduce((n, m) => n + m.length, 0);
    const error = await _dispatchLookup(plan, "refresh_kind", opts?.force === true);
    return { sent: error ? 0 : count, error };
  }

  /**
   * « Identifier par ID TMDB », étape 1 : lit la fiche désignée (identifiant + série / film) pour la MONTRER avant
   * validation (`preview_tmdb_id` : titre, année, résumé, affiche). Aucun fichier n'est touché, rien n'est mis en cache.
   * Fonctionne même détection automatique désactivée (clé exigée côté Rust).
   */
  async function previewTmdbId(tmdbId: number, mediaType: RemoteMediaType): Promise<{ preview: TmdbPreview | null; error: string | null }> {
    try {
      const preview: unknown = await invoke("preview_tmdb_id", { tmdbId, mediaType });
      return isTmdbPreview(preview) ? { preview, error: null } : { preview: null, error: "Réponse TMDB inattendue." };
    } catch (e) {
      return { preview: null, error: String(e) };
    }
  }

  /**
   * « Identifier par ID TMDB », étape 2 (après confirmation) : range le verdict de l'aperçu sur les fichiers
   * modifiables parmi `paths`, comme n'importe quel verdict distant (la décision reste dans `resolveDetection` :
   * un type forcé à la main garde la priorité). Synchrone : la requête réseau a déjà eu lieu à l'étape 1.
   * Une actualisation ultérieure refait une recherche par titre et peut remplacer ce choix.
   */
  function applyTmdbIdentification(paths: string[], preview: TmdbPreview): { applied: number; title: string | null; error: string | null } {
    const wanted = new Set(paths);
    const targets = files.filter((f) => wanted.has(f.path) && canSetContentKind(f)).map((f) => f.path);
    if (targets.length === 0) {
      return { applied: 0, title: null, error: "Aucun fichier modifiable (en file, en cours d'encodage ou terminé)." };
    }
    const r = preview.remote;
    const title = r.title ? `${r.title}${r.year ? ` (${r.year})` : ""}` : null;
    _recordHistory(targets, "identify", (base) => ({
      ...base, outcome: "found", origin: "network", confidence: r.confidence, matched: title, message: null,
    }));
    _applyLookup(new Set(targets), { state: "resolved", remote: r });
    return { applied: targets.length, title, error: null };
  }

  interface KindLookupEventPayload { epoch: number; paths: string[]; lookup: KindLookup }
  interface LookupSummaryPayload { epoch: number; files: number; resolved: number; unreachable: number; from_cache: number; cancelled: boolean }

  function _onKindLookupResult(ev: KindLookupEventPayload) {
    // Époque révolue (liste vidée / analyse annulée) ou charge utile mal formée : ignoré.
    if (!ev || ev.epoch !== analysisEpoch || !Array.isArray(ev.paths) || !isKindLookup(ev.lookup)) return;
    const outcome = describeLookup(ev.lookup);
    if (outcome) _recordHistory(ev.paths, ev.paths.some((p) => refreshing.has(p)) ? "refresh" : "lookup", (base) => ({ ...base, ...outcome }));
    const targets = new Set<string>();
    for (const rep of ev.paths) {
      for (const p of lookupGroups.get(rep) ?? [rep]) targets.add(p);
      lookupGroups.delete(rep);
    }
    targets.forEach((p) => lookupPending.delete(p));
    _bumpPending();
    _setRefreshing([...targets], false);
    _applyLookup(targets, ev.lookup);
  }

  function _onKindLookupDone(s: LookupSummaryPayload) {
    if (!s || s.epoch !== analysisEpoch || s.cancelled) return;
    // Détection désactivée (ou lot vide) : rien n'a été résolu ni perdu, aucune ligne de journal.
    if (s.resolved + s.unreachable === 0) return;
    const cache = s.from_cache > 0 ? ` (dont ${s.from_cache} en cache)` : "";
    const down = s.unreachable > 0 ? `, ${s.unreachable} injoignable${s.unreachable > 1 ? "s" : ""}` : "";
    _log(`Détection distante : ${s.resolved} titre${s.resolved > 1 ? "s" : ""} résolu${s.resolved > 1 ? "s" : ""}${cache}${down}`, s.unreachable > 0 ? "warn" : "info");
  }

  /** Abonnement aux événements du Rust ; retourne la fonction de désabonnement. À appeler une fois au démarrage. */
  async function listenKindLookup(): Promise<() => void> {
    const u1 = await listen<KindLookupEventPayload>("kind-lookup-result", (e) => _onKindLookupResult(e.payload));
    const u2 = await listen<LookupSummaryPayload>("kind-lookup-done", (e) => _onKindLookupDone(e.payload));
    const all: UnlistenFn[] = [u1, u2];
    return () => all.forEach((u) => u());
  }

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
    | { ok: false };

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
    const outName = computeFileOutputName(prefs, {
      cleaned:         cleanedWithHdr,
      streams:         analysis.streams,
      presetId:        autoPresetId ?? undefined,
      selAudio:        trackRule?.audio ? new Set(trackRule.audio) : getSelAudio(),
      selSubs:         trackRule?.subs  ? new Set(trackRule.subs)  : getSelSubs(),
      audioOverrides:  audioOverrides[path],
      subOverrides:    subOverrides[path],
      regionOverrides: regionOverrides[path],
      kind:            detectMediaKind(cleanedWithHdr, isAnimeFile({
        audio_langs:   analysis.audio_langs,
        filename:      analysis.filename,
        duration_secs: analysis.duration_secs,
        cleaned:       cleanedWithHdr,
      })),
      outputExt:       ".mkv",
    });

    return {
      ...analysis,
      path,
      status: "ready",
      output_name: outName,
      output_ext: ".mkv",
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
  function _buildFailedFile(path: string): AppFile {
    return {
      path,
      filename: baseName(path),
      size_mb: 0,
      duration_secs: 0,
      fps: 25,
      audio_langs: [],
      sub_langs: [],
      streams: [],
      status: "error",
      output_name: baseName(path).replace(/\.[^.]+$/, ""),
      output_ext: ".mkv",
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

  async function addFiles(paths: string[]) {
    const ignored = paths.filter((p) => !/\.(mp4|mkv|avi|mov|flv)$/i.test(p));
    ignored.forEach((p) => {
      _log(`Ignoré : ${baseName(p)} (format non supporté)`, "warn");
    });
    const known = new Set(files.map((f) => f.path));
    const valid = [
      ...new Set(
        paths.filter(
          (p) => /\.(mp4|mkv|avi|mov|flv)$/i.test(p) && !known.has(p) && !analysisPaths.has(p),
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
      const name = baseName(path);
      try {
        const analysis = await invoke<FileAnalysis>("analyze_file", { path });
        const cleaned = await invoke<CleanedName>("clean_filename", {
          raw: analysis.filename,
          audioLangs: analysis.audio_langs,
          subLangs: analysis.sub_langs,
        });
        outcomes.set(path, { ok: true, analysis, cleaned });

        const dur   = formatDuration(analysis.duration_secs);
        const size  = formatMb(analysis.size_mb);
        const audio = analysis.audio_langs.map((l) => l.toUpperCase()).join("+") || "—";
        const subs  = analysis.sub_langs.map((l) => l.toUpperCase()).join("+") || "aucun";
        _log(
          `Analysé : ${analysis.filename} — ${size}${dur ? `, ${dur}` : ""}, audio [${audio}], sous-titres [${subs}]`,
          "info",
        );
        const audioMatch = analysis.audio_langs.some((l) => getSelAudio().has(l));
        if (!audioMatch)
          _log(
            `  ⚠ Aucune piste audio sélectionnée présente dans ${name} — toutes les pistes seront conservées`,
            "warn",
          );
      } catch (e) {
        outcomes.set(path, { ok: false });
        _log(`Erreur analyse : ${name} — ${e}`, "error");
      } finally {
        if (epoch === analysisEpoch) analysisDone++;
      }
    });

    // La liste a été vidée pendant l'analyse : ce lot n'a plus de raison d'être ajouté.
    if (epoch !== analysisEpoch) return;

    // Ajout du lot en une seule écriture, dans l'ordre demandé (pas dans l'ordre d'arrivée).
    const present = new Set(files.map((f) => f.path));
    const added: AppFile[] = [];
    for (const path of valid) {
      if (present.has(path)) continue;
      const out = outcomes.get(path);
      if (!out) continue;
      added.push(out.ok ? _buildAnalysedFile(path, out.analysis, out.cleaned) : _buildFailedFile(path));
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
    _userEmptied = true;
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
    _userEmptied = true;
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
    const s = toggled(getSelAudio(), lang);
    selAudioOverride = s;
    refreshOutputNames();
    _log(`Piste audio : ${langName(lang)} ${s.has(lang) ? "activée" : "désactivée"}`, "info");
  }

  function toggleSubLang(lang: string) {
    const s = toggled(getSelSubs(), lang);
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
  // La liste de fichiers (avec analyses ffprobe, noms de sortie, overrides…)
  // est sauvegardée automatiquement dans localStorage et restaurée au
  // démarrage (format et tri des fichiers : cf. sessionModel).

  let _saveTimer: ReturnType<typeof setTimeout> | undefined;
  let _pendingJson: string | null = null;
  let _pendingCount = 0;
  let _stopAutoSave: (() => void) | null = null;
  /** La file a été vidée par l'utilisateur (retrait, vider la session) : une session vide est alors voulue. */
  let _userEmptied = false;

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

  function _writeSession(json: string, count: number) {
    try {
      // Ne jamais perdre une file non vide sur une sauvegarde vide que l'utilisateur n'a pas demandée : on la garde
      // en secours (relue au prochain démarrage, voir restoreSession).
      const stored = count === 0 && !_userEmptied ? localStorage.getItem(SESSION_KEY) : null;
      const action = backupAction(count, savedFileCount(stored), _userEmptied);
      if (action === "save" && stored) localStorage.setItem(SESSION_BACKUP_KEY, stored);
      else if (action === "drop") localStorage.removeItem(SESSION_BACKUP_KEY);
      if (count > 0) _userEmptied = false;
      localStorage.setItem(SESSION_KEY, json);
      _pendingJson = null;
    } catch (e) {
      // Quota dépassé ou stockage indisponible : on ne bloque jamais l'app
      console.warn("Sauvegarde de session impossible :", e);
    }
  }

  /** Démarre la sauvegarde automatique (debounce). À appeler APRÈS restoreSession(). */
  function startAutoSave() {
    if (_stopAutoSave || typeof localStorage === "undefined") return;
    _stopAutoSave = $effect.root(() => {
      $effect(() => {
        // La lecture de tout l'état ici déclenche l'effet à chaque modification
        const json = JSON.stringify(_snapshot());
        const count = files.length;
        _pendingJson = json;
        _pendingCount = count;
        clearTimeout(_saveTimer);
        _saveTimer = setTimeout(() => _writeSession(json, count), SAVE_DEBOUNCE_MS);
      });
    });
  }

  /** Écrit immédiatement la sauvegarde en attente (fermeture de la fenêtre). */
  function flushSession() {
    clearTimeout(_saveTimer);
    if (_pendingJson !== null && typeof localStorage !== "undefined") {
      _writeSession(_pendingJson, _pendingCount);
    }
  }

  /**
   * Recharge la session sauvegardée. Les fichiers qui n'existent plus sur le
   * disque sont écartés ; ceux dont l'analyse n'avait pas fini sont ré-analysés.
   */
  async function restoreSession(): Promise<{ restored: number; missing: number }> {
    const none = { restored: 0, missing: 0 };
    if (typeof localStorage === "undefined") return none;

    let raw: string | null;
    try {
      raw = localStorage.getItem(SESSION_KEY);
    } catch {
      return none;
    }
    let data = parseSession(raw);
    // Session principale vide alors qu'une file non vide a été mise de côté (voir _writeSession) : on la reprend.
    let fromBackup = false;
    if (!data) {
      try { data = parseSession(localStorage.getItem(SESSION_BACKUP_KEY)); } catch { data = null; }
      fromBackup = data !== null;
    }
    if (!data) return none;

    const saved: AppFile[] = data.files;

    // Quels fichiers existent encore ? (en cas d'échec de la commande, on garde tout)
    let existing: Set<string>;
    try {
      const ok = await invoke<string[]>("check_paths_exist", { paths: saved.map((f) => f.path) });
      existing = new Set(ok);
    } catch {
      existing = new Set(saved.map((f) => f.path));
    }

    const { usable, interrupted, missing } = planRestore(
      saved,
      existing,
      new Set(files.map((f) => f.path)), // pas de doublon si déjà ajouté
    );
    const keep = new Set(usable.map((f) => f.path));

    // Une base injoignable lors de la session précédente est réessayée au nouveau démarrage.
    const restored = usable.map((f): AppFile => {
      if (f.remote_state !== "unreachable") return f;
      const { remote_state: _s, ...rest } = f;
      return rest;
    });
    files               = [...files, ...restored];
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

    if (usable.length > 0) {
      _log(
        fromBackup
          ? `File de la session précédente récupérée : ${usable.length} fichier(s) (elle avait été enregistrée vide sans que vous la vidiez)`
          : `Session restaurée : ${usable.length} fichier(s)`,
        fromBackup ? "warn" : "info",
      );
    }
    if (missing > 0)
      _log(`${missing} fichier(s) introuvable(s) sur le disque — retiré(s) de la liste`, "warn");

    if (interrupted.length > 0) void addFiles(interrupted.map((f) => f.path));
    if (usable.length > 0) void _startKindLookup();

    return { restored: usable.length, missing };
  }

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
    _userEmptied = true;
    _resetState();
  }

  /** Vide les données ET sort des modes de sélection. */
  function clearSession() {
    _userEmptied = true;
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
    removeFile,
    removeFiles,
    renamePaths,
    clearAll,
    clearSession,
    takeSnapshot,
    applySnapshot,
    refreshOutputNames,
    previewNameFor,
    recomputeNames,
    toggleAudioLang,
    toggleSubLang,
    setFileLangSel,
    setBatchFileLangSel,
    canSetFilePreset,
    setFilePreset,
    canSetFileOutputDir,
    setFileOutputDir,
    canSetFileLibrary,
    setFileLibrary,
    setFileLibraryType,
    canSetContentKind,
    setContentKind,
    setAnimation,
    reapplyAutoPresets,
    releaseFilePresets,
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