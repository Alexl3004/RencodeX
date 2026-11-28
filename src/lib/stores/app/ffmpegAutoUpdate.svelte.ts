// ffmpegAutoUpdate.svelte.ts — Paramètres › FFmpeg › « Installer automatiquement les mises à jour ». Persisté localement.
// Au démarrage (vérification silencieuse déjà existante), si une build stable plus récente existe, que le FFmpeg utilisé
// est celui installé par RenCodeX et qu'aucun encodage ne tourne, l'installation se lance (fenêtre de progression
// habituelle). Un FFmpeg externe n'est jamais remplacé automatiquement : seule la ligne de journal le signale.
import { ffmpegSetup } from "./ffmpegSetup.svelte";
import { encoder } from "#lib/stores/encoder.svelte";

export const FFMPEG_AUTO_UPDATE_STORAGE_KEY = "rencodex.ffmpegAutoUpdate";

function read(): boolean {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(FFMPEG_AUTO_UPDATE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

class FfmpegAutoUpdateStore {
  enabled = $state<boolean>(read());

  set(v: boolean) {
    this.enabled = v;
    try { localStorage.setItem(FFMPEG_AUTO_UPDATE_STORAGE_KEY, v ? "1" : "0"); } catch { /* reste en mémoire */ }
  }

  /** Vérification de démarrage ; installe si le réglage est actif et que les conditions sont réunies. */
  async checkAtStartup(): Promise<void> {
    const info = await ffmpegSetup.checkUpdate(true);
    if (!this.enabled || !info || info.status !== "update_available" || !info.isManaged) return;
    if (encoder.encoding || ffmpegSetup.busy) return;
    encoder.log(`Installation automatique de FFmpeg ${info.latestVersion}`, "info");
    await ffmpegSetup.installUpdate();
  }
}

export const ffmpegAutoUpdate = new FfmpegAutoUpdateStore();
