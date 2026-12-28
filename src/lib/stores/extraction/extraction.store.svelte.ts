// ─────────────────────────────────────────────────────────────────────────────
// extraction.store.svelte.ts — extraction de sous-titres (drawer).
//
// Flux : openFor(paths) → probe (plan, aucune écriture) → l'utilisateur ajuste
// pistes / options → start() → événements `subextract-progress` → résumé.
// Format / nommage / dossier : lus et écrits dans `prefs` (mêmes réglages que
// Encodage › Préréglages d'encodage › Sous-titres). Politique d'existence, titre, `und`, sous-titres image :
// réglages propres au drawer, mémorisés dans localStorage.
// ─────────────────────────────────────────────────────────────────────────────

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { stats } from "../app/stats.svelte";
import { prefs } from "../prefs/prefs.store.svelte";
import { filesStore } from "../files/files.store.svelte";
import { encodingStore } from "../encoding/encoding.store.svelte";
import { appLogFail } from "../app/appLog";
import { plural } from "#lib/utils";
import { trackId, type ExtractEvent, type ExtractOptions, type ExtractPhase, type ExtractSummary, type PlanFile, type PlanTrack, type TrackRunStatus } from "./extraction.types";
import {
  baseNameFor,
  countPlan,
  EXTRACTION_OPTION_DEFAULTS,
  sanitizeExtractionOpts,
  fileEndStatus,
  fileName,
  isActivePhase,
  isTrackSelected,
  langGroups,
  summaryText,
} from "./extractionModel";
import type { ExtractionOptions } from "./extractionModel";

const LS_KEY = "rencodex.extraction.opts";

type LocalOpts = ExtractionOptions;

function loadLocal(): LocalOpts {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(LS_KEY) : null;
    return sanitizeExtractionOpts(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...EXTRACTION_OPTION_DEFAULTS };
  }
}

function saveLocal(o: LocalOpts) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(o)); } catch { /* stockage indisponible */ }
}

