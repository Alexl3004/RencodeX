// addSubtitleFile.ts — ajouter un sous-titre local (.srt / .ass) à un fichier : choix du fichier, puis l'aperçu vidéo et
// calage habituel. Partagé par la partie Sous-titres et la bande « Sous-titres » de l'onglet Pistes.

import { syncView } from "#lib/stores/app/syncView.svelte";

export async function addSubtitleFile(path: string): Promise<void> {
  const dialog = await import("@tauri-apps/plugin-dialog");
  const srtPath = await dialog.open({ filters: [{ name: "Sous-titres", extensions: ["srt", "ass"] }], multiple: false });
  if (typeof srtPath === "string" && srtPath) syncView.open({ kind: "download", path, result: null, srtPath });
}
