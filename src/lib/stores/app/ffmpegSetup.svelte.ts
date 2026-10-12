// ─────────────────────────────────────────────────────────────────────────────
// ffmpegSetup.svelte.ts — écran de premier lancement : FFmpeg.
//
// Au démarrage, vérifie que le FFmpeg configuré fonctionne (ffmpeg + ffprobe). Sinon
// ouvre une fenêtre qui propose : utiliser un FFmpeg trouvé sur le PC, le localiser à
// la main, ou le télécharger (build officielle vérifiée par SHA-256, côté backend).
// « Plus tard » masque la fenêtre pour la session ; elle reste rouvrable depuis
// Paramètres › FFmpeg.
// ─────────────────────────────────────────────────────────────────────────────

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { encoder } from "$lib/stores/encoder.svelte";

export interface FfmpegCandidate {
  path: string;
  version: string | null;
  source: "path" | "rencodex";
}

export interface FfmpegDetection {
  ready: boolean;
  configuredPath: string;
  configuredExists: boolean;
  configuredExecutable: boolean;
  ffprobePresent: boolean;
  version: string | null;
  candidates: FfmpegCandidate[];
  installDir: string;
}

export type SetupPhase =
  | "idle" | "checking" | "prepare" | "download" | "verify" | "extract" | "applying" | "done" | "error";

interface ProgressPayload {
  phase: "prepare" | "download" | "verify" | "extract";
  downloaded: number;
  total: number | null;
}

function msg(e: unknown): string {
  return typeof e === "string" ? e : e instanceof Error ? e.message : String(e);
}

function createFfmpegSetup() {
  let visible      = $state(false);
  let detection    = $state<FfmpegDetection | null>(null);
  let phase        = $state<SetupPhase>("idle");
  let downloaded   = $state(0);
  let total        = $state<number | null>(null);
  let error        = $state<string | null>(null);
  let doneVersion  = $state<string | null>(null);
  let lastApplied  = $state<string | null>(null);
  let appliedSeq   = $state(0);
  let dismissed    = false; // « Plus tard » : pas de réouverture automatique cette session

  const busy = () => ["prepare", "download", "verify", "extract", "applying", "checking"].includes(phase);

  async function detect(): Promise<FfmpegDetection | null> {
    try {
      detection = await invoke<FfmpegDetection>("detect_ffmpeg");
    } catch (e) {
      encoder.log(`Détection de FFmpeg impossible : ${msg(e)}`, "warn");
      detection = null;
    }
    return detection;
  }

  /** Au démarrage : n'ouvre la fenêtre que si FFmpeg est inutilisable. */
  async function check(): Promise<void> {
    const d = await detect();
    if (d && !d.ready && !dismissed) {
      phase = "idle";
      error = null;
      visible = true;
    }
  }

  /** Ouverture manuelle (Paramètres › FFmpeg). */
  async function open(): Promise<void> {
    if (busy()) { visible = true; return; }
    phase = "checking";
    error = null;
    await detect();
    phase = "idle";
    visible = true;
  }

  function close(): void {
    if (phase === "download" || phase === "prepare" || phase === "verify" || phase === "extract") return;
    visible = false;
    if (phase !== "done") dismissed = true;
    if (phase === "done" || phase === "error") phase = "idle";
  }

  async function apply(path: string): Promise<boolean> {
    phase = "applying";
    error = null;
    try {
      const version = await invoke<string>("apply_ffmpeg_path", { path });
      doneVersion = version || null;
      lastApplied = path;
      appliedSeq++;
      encoder.log(`FFmpeg configuré : ${path}${version ? ` (v${version})` : ""}`, "success");
      await detect();
      phase = "done";
      return true;
    } catch (e) {
      error = msg(e);
      phase = "error";
      return false;
    }
  }

  async function browse(): Promise<void> {
    const selected = await openDialog({
      multiple: false,
      title: "Choisir ffmpeg.exe",
      filters: [{ name: "FFmpeg", extensions: ["exe"] }],
    });
    if (typeof selected === "string" && selected) await apply(selected);
  }

  async function download(): Promise<void> {
    if (busy()) return;
    phase = "prepare";
    downloaded = 0;
    total = null;
    error = null;

    let unlisten: UnlistenFn | null = null;
    try {
      unlisten = await listen<ProgressPayload>("ffmpeg-download-progress", (ev) => {
        phase = ev.payload.phase;
        downloaded = ev.payload.downloaded;
        total = ev.payload.total;
      });
      const exe = await invoke<string>("download_ffmpeg");
      unlisten();
      unlisten = null;
      await apply(exe);
    } catch (e) {
      error = msg(e);
      phase = "error";
    } finally {
      unlisten?.();
    }
  }

  async function cancelDownload(): Promise<void> {
    try { await invoke("cancel_ffmpeg_download"); } catch { /* rien à annuler */ }
  }

  return {
    get visible()      { return visible; },
    get detection()    { return detection; },
    get phase()        { return phase; },
    get downloaded()   { return downloaded; },
    get total()        { return total; },
    get error()        { return error; },
    get doneVersion()  { return doneVersion; },
    get lastApplied()  { return lastApplied; },
    /** Incrémenté à chaque chemin appliqué : permet à Paramètres de se resynchroniser. */
    get appliedSeq()   { return appliedSeq; },
    /** 0–100, ou null si la taille totale est inconnue. */
    get percent(): number | null {
      if (!total || total <= 0) return null;
      return Math.min(100, (downloaded / total) * 100);
    },
    get busy()         { return busy(); },
    check,
    open,
    close,
    apply,
    browse,
    download,
    cancelDownload,
  };
}

export const ffmpegSetup = createFfmpegSetup();
