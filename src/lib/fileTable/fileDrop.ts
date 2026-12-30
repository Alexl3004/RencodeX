// Dépôt de fichiers/dossiers depuis l'OS — point d'entrée UNIQUE (listener Tauri).
// +page.svelte n'écoute pas ces events, pour éviter un double appel à addFiles().
// Deux noms d'event couvrent Tauri v1 (tauri://file-drop) et v2 (tauri://drag-drop).
// ⚠️ Ne pas ajouter d'autre listener de drop ailleurs (cf. 5d82fd0, 2fac334).
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { encoder } from "#lib/stores/encoder.svelte";
import { notice } from "#lib/stores/app/notice.svelte";
import { extensionOf, KNOWN_VIDEO_EXTENSIONS, notVideoNotice } from "./videoFormats";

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
  invoke<string[]>("expand_dropped_paths", { paths, extensions: KNOWN_VIDEO_EXTENSIONS })
    .then((expanded) => {
      if (!expanded.some((p) => KNOWN_VIDEO_EXTENSIONS.includes(extensionOf(p)))) {
        // Dossier sans vidéo : rien à nommer.
        const text = notVideoNotice(expanded) || "Aucune vidéo dans les éléments déposés";
        encoder.log(text, "warn");
        notice.show(text);
        return;
      }
      return encoder.addFiles(expanded);
    })
    .catch(() => encoder.addFiles(paths));
}

/**
 * Démarre l'écoute. `ondrop` est appelé à chaque dépôt (après handleDroppedPaths), pour que l'UI
 * réinitialise son état de survol ; `onhover(true|false)` suit l'entrée / la sortie du curseur
 * pendant le glisser. Retourne la fonction d'arrêt.
 *
 * Avec `dragDropEnabled` (réglage Tauri par défaut), la webview intercepte le glisser natif : les
 * events DOM `dragenter` / `dragleave` ne partent donc pas et seuls les events Tauri sont fiables.
 * On passe par `onDragDropEvent` (un seul listener pour enter / over / leave / drop) ; les noms
 * d'events bruts ne servent que de repli si cette API est indisponible.
 */
export function startFileDropListener(
  ondrop?: () => void,
  onhover?: (over: boolean, paths?: string[]) => void,
): () => void {
  const unlisteners: UnlistenFn[] = [];
  let disposed = false;

  const keep = (u: UnlistenFn) => {
    if (disposed) u();
    else unlisteners.push(u);
  };
  const dropped = (paths: string[]) => {
    onhover?.(false);
    handleDroppedPaths(paths);
    ondrop?.();
  };

  (async () => {
    try {
      keep(
        await getCurrentWebview().onDragDropEvent((event) => {
          const p = event.payload;
          if (p.type === "enter") onhover?.(true, p.paths);
          else if (p.type === "over") onhover?.(true);
          else if (p.type === "leave") onhover?.(false);
          else if (p.type === "drop") dropped(p.paths);
        }),
      );
      return;
    } catch {
      // API indisponible : repli sur les events bruts ci-dessous
    }
    for (const name of DROP_EVENTS) {
      try {
        keep(await listen<DropPayload>(name, (event) => dropped(extractPaths(event.payload))));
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
