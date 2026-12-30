import { invoke } from "@tauri-apps/api/core";
import type { EncodeSummary, MachineSummary } from "../types";
import { isUsable } from "../encoding/resultVerdict";
import type { EncodedFileRow } from "../files/encodedFiles";
import { appLogFail } from "./appLog";
import { notice } from "./notice.svelte";

// ── Record d'un fichier ────────────────────────────────────────────────────
interface FileRecord {
  name:        string;
  original_mb: number;
  encoded_mb:  number;
  ratio_pct:   number;
}

// ── Session d'encodage ─────────────────────────────────────────────────────
interface EncodeSession {
  date:        string;
  files:       number;
  ratio_pct:   number;
  saved_mb:    number;
  encode_secs: number;
  /** Codec de la session (« mixed » = préréglages par fichier différents) ; absent = « hevc » (anciennes sessions). */
  video_codec?: "hevc" | "h264" | "mixed";
  /** Score de qualité moyen de la session ; absents si aucun fichier n'a été noté. */
  quality_metric?: "vmaf" | "ssim";
  quality_score?:  number;
  /** Récap machine du lot (moyennes, maximums) ; absent = lot non mesuré. */
  machine?: MachineSummary;
}

// ── Session d'extraction ───────────────────────────────────────────────────
interface ExtractSession {
  date:   string;
  files:  number;
  tracks: number;
}

interface RawStats {
  total_files:             number;
  total_launched:          number;
  total_original_mb:       number;
  total_encoded_mb:        number;
  sum_ratio_pct:           number;
  total_secs:              number;
  last_updated:            string | null;
  total_extracted_files:   number;
  total_extract_launched:  number;
  total_tracks_extracted:  number;
  record_heaviest:         FileRecord | null;
  record_best_ratio:       FileRecord | null;
  encode_sessions:         EncodeSession[];
  extract_sessions:        ExtractSession[];
}

// Le Rust remonte toutes les sessions sans filtre temporel.
// L'HistoryTab affiche les 10 premières via encodeSessions.slice(0, 10).
const MAX_SESSIONS = 200;

function emptyStats(): RawStats {
  return {
    total_files: 0,
    total_launched: 0,
    total_original_mb: 0,
    total_encoded_mb: 0,
    sum_ratio_pct: 0,
    total_secs: 0,
    last_updated: null,
    total_extracted_files: 0,
    total_extract_launched: 0,
    total_tracks_extracted: 0,
    record_heaviest: null,
    record_best_ratio: null,
    encode_sessions: [],
    extract_sessions: [],
  };
}

