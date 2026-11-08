// searchStore.svelte.ts — recherche et téléchargement de sous-titres OpenSubtitles (état de l'onglet Inspector « Sous-titres »).
// Modèle : `files.store.svelte.ts` (événements Tauri + `epoch`). Logique pure : `searchModel.ts`.
//
// - Une recherche = une époque (`epoch`). Le Rust interrompt un lot dès qu'une époque plus récente arrive : plusieurs
//   fichiers sont donc traités EN SÉQUENCE (on attend `opensubtitles-search-done` avant de lancer le suivant).
// - Les événements d'une époque révolue sont ignorés. `cancelSearch()` incrémente l'époque : il n'y a pas de commande
//   d'annulation côté Rust (l'époque suffit).
// - Aucun secret ici : le Rust lit la config chiffrée lui-même ; les messages d'erreur ne contiennent ni clé ni mot de passe.

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { AppFile } from "#lib/stores/types";
import { openSubtitlesSettings } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
import type { Quota } from "#lib/stores/prefs/opensubtitlesModel";
import type { SearchStatus } from "#lib/inspector/subtitlesViewModel";
import {
  buildSearchRequest, isQuotaMessage, resetAtFromMessage,
  type SearchDonePayload, type SearchEventPayload, type SubtitleDownloadResult, type SubtitleSearchResult,
} from "./searchModel";

export interface FileSearch {
  status: SearchStatus;
  results: SubtitleSearchResult[];
  error: string | null;
}

export type DownloadState =
  | { state: "loading" }
  | { state: "done"; path: string; fileName: string; fromCache: boolean }
  | { state: "error"; message: string };

const IDLE: FileSearch = { status: "idle", results: [], error: null };

function createSearchStore() {
  /** Par chemin de fichier. */
  let searches = $state<Record<string, FileSearch>>({});
  let downloads = $state<Record<number, DownloadState>>({});
  let quota = $state<Quota | null>(null);
  let quotaExhausted = $state(false);

  let epoch = 0;
  /** Époque → chemin du fichier qui l'a lancée. */
  const epochPath = new Map<number, string>();
  let queue: AppFile[] = [];
  let running = false;
  let listening: Promise<void> | null = null;
  const unlisten: UnlistenFn[] = [];

  const patch = (path: string, p: Partial<FileSearch>) => {
    searches = { ...searches, [path]: { ...(searches[path] ?? IDLE), ...p } };
  };

  function markQuota(message: string) {
    quotaExhausted = true;
    quota = { remaining: 0, reset_at: resetAtFromMessage(message) ?? quota?.reset_at ?? null };
  }

  function onResult(e: SearchEventPayload) {
    if (e.epoch !== epoch) return; // époque révolue
    const path = epochPath.get(e.epoch);
    if (!path) return;
    if (e.status === "error") {
      const msg = e.error ?? "La recherche a échoué.";
      if (isQuotaMessage(msg)) markQuota(msg);
      patch(path, { status: isQuotaMessage(msg) ? "quota_exhausted" : "error", error: msg });
      return;
    }
    patch(path, { results: e.results, error: null });
  }

  let waiter: (() => void) | null = null;

  function onDone(d: SearchDonePayload) {
    if (d.epoch !== epoch) return;
    const path = epochPath.get(d.epoch);
    if (path) {
      const cur = searches[path];
      if (cur?.status === "searching") patch(path, { status: "done" });
    }
    waiter?.();
  }

  function ensureListening(): Promise<void> {
    listening ??= (async () => {
      unlisten.push(await listen<SearchEventPayload>("opensubtitles-search-result", (ev) => onResult(ev.payload)));
      unlisten.push(await listen<SearchDonePayload>("opensubtitles-search-done", (ev) => onDone(ev.payload)));
    })();
    return listening;
  }

  async function moviehashOf(path: string): Promise<string | null> {
    try {
      return await invoke<string>("compute_moviehash", { path });
    } catch {
      return null; // fichier illisible ou trop petit : la recherche continue sans hash
    }
  }

  async function runOne(file: AppFile): Promise<void> {
    const my = ++epoch;
    epochPath.set(my, file.path);
    patch(file.path, { status: "searching", results: [], error: null });
    const hash = await moviehashOf(file.path);
    if (my !== epoch) return; // annulée ou remplacée pendant le calcul du hash
    const request = buildSearchRequest(file, openSubtitlesSettings.languages, hash);
    const finished = new Promise<void>((resolve) => { waiter = resolve; });
    try {
      await invoke("search_subtitles", { requests: [request], epoch: my });
    } catch (e) {
      if (my === epoch) patch(file.path, { status: "error", error: String(e) });
      waiter = null;
      return;
    }
    await finished;
    waiter = null;
  }

  async function drain() {
    if (running) return;
    running = true;
    try {
      await ensureListening();
      while (queue.length > 0) {
        const next = queue.shift()!;
        await runOne(next);
      }
    } finally {
      running = false;
    }
  }

  /** Lance la recherche pour UN fichier (remplace une recherche en cours). */
  function startSearch(file: AppFile): Promise<void> {
    return startSearches([file]);
  }

  /** Lance une recherche par fichier, en séquence. Remplace une recherche en cours. */
  async function startSearches(files: readonly AppFile[]): Promise<void> {
    if (files.length === 0) return;
    cancelSearch();
    queue = [...files];
    for (const f of files) patch(f.path, { status: "searching", results: [], error: null });
    await drain();
  }

  /** Annule la recherche en cours et vide la file : les événements en vol sont ignorés (époque révolue). */
  function cancelSearch() {
    epoch++;
    queue = [];
    waiter?.();
    waiter = null;
    for (const [path, s] of Object.entries(searches)) {
      if (s.status === "searching") patch(path, { status: s.results.length > 0 ? "done" : "idle" });
    }
  }

  async function refreshQuota(): Promise<void> {
    try {
      const q = await invoke<Quota>("get_opensubtitles_quota");
      quota = q;
      quotaExhausted = q.remaining === 0;
    } catch {
      /* quota indisponible : on garde la dernière valeur connue */
    }
  }

  /** Télécharge un sous-titre (`file_id` = identifiant de `files[]`). Chaque appel consomme du quota, même en échec. */
  async function download(fileId: number): Promise<boolean> {
    if (quotaExhausted || downloads[fileId]?.state === "loading") return false;
    downloads = { ...downloads, [fileId]: { state: "loading" } };
    try {
      const r = await invoke<SubtitleDownloadResult>("download_subtitle", { fileId });
      downloads = { ...downloads, [fileId]: { state: "done", path: r.path, fileName: r.file_name, fromCache: r.from_cache } };
      await refreshQuota();
      return true;
    } catch (e) {
      const message = String(e);
      if (isQuotaMessage(message)) {
        markQuota(message);
        downloads = { ...downloads, [fileId]: { state: "error", message } };
      } else {
        downloads = { ...downloads, [fileId]: { state: "error", message } };
      }
      return false;
    }
  }

  function forFile(path: string | null): FileSearch {
    return (path && searches[path]) || IDLE;
  }

  function dispose() {
    for (const u of unlisten.splice(0)) u();
    listening = null;
  }

  return {
    get quota() { return quota; },
    get quotaExhausted() { return quotaExhausted; },
    get searches() { return searches; },
    get downloads() { return downloads; },
    forFile,
    startSearch,
    startSearches,
    cancelSearch,
    download,
    refreshQuota,
    dispose,
    /** Pour les tests : époque courante. */
    get _epoch() { return epoch; },
    _onResult: onResult,
    _onDone: onDone,
  };
}

export const subtitleSearch = createSearchStore();
