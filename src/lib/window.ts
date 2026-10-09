// Affiche la fenêtre principale. Elle est créée cachée (tauri.conf.json,
// "visible": false) pour que tauri-plugin-window-state la place avant qu'elle
// ne soit visible : pas de flash à la position par défaut.
// Sans effet (et sans erreur) hors de Tauri, ex. `vite dev` dans un navigateur.
import { getCurrentWindow } from "@tauri-apps/api/window";

export async function showMainWindow(): Promise<void> {
  try {
    // Laisse le premier rendu se peindre avant d'afficher la fenêtre.
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    await getCurrentWindow().show();
  } catch { /* hors Tauri ou fenêtre déjà visible */ }
}