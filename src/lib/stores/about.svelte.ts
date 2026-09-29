// ─────────────────────────────────────────────────────────────────────────────
// about.svelte.ts — état réactif de l'onglet « À propos » :
//   • version installée (app + runtime Tauri)
//   • vérification manuelle des mises à jour
//   • installation à la demande, avec progression du téléchargement
//
// Volontairement séparé de updater.svelte.ts : ce dernier gère la vérification
// silencieuse du démarrage (installation automatique). Ici, l'utilisateur garde
// la main : on vérifie, on affiche, puis on installe seulement sur clic.
// ─────────────────────────────────────────────────────────────────────────────

import { getTauriVersion, getVersion } from "@tauri-apps/api/app";
import { check, type DownloadEvent, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";

export type UpdateStatus =
  | "idle"
  | "checking"
  | "uptodate"
  | "available"
  | "downloading"
  | "installing"
  | "error";

function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

function createAbout() {
  let version       = $state<string | null>(null);
  let tauriVersion  = $state<string | null>(null);
  let status        = $state<UpdateStatus>("idle");
  let latestVersion = $state<string | null>(null);
  let notes         = $state<string | null>(null);
  let publishedAt   = $state<string | null>(null);
  let error         = $state<string | null>(null);
  let lastCheckedAt = $state<number | null>(null);
  let downloaded    = $state(0);
  let total         = $state<number | null>(null);

  // Objet Update natif retourné par check() — non réactif, réutilisé par install().
  let pending: Update | null = null;

  const busy = () =>
    status === "checking" || status === "downloading" || status === "installing";

  /** Charge la version installée (idempotent). Ne lève jamais. */
  async function init() {
    if (version === null) {
      try { version = await getVersion(); } catch { /* affichera « — » */ }
    }
    if (tauriVersion === null) {
      try { tauriVersion = await getTauriVersion(); } catch { /* idem */ }
    }
  }

  /** Vérifie s'il existe une version plus récente. N'installe rien. */
  async function checkNow() {
    if (busy()) return;
    status = "checking";
    error  = null;
    try {
      const update = await check();
      lastCheckedAt = Date.now();
      if (!update) {
        pending = null;
        latestVersion = null;
        notes = null;
        publishedAt = null;
        status = "uptodate";
        return;
      }
      pending       = update;
      latestVersion = update.version;
      notes         = update.body ?? null;
      publishedAt   = update.date ?? null;
      status        = "available";
    } catch (e) {
      lastCheckedAt = Date.now();
      pending = null;
      error   = errorMessage(e);
      status  = "error";
    }
  }

  /** Télécharge et installe la mise à jour trouvée, puis relance l'app. */
  async function install() {
    if (status !== "available" || !pending) return;
    status     = "downloading";
    downloaded = 0;
    total      = null;
    error      = null;
    try {
      await pending.downloadAndInstall((ev: DownloadEvent) => {
        if (ev.event === "Started") {
          total = ev.data.contentLength ?? null;
        } else if (ev.event === "Progress") {
          downloaded += ev.data.chunkLength;
        } else if (ev.event === "Finished") {
          status = "installing";
        }
      });
      status = "installing";
      // Sous Windows l'installeur ferme l'app lui-même ; ailleurs on relance.
      await relaunch();
    } catch (e) {
      error  = errorMessage(e);
      status = "error";
    }
  }

  return {
    get version()       { return version; },
    get tauriVersion()  { return tauriVersion; },
    get status()        { return status; },
    get latestVersion() { return latestVersion; },
    get notes()         { return notes; },
    get publishedAt()   { return publishedAt; },
    get error()         { return error; },
    get lastCheckedAt() { return lastCheckedAt; },
    get downloaded()    { return downloaded; },
    get total()         { return total; },
    /** 0–100, ou null si la taille totale est inconnue. */
    get progress(): number | null {
      if (!total || total <= 0) return null;
      return Math.min(100, (downloaded / total) * 100);
    },
    init,
    checkNow,
    install,
  };
}

export const about = createAbout();