function createStats() {
  let loaded               = $state(false);
  let totalFiles           = $state(0);
  let totalLaunched        = $state(0);
  let totalOriginalMb      = $state(0);
  let totalEncodedMb       = $state(0);
  let sumRatioPct          = $state(0);
  let totalSecs            = $state(0);
  let lastUpdated          = $state<string | null>(null);
  let totalExtractedFiles  = $state(0);
  let totalExtractLaunched = $state(0);
  let totalTracksExtracted = $state(0);
  let recordHeaviest       = $state<FileRecord | null>(null);
  let recordBestRatio      = $state<FileRecord | null>(null);
  let encodeSessions       = $state<EncodeSession[]>([]);
  let extractSessions      = $state<ExtractSession[]>([]);
  let encodedFiles         = $state<EncodedFileRow[]>([]);

  // Historique détaillé par fichier : chargé à part (table `encoded_files`).
  async function loadEncodedFiles() {
    try {
      encodedFiles = await invoke<EncodedFileRow[]>("load_encoded_files", { limit: 2000 });
    } catch (e) {
      appLogFail(e, "Historique des encodages illisible");
    }
  }

  // ── Persistance ─────────────────────────────────────────────────────────

  async function persist() {
    const raw: RawStats = {
      total_files:             totalFiles,
      total_launched:          totalLaunched,
      total_original_mb:       totalOriginalMb,
      total_encoded_mb:        totalEncodedMb,
      sum_ratio_pct:           sumRatioPct,
      total_secs:              totalSecs,
      last_updated:            lastUpdated,
      total_extracted_files:   totalExtractedFiles,
      total_extract_launched:  totalExtractLaunched,
      total_tracks_extracted:  totalTracksExtracted,
      record_heaviest:         recordHeaviest,
      record_best_ratio:       recordBestRatio,
      encode_sessions:         encodeSessions,
      extract_sessions:        extractSessions,
    };

    try {
      await invoke("save_stats", { stats: raw });
    } catch (e) {
      appLogFail(e, "Statistiques non enregistrées");
    }
  }

  // ── Init ─────────────────────────────────────────────────────────────────

  async function init() {
    if (loaded) {
      return;
    }

    try {
      const raw = await invoke<RawStats>("load_stats");

      totalFiles           = raw.total_files            ?? 0;
      totalLaunched        = raw.total_launched         ?? 0;
      totalOriginalMb      = raw.total_original_mb      ?? 0;
      totalEncodedMb       = raw.total_encoded_mb       ?? 0;
      sumRatioPct          = raw.sum_ratio_pct          ?? 0;
      totalSecs            = raw.total_secs             ?? 0;
      lastUpdated          = raw.last_updated           ?? null;
      totalExtractedFiles  = raw.total_extracted_files  ?? 0;
      totalExtractLaunched = raw.total_extract_launched ?? 0;
      totalTracksExtracted = raw.total_tracks_extracted ?? 0;
      recordHeaviest       = raw.record_heaviest        ?? null;
      recordBestRatio      = raw.record_best_ratio      ?? null;
      encodeSessions       = raw.encode_sessions        ?? [];
      extractSessions      = raw.extract_sessions       ?? [];
      await loadEncodedFiles();

    } catch (e) {
      appLogFail(e, "Statistiques illisibles");
    } finally {
      loaded = true;
    }
  }

  // ── Encodage ─────────────────────────────────────────────────────────────

  async function recordSummary(summary: EncodeSummary, videoCodec: EncodeSession["video_codec"] = "hevc") {
    const okFiles = summary.files.filter(f => isUsable(f) && f.original_mb > 0);

    totalLaunched += summary.files.length;

    if (okFiles.length > 0) {
      let sessionOriginalMb = 0;
      let sessionEncodedMb  = 0;

      for (const f of okFiles) {
        totalFiles      += 1;
        totalOriginalMb += f.original_mb;
        totalEncodedMb  += f.encoded_mb;
        const ratio      = ((f.original_mb - f.encoded_mb) / f.original_mb) * 100;
        sumRatioPct     += ratio;
        sessionOriginalMb += f.original_mb;
        sessionEncodedMb  += f.encoded_mb;

        if (!recordHeaviest || f.original_mb > recordHeaviest.original_mb) {
          recordHeaviest = { name: f.name ?? "—", original_mb: f.original_mb, encoded_mb: f.encoded_mb, ratio_pct: ratio };
        }
        if (!recordBestRatio || ratio > recordBestRatio.ratio_pct) {
          recordBestRatio = { name: f.name ?? "—", original_mb: f.original_mb, encoded_mb: f.encoded_mb, ratio_pct: ratio };
        }
      }

      const sessionRatio = sessionOriginalMb > 0
        ? ((sessionOriginalMb - sessionEncodedMb) / sessionOriginalMb) * 100
        : 0;
      const newSession: EncodeSession = {
        date:        new Date().toISOString(),
        files:       okFiles.length,
        ratio_pct:   sessionRatio,
        saved_mb:    Math.max(0, sessionOriginalMb - sessionEncodedMb),
        encode_secs: summary.total_secs,
        video_codec: videoCodec,
        // Clés ajoutées seulement si un score existe : la session reste identique à avant sinon.
        ...(summary.quality_metric && typeof summary.quality_score === "number"
          ? { quality_metric: summary.quality_metric, quality_score: summary.quality_score }
          : {}),
        ...(summary.machine ? { machine: summary.machine } : {}),
      };
      encodeSessions = [newSession, ...encodeSessions].slice(0, MAX_SESSIONS);
    }

    if (summary.total_secs > 0) {
      totalSecs += summary.total_secs;
    }

    lastUpdated = new Date().toISOString();

    await persist();
    // Les lignes `encoded_files` sont écrites côté Rust à chaque fichier terminé.
    await loadEncodedFiles();
  }

  // ── Extraction ───────────────────────────────────────────────────────────

  type ExtractFile = { sub_extract_status: string; streams: Array<{ codec_type: string; language: string }> };

  async function recordExtraction(files: ExtractFile[], selSubs: Set<string>) {
    const launched = files.filter((f: ExtractFile) => f.sub_extract_status !== "none");
    const ok       = launched.filter((f: ExtractFile) => f.sub_extract_status === "done");

    totalExtractLaunched += launched.length;
    totalExtractedFiles  += ok.length;

    let sessionTracks = 0;
    for (const f of ok) {
      const trackCount = f.streams.filter(
        s => s.codec_type === "subtitle" && selSubs.has(s.language)
      ).length;
      const n = Math.max(1, trackCount);
      totalTracksExtracted += n;
      sessionTracks        += n;
    }

    if (ok.length > 0) {
      const newSession: ExtractSession = {
        date:   new Date().toISOString(),
        files:  ok.length,
        tracks: sessionTracks,
      };
      extractSessions = [newSession, ...extractSessions].slice(0, MAX_SESSIONS);
    }

    lastUpdated = new Date().toISOString();
    await persist();
  }

  /**
   * Enregistre un lot d'extraction à partir du résultat réel du backend
   * (fichiers lancés / fichiers avec au moins une piste écrite / pistes écrites),
   * contrairement à `recordExtraction` qui devinait d'après les langues cochées.
   */
  async function recordExtractionBatch(launched: number, okFiles: number, tracks: number) {
    totalExtractLaunched += launched;
    totalExtractedFiles  += okFiles;
    totalTracksExtracted += tracks;

    if (okFiles > 0) {
      const newSession: ExtractSession = {
        date:   new Date().toISOString(),
        files:  okFiles,
        tracks,
      };
      extractSessions = [newSession, ...extractSessions].slice(0, MAX_SESSIONS);
    }

    lastUpdated = new Date().toISOString();
    await persist();
  }

  // ── Reset ────────────────────────────────────────────────────────────────

  async function reset() {
    // BUG-03 : on appelle désormais la commande dédiée `reset_stats`, qui vide
    // réellement les tables `encode_sessions` / `extract_sessions` /
    // `file_records` côté SQLite. Un simple `persist()` avec des tableaux
    // vides ne faisait qu'UPSERT la ligne de compteurs — les anciennes
    // sessions et records restaient en base et réapparaissaient au
    // redémarrage puisque `load_stats` recharge toutes les lignes existantes.
    const e = emptyStats();
    totalFiles           = e.total_files;
    totalLaunched        = e.total_launched;
    totalOriginalMb      = e.total_original_mb;
    totalEncodedMb       = e.total_encoded_mb;
    sumRatioPct          = e.sum_ratio_pct;
    totalSecs            = e.total_secs;
    lastUpdated          = e.last_updated;
    totalExtractedFiles  = e.total_extracted_files;
    totalExtractLaunched = e.total_extract_launched;
    totalTracksExtracted = e.total_tracks_extracted;
    recordHeaviest       = e.record_heaviest;
    recordBestRatio      = e.record_best_ratio;
    encodeSessions       = e.encode_sessions;
    extractSessions      = e.extract_sessions;
    encodedFiles         = [];

    try {
      await invoke("reset_stats");
    } catch (err) {
      appLogFail(err, "Réinitialisation des statistiques impossible");
      notice.show("Statistiques non réinitialisées sur le disque : voir le journal");
    }
  }

  // ── Suppression ciblée dans l'historique ────────────────────────────────
  // Définitive (SQLite). Seules les lignes choisies disparaissent : les compteurs globaux (table `stats`) et les
  // records ne sont pas recalculés. Renvoie `false` si le backend a refusé (l'état local reste alors intact).

  const sessionKey = (s: { date: string; files: number }) => `${s.date}|${s.files}`;
  const fileKey = (r: { name: string; encoded_at: string }) => `${r.name}|${r.encoded_at}`;

  async function deleteEncodeSessions(list: readonly EncodeSession[]): Promise<boolean> {
    if (!list.length) return true;
    try {
      await invoke("delete_encode_sessions", { keys: list.map((s) => ({ date: s.date, files: s.files })) });
    } catch (e) {
      console.error("Impossible de supprimer les sessions d'encodage :", e);
      return false;
    }
    const gone = new Set(list.map(sessionKey));
    encodeSessions = encodeSessions.filter((s) => !gone.has(sessionKey(s)));
    return true;
  }

  async function deleteExtractSessions(list: readonly ExtractSession[]): Promise<boolean> {
    if (!list.length) return true;
    try {
      await invoke("delete_extract_sessions", { keys: list.map((s) => ({ date: s.date, files: s.files })) });
    } catch (e) {
      console.error("Impossible de supprimer les sessions d'extraction :", e);
      return false;
    }
    const gone = new Set(list.map(sessionKey));
    extractSessions = extractSessions.filter((s) => !gone.has(sessionKey(s)));
    return true;
  }

  async function deleteEncodedFiles(list: readonly EncodedFileRow[]): Promise<boolean> {
    if (!list.length) return true;
    try {
      await invoke("delete_encoded_files", { keys: list.map((r) => ({ name: r.name, encoded_at: r.encoded_at })) });
    } catch (e) {
      console.error("Impossible de supprimer des fichiers de l'historique :", e);
      return false;
    }
    const gone = new Set(list.map(fileKey));
    encodedFiles = encodedFiles.filter((r) => !gone.has(fileKey(r)));
    return true;
  }

  // ── API publique ─────────────────────────────────────────────────────────

  return {
    get loaded()             { return loaded; },
    get totalFiles()         { return totalFiles; },
    get totalLaunched()      { return totalLaunched; },
    get totalOriginalMb()    { return totalOriginalMb; },
    get totalEncodedMb()     { return totalEncodedMb; },
    get totalSecs()          { return totalSecs; },
    get totalSavedMb()       { return Math.max(0, totalOriginalMb - totalEncodedMb); },
    get avgInputMb()         { return totalFiles > 0 ? totalOriginalMb / totalFiles : 0; },
    get avgOutputMb()        { return totalFiles > 0 ? totalEncodedMb  / totalFiles : 0; },
    get avgRatioPct()        { return totalFiles > 0 ? sumRatioPct / totalFiles : 0; },
    get avgSecs()            { return totalFiles > 0 ? totalSecs / totalFiles : 0; },
    get lastUpdated()        { return lastUpdated; },
    get recordHeaviest()     { return recordHeaviest; },
    get recordBestRatio()    { return recordBestRatio; },
    get encodeSessions()     { return encodeSessions; },
    get extractSessions()    { return extractSessions; },
    get encodedFiles()       { return encodedFiles; },
    get totalExtractedFiles()  { return totalExtractedFiles; },
    get totalExtractLaunched() { return totalExtractLaunched; },
    get totalTracksExtracted() { return totalTracksExtracted; },
    get avgTracksPerFile()     { return totalExtractedFiles > 0 ? totalTracksExtracted / totalExtractedFiles : 0; },
    init,
    loadEncodedFiles,
    recordSummary,
    recordExtraction,
    recordExtractionBatch,
    reset,
    deleteEncodeSessions,
    deleteExtractSessions,
    deleteEncodedFiles,
  };
}

export const stats = createStats();
export type { EncodeSession, ExtractSession, FileRecord };