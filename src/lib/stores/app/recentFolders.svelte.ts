// recentFolders.svelte.ts — derniers dossiers ouverts avec « Ajouter un dossier » (état vide de la file, direction Studio).
// Confort d'interface : stockage local du navigateur (comme les dernières teams), hors configuration exportée.
// Chaque entrée garde le nombre de fichiers vidéo trouvés au dernier scan (affichage seulement).

export const RECENT_FOLDERS_STORAGE_KEY = "rencodex.recentFolders";
export const RECENT_FOLDERS_MAX = 5;

export interface RecentFolder {
  path: string;
  /** Fichiers vidéo trouvés au dernier scan. */
  count: number;
}

/** Comparaison de chemins Windows : casse et séparateur final ignorés. */
const keyOf = (p: string) => p.replace(/[\\/]+$/, "").toLowerCase();

/** Ajoute (ou remonte) `folder` en tête, sans doublon, borné à `max`. Pur : testable. */
export function pushRecentFolder(list: readonly RecentFolder[], folder: RecentFolder, max = RECENT_FOLDERS_MAX): RecentFolder[] {
  const k = keyOf(folder.path);
  return [folder, ...list.filter((f) => keyOf(f.path) !== k)].slice(0, max);
}

/** Retire `path` de la liste (dossier introuvable). Pur. */
export function dropRecentFolder(list: readonly RecentFolder[], path: string): RecentFolder[] {
  const k = keyOf(path);
  return list.filter((f) => keyOf(f.path) !== k);
}

/** Relit une valeur stockée : entrées invalides écartées, doublons retirés, bornée. Pur. */
export function sanitizeRecentFolders(raw: unknown, max = RECENT_FOLDERS_MAX): RecentFolder[] {
  if (!Array.isArray(raw)) return [];
  let out: RecentFolder[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const { path, count } = r as { path?: unknown; count?: unknown };
    if (typeof path !== "string" || !path.trim()) continue;
    if (out.some((f) => keyOf(f.path) === keyOf(path))) continue;
    out.push({ path, count: typeof count === "number" && count >= 0 ? Math.floor(count) : 0 });
  }
  if (out.length > max) out = out.slice(0, max);
  return out;
}

function load(): RecentFolder[] {
  try {
    const raw = localStorage.getItem(RECENT_FOLDERS_STORAGE_KEY);
    return raw ? sanitizeRecentFolders(JSON.parse(raw)) : [];
  } catch {
    return []; // stockage indisponible ou JSON invalide
  }
}

class RecentFoldersStore {
  list = $state<RecentFolder[]>(typeof localStorage === "undefined" ? [] : load());

  #save() {
    try {
      localStorage.setItem(RECENT_FOLDERS_STORAGE_KEY, JSON.stringify(this.list));
    } catch {
      /* quota / indisponible : la liste reste en mémoire */
    }
  }

  remember(path: string, count: number) {
    if (!path.trim()) return;
    this.list = pushRecentFolder(this.list, { path, count });
    this.#save();
  }

  forget(path: string) {
    this.list = dropRecentFolder(this.list, path);
    this.#save();
  }
}

export const recentFolders = new RecentFoldersStore();
