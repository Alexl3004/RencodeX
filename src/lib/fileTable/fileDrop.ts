// Dépôt de fichiers/dossiers depuis l'OS — point d'entrée UNIQUE (listener Tauri).
// +page.svelte n'écoute pas ces events, pour éviter un double appel à addFiles().
// Deux noms d'event couvrent Tauri v1 (tauri://file-drop) et v2 (tauri://drag-drop).
// ⚠️ Ne pas ajouter d'autre listener de drop ailleurs (cf. 5d82fd0, 2fac334).
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { encoder } from "$lib/stores/encoder.svelte";

export const VIDEO_EXTENSIONS = ["mp4", "mkv", "avi", "mov", "flv"];

const DROP_EVENTS = [
  "tauri://drag-drop", // Tauri v2 (nom canonique)
  "tauri://file-drop", // Tauri v1 / compat
  // "tauri://drop" volontairement absent — alias non documenté, évite un 3e appel addFiles()
];

type DropPayload = { paths: string[]; position: { x: number; y: number } } | string[];

export function extractPaths(payload: DropPayload | undefined): string[] {
  if (Array.isArray(payload)) return payload; // v1 : string[]
  return payload?.paths ?? [];
}

/** Dossiers scannés récursivement côté Rust ; repli sur les chemins bruts si la commande échoue. */
export function handleDroppedPaths(paths: string[]): void {
  if (encoder.encoding || paths.length === 0) return;
  invoke<string[]>("expand_dropped_paths", { paths, extensions: VIDEO_EXTENSIONS })
    .then((expanded) => {
      if (expanded.length === 0) {
        encoder.log("Aucun fichier vidéo dans les éléments déposés", "warn");
        return;
      }
      return encoder.addFiles(expanded);
    })
    .catch(() => encoder.addFiles(paths));
}

/**
 * Démarre l'écoute. `ondrop` est appelé à chaque dépôt (après handleDroppedPaths),
 * pour que l'UI réinitialise son état de survol. Retourne la fonction d'arrêt.
 */
export function startFileDropListener(ondrop?: () => void): () => void {
  const unlisteners: UnlistenFn[] = [];
  let disposed = false;

  (async () => {
    for (const name of DROP_EVENTS) {
      try {
        const u = await listen<DropPayload>(name, (event) => {
          handleDroppedPaths(extractPaths(event.payload));
          ondrop?.();
        });
        if (disposed) u();
        else unlisteners.push(u);
      } catch {
        // Event non supporté sur cette version de Tauri — ignoré silencieusement
      }
    }
  })().catch(() => {});

  return () => {
    disposed = true;
    unlisteners.forEach((u) => u());
  };
}