function createExtractionStore() {
  // ── État ────────────────────────────────────────────────────────────────
  let open        = $state(false);
  let phase       = $state<ExtractPhase>("idle");
  let targetPaths = $state<string[]>([]);
  let plan        = $state<PlanFile[]>([]);
  let local       = $state<LocalOpts>(loadLocal());
  /** Choix manuels de l'utilisateur par-dessus la sélection par défaut. */
  let overrides   = $state<Map<string, boolean>>(new Map());
  let statuses    = $state<Record<string, TrackRunStatus>>({});
  let errors      = $state<Record<string, string>>({});
  let outPaths    = $state<Record<string, string>>({});
  let progress    = $state<{ fileIndex: number; fileTotal: number; path: string; percent: number } | null>(null);
  let summary     = $state<ExtractSummary | null>(null);
  let probeError  = $state<string | null>(null);

  let probeToken = 0;
  let probeTimer: ReturnType<typeof setTimeout> | null = null;

  // ── Dérivés ─────────────────────────────────────────────────────────────
  function activeLangs(path: string): Set<string> {
    // Sélection effective : choix manuel du fichier > règle de pistes > sélection globale.
    const file = filesStore.files.find((f) => f.path === path);
    return file ? filesStore.wantedSubsFor(file) : (filesStore.fileSelSubs.get(path) ?? filesStore.selSubs);
  }
  function isSelected(path: string, t: PlanTrack): boolean {
    return isTrackSelected(path, t, overrides, activeLangs(path), local.includeUnd);
  }
  function counts() {
    return countPlan(plan, isSelected);
  }

  function currentOptions(): ExtractOptions {
    return {
      format: prefs.subExtractFormat,
      dir_mode: prefs.subExtractPathMode,
      custom_dir: prefs.subExtractCustomPath,
      exists_policy: local.existsPolicy,
      include_title: local.includeTitle,
      image_mode: local.imageMode,
      // Archive seulement pour une extraction multiple (une seule piste : le fichier tel quel).
      zip: local.zip && counts().selected > 1,
    };
  }

  // ── Ouverture ───────────────────────────────────────────────────────────
  async function openFor(paths: string[]) {
    open = true;
    if (isActivePhase(phase)) return; // on ré-affiche simplement la progression
    targetPaths = paths;
    overrides = new Map();
    summary = null;
    statuses = {};
    errors = {};
    outPaths = {};
    await probe();
  }

  /** Cible = sélection « extraction » de la table, sinon tous les fichiers prêts avec sous-titres. */
  async function openForSelection() {
    // Extraction déjà en cours (ou en pause) : on ré-affiche simplement le panneau.
    if (isActivePhase(phase)) { open = true; return; }
    const ready = filesStore.files.filter((f) => f.status === "ready" && f.sub_langs.length > 0);
    // Portée : les fichiers cochés pour l'extraction, sinon la sélection de la file (comme le menu contextuel), sinon
    // toute la file. Sans ce repli, Ctrl+E sur un fichier sélectionné présélectionnait tous les fichiers.
    const ext = filesStore.selectedForExtraction;
    const enc = filesStore.encodeSelectionMode ? filesStore.selectedForEncoding : new Set<string>();
    const sel = ext.size > 0 ? ext : enc;
    const paths = (sel.size > 0 ? ready.filter((f) => sel.has(f.path)) : ready).map((f) => f.path);
    if (paths.length === 0) {
      encodingStore.log("Aucun fichier avec sous-titres intégrés à extraire", "warn");
      return;
    }
    await openFor(paths);
  }

  /**
   * Une seule piste (clic droit › Extraire… dans l'onglet Pistes) : panneau ouvert sur ce fichier, seule cette piste
   * cochée ; l'utilisateur vérifie format et destination puis lance. `subRank` = rang parmi les sous-titres (0:s:N).
   */
  async function openForTrack(path: string, subRank: number) {
    if (isActivePhase(phase)) { open = true; return; }
    await openFor([path]);
    const f = plan.find((x) => x.path === path);
    if (!f) return;
    const m = new Map<string, boolean>();
    for (const t of f.tracks) {
      if (t.extractable && t.collision !== "exists_skip") m.set(trackId(path, t.key), t.track_index === subRank);
    }
    overrides = m;
  }

  function close() { open = false; }
  /** Ré-affiche le panneau sans toucher au lot (ex. après l'avoir fermé en cours d'extraction). */
  function show() { open = true; }

  // ── Sondage ─────────────────────────────────────────────────────────────
  async function probe() {
    if (isActivePhase(phase)) return;
    const token = ++probeToken;
    phase = "probing";
    probeError = null;
    const inputs = targetPaths.map((p) => {
      const f = filesStore.files.find((x) => x.path === p);
      return { path: p, base_name: f ? baseNameFor(f, prefs.subExtractNaming) : baseNameFor({ path: p }, "source") };
    });
    try {
      const res = await invoke<PlanFile[]>("probe_extraction_plan", {
        inputs,
        options: currentOptions(),
      });
      if (token !== probeToken) return; // un sondage plus récent a pris le relais
      plan = res;
      phase = "ready";
    } catch (e) {
      if (token !== probeToken) return;
      plan = [];
      probeError = String(e);
      phase = "ready";
    }
  }

  /** Re-sonde après un changement d'option (anti-rebond : la saisie du dossier custom, etc.). */
  function scheduleProbe() {
    if (isActivePhase(phase)) return;
    if (probeTimer) clearTimeout(probeTimer);
    probeTimer = setTimeout(() => { void probe(); }, 150);
  }

  // ── Options ─────────────────────────────────────────────────────────────
  function setLocal<K extends keyof LocalOpts>(k: K, v: LocalOpts[K]) {
    local = { ...local, [k]: v };
    saveLocal(local);
    // `und` n'influence que la sélection par défaut, pas les chemins ; le zip n'agit qu'à la fin du lot.
    if (k !== "includeUnd" && k !== "zip") scheduleProbe();
  }
  /** Options persistées (copie) — utilisées par l'export de configuration. */
  function exportOptions(): ExtractionOptions { return { ...local }; }
  /** Applique des options importées (sanitisées) et les persiste. */
  function importOptions(raw: unknown) {
    local = sanitizeExtractionOpts(raw);
    saveLocal(local);
    scheduleProbe();
  }
  /** Remet les options d'extraction locales à leurs valeurs d'usine. */
  function resetOptions() { importOptions(EXTRACTION_OPTION_DEFAULTS); }
  function setFormat(v: "srt" | "ass")                         { prefs.setSubExtractFormat(v);   scheduleProbe(); }
  function setNaming(v: "source" | "cleaned")                  { prefs.setSubExtractNaming(v);   scheduleProbe(); }
  function setPathMode(v: "source" | "downloads" | "custom")   { prefs.setSubExtractPathMode(v); scheduleProbe(); }
  function setCustomPath(v: string)                            { prefs.setSubExtractCustomPath(v); scheduleProbe(); }

  // ── Sélection des pistes ────────────────────────────────────────────────
  function toggleTrack(path: string, t: PlanTrack) {
    if (!t.extractable || t.collision === "exists_skip" || isActivePhase(phase)) return;
    const m = new Map(overrides);
    m.set(trackId(path, t.key), !isSelected(path, t));
    overrides = m;
  }
  function setFileAll(path: string, on: boolean) {
    if (isActivePhase(phase)) return;
    const f = plan.find((x) => x.path === path);
    if (!f) return;
    const m = new Map(overrides);
    for (const t of f.tracks) {
      if (t.extractable && t.collision !== "exists_skip") m.set(trackId(path, t.key), on);
    }
    overrides = m;
  }

  /** Coche / décoche toutes les pistes extractibles de tous les fichiers du plan. */
  function setAll(on: boolean) {
    if (isActivePhase(phase)) return;
    const m = new Map(overrides);
    for (const f of plan) {
      for (const t of f.tracks) {
        if (t.extractable && t.collision !== "exists_skip") m.set(trackId(f.path, t.key), on);
      }
    }
    overrides = m;
  }

  /** Coche / décoche toutes les pistes extractibles d'une langue, sur tous les fichiers du plan. */
  function setLangAll(lang: string, on: boolean) {
    if (isActivePhase(phase)) return;
    const m = new Map(overrides);
    for (const f of plan) {
      for (const t of f.tracks) {
        if (t.language === lang && t.extractable && t.collision !== "exists_skip") m.set(trackId(f.path, t.key), on);
      }
    }
    overrides = m;
  }

  // ── Exécution ───────────────────────────────────────────────────────────
  function setFileStatus(path: string, status: "none" | "extracting" | "paused" | "done" | "error", err?: string) {
    filesStore.files = filesStore.files.map((f) =>
      f.path === path ? { ...f, sub_extract_status: status, sub_extract_error: err } : f,
    );
  }

  function onEvent(ev: ExtractEvent) {
    switch (ev.kind) {
      case "file_start": {
        progress = { fileIndex: ev.file_index, fileTotal: ev.file_total, path: ev.path, percent: 0 };
        setFileStatus(ev.path, "extracting");
        const f = plan.find((x) => x.path === ev.path);
        if (f) {
          const s = { ...statuses };
          for (const t of f.tracks) {
            const id = trackId(ev.path, t.key);
            if (s[id] === "pending") s[id] = "running";
          }
          statuses = s;
        }
        break;
      }
      case "progress":
        progress = { fileIndex: ev.file_index, fileTotal: ev.file_total, path: ev.path, percent: ev.percent };
        break;
      case "track": {
        if (!ev.key) break;
        const id = trackId(ev.path, ev.key);
        statuses = { ...statuses, [id]: (ev.status as TrackRunStatus) ?? "ok" };
        if (ev.error) errors = { ...errors, [id]: ev.error };
        if (ev.out_path) outPaths = { ...outPaths, [id]: ev.out_path };
        break;
      }
      case "file_end": {
        const f = plan.find((x) => x.path === ev.path);
        const ran = f ? f.tracks.map((t) => statuses[trackId(ev.path, t.key)]).filter(Boolean) : [];
        const end = fileEndStatus(ran);
        setFileStatus(ev.path, end, end === "error" ? "Une ou plusieurs pistes ont échoué" : undefined);
        break;
      }
    }
  }

  async function start(onlyIds?: Set<string>) {
    if (isActivePhase(phase)) return;
    const runFiles = plan
      .map((f) => ({
        path: f.path,
        duration_secs: f.duration_secs,
        tracks: f.tracks
          .filter((t) => (onlyIds ? onlyIds.has(trackId(f.path, t.key)) : isSelected(f.path, t)))
          .map((t) => ({ key: t.key, track_index: t.track_index, action: t.action, desired_path: t.desired_path })),
      }))
      .filter((f) => f.tracks.length > 0);

    if (runFiles.length === 0) {
      encodingStore.log("Extraction : aucune piste sélectionnée", "warn");
      return;
    }

    // État initial.
    const s: Record<string, TrackRunStatus> = {};
    for (const f of runFiles) for (const t of f.tracks) s[trackId(f.path, t.key)] = "pending";
    statuses = s;
    errors = {};
    outPaths = {};
    summary = null;
    progress = null;
    phase = "running";
    const runPaths = new Set(runFiles.map((f) => f.path));
    filesStore.files = filesStore.files.map((f) =>
      runPaths.has(f.path) ? { ...f, sub_extract_status: "none", sub_extract_error: undefined } : f,
    );

    const total = runFiles.reduce((n, f) => n + f.tracks.length, 0);
    encodingStore.log(`Extraction de ${plural(total, "piste")} sur ${plural(runFiles.length, "fichier")}…`, "info");

    let unlisten: UnlistenFn | null = null;
    try {
      unlisten = await listen<ExtractEvent>("subextract-progress", (e) => onEvent(e.payload));
      const res = await invoke<ExtractSummary>("run_extraction", {
        plan: runFiles,
        options: currentOptions(),
      });
      summary = res;
      phase = "done";

      // Fichiers non traités (annulation) : on retire l'état « en cours ».
      filesStore.files = filesStore.files.map((f) =>
        f.sub_extract_status === "extracting" ? { ...f, sub_extract_status: "none" } : f,
      );

      for (const r of res.results) {
        const id = trackId(r.path, r.key);
        statuses[id] = r.status;
        if (r.error) errors[id] = r.error;
        if (r.out_path) outPaths[id] = r.out_path;
      }

      const text = summaryText(res);
      const level = res.cancelled || res.errors > 0 ? "warn" : "success";
      encodingStore.log(`Extraction terminée : ${text}`, level);
      if (res.zip_path) encodingStore.log(`Archive créée : ${res.zip_path}`, "info");
      if (res.zip_error) encodingStore.log(`Archive .zip non créée (fichiers laissés en place) : ${res.zip_error}`, "warn");
      for (const r of res.results.filter((x) => x.status === "error")) {
        encodingStore.log(`Erreur — ${fileName(r.path)} (piste ${r.key}) : ${r.error ?? "inconnue"}`, "error");
      }

      const okFiles = new Set(res.results.filter((r) => r.status === "ok").map((r) => r.path));
      await stats.recordExtractionBatch(runFiles.length, okFiles.size, res.ok);
    } catch (e) {
      phase = "ready";
      appLogFail(e, "Erreur globale lors de l'extraction");
    } finally {
      unlisten?.();
      progress = null;
    }
  }

  async function retryFailed() {
    if (!summary) return;
    const ids = new Set(summary.results.filter((r) => r.status === "error").map((r) => trackId(r.path, r.key)));
    if (ids.size === 0) return;
    await start(ids);
  }

  /** Fichier en cours d'extraction (ou en pause) d'après la dernière progression. */
  function currentPath(): string | null {
    return progress?.path ?? null;
  }

  /** Met l'extraction en pause (process FFmpeg suspendu). */
  async function pause() {
    if (phase !== "running") return;
    try {
      const ok = await invoke<boolean>("pause_extraction");
      // Le lot a pu se terminer pendant l'appel : on ne bascule que si on tournait encore.
      if (ok && phase === "running") {
        phase = "paused";
        const p = currentPath();
        if (p) setFileStatus(p, "paused");
        encodingStore.log("Extraction mise en pause", "info");
      } else if (!ok) {
        encodingStore.log("Impossible de mettre l'extraction en pause (process introuvable ?)", "warn");
      }
    } catch (e) {
      appLogFail(e, "Pause de l'extraction impossible");
    }
  }

  async function resume() {
    if (phase !== "paused") return;
    try {
      const ok = await invoke<boolean>("resume_extraction");
      if (ok && phase === "paused") {
        phase = "running";
        const p = currentPath();
        if (p) setFileStatus(p, "extracting");
        encodingStore.log("Extraction reprise", "info");
      } else if (!ok) {
        encodingStore.log("Impossible de reprendre l'extraction", "warn");
      }
    } catch (e) {
      appLogFail(e, "Reprise de l'extraction impossible");
    }
  }

  /** Ignore le fichier en cours et passe au suivant (marche aussi depuis la pause). */
  async function skip() {
    if (!isActivePhase(phase)) return;
    try {
      const ok = await invoke<boolean>("skip_extraction");
      if (ok) {
        // Le backend a repris puis tué le process : plus de pause.
        if (phase === "paused") phase = "running";
        encodingStore.log("Fichier ignoré, passage au suivant", "info");
      }
    } catch (e) {
      appLogFail(e, "Impossible d'ignorer ce fichier");
    }
  }

  async function cancel() {
    if (!isActivePhase(phase)) return;
    await invoke("cancel_subtitle_extraction"); // le backend reprend d'abord un process en pause
    encodingStore.log("Annulation de l'extraction demandée…", "warn");
  }

  async function reveal(path: string) {
    try { await invoke("reveal_in_explorer", { path }); }
    catch (e) { appLogFail(e, "Impossible d'ouvrir le dossier"); }
  }

  /** Retour à l'étape « plan » après un résultat (ex. pour relancer avec d'autres options). */
  async function backToPlan() {
    if (phase !== "done") return;
    summary = null;
    statuses = {};
    errors = {};
    outPaths = {};
    await probe();
  }

  return {
    get open()        { return open; },
    get phase()       { return phase; },
    /** Extraction en cours — y compris en pause (le lot n'est pas terminé). */
    get running()     { return isActivePhase(phase); },
    get paused()      { return phase === "paused"; },
    get plan()        { return plan; },
    get probeError()  { return probeError; },
    get local()       { return local; },
    get statuses()    { return statuses; },
    get errors()      { return errors; },
    get outPaths()    { return outPaths; },
    get progress()    { return progress; },
    get summary()     { return summary; },
    get options()     {
      return {
        format: prefs.subExtractFormat,
        naming: prefs.subExtractNaming,
        pathMode: prefs.subExtractPathMode,
        customPath: prefs.subExtractCustomPath,
      };
    },
    get counts()      { return counts(); },
    get langs()       { return langGroups(plan, isSelected); },
    isSelected,
    openFor,
    openForTrack,
    openForSelection,
    show,
    close,
    probe,
    setLocal,
    setFormat,
    setNaming,
    setPathMode,
    setCustomPath,
    toggleTrack,
    setFileAll,
    setAll,
    setLangAll,
    start: () => start(),
    retryFailed,
    exportOptions,
    importOptions,
    resetOptions,
    pause,
    resume,
    skip,
    cancel,
    reveal,
    backToPlan,
  };
}

export const extraction = createExtractionStore();
