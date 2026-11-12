// thumbnails.svelte.ts — vignettes de la vue grille (direction Studio).
// Une image par fichier, générée par la commande EXISTANTE `generate_thumbnail` (même chemin que l'éditeur de chapitres),
// à la demande (tuile visible), DEUX à la fois au plus, gardée en mémoire pour la session (rien sur le disque).
// Le cache est borné (les plus anciennes sont oubliées). La logique est injectable (`fetcher`) : testable sans Tauri.

import { SvelteMap } from "svelte/reactivity";
import { invoke } from "@tauri-apps/api/core";

export type ThumbState = { status: "loading" } | { status: "ok"; src: string } | { status: "error" };

/** Produit l'image (data URI) de `path` à l'horodatage `at` (« HH:MM:SS »). */
export type ThumbFetcher = (path: string, at: string) => Promise<string>;

/** La commande renvoie le JPEG en base64 BRUT : on en fait une data URI affichable (comme l'éditeur de chapitres). */
export const toJpegDataUri = (b64: string) => (b64.startsWith("data:") ? b64 : `data:image/jpeg;base64,${b64}`);

const tauriFetcher: ThumbFetcher = async (path, at) =>
  toJpegDataUri(await invoke<string>("generate_thumbnail", { path, timestamp: at }));

export class ThumbnailStore {
  /** État par fichier (réactif). Absent = jamais demandé. */
  readonly states = new SvelteMap<string, ThumbState>();
  #queue: { path: string; at: string }[] = [];
  #running = 0;

  constructor(
    private readonly fetcher: ThumbFetcher = tauriFetcher,
    private readonly concurrency = 2,
    private readonly max = 400,
  ) {}

  get(path: string): ThumbState | undefined {
    return this.states.get(path);
  }

  /** Demande la vignette de `path` (sans effet si elle est déjà prête, en cours ou en file). */
  request(path: string, at: string): void {
    if (this.states.has(path)) return;
    this.states.set(path, { status: "loading" });
    this.#queue.push({ path, at });
    this.#pump();
  }

  /** Tuile sortie de l'écran avant son tour : la demande est retirée de la file (elle reviendra à la prochaine apparition). */
  cancel(path: string): void {
    const i = this.#queue.findIndex((q) => q.path === path);
    if (i < 0) return;
    this.#queue.splice(i, 1);
    this.states.delete(path);
  }

  #pump(): void {
    while (this.#running < this.concurrency && this.#queue.length > 0) {
      const job = this.#queue.shift()!;
      this.#running++;
      this.fetcher(job.path, job.at)
        .then((src) => this.#store(job.path, { status: "ok", src }))
        .catch(() => this.#store(job.path, { status: "error" }))
        .finally(() => { this.#running--; this.#pump(); });
    }
  }

  #store(path: string, state: ThumbState): void {
    this.states.delete(path); // réinsertion : la plus récente en dernier (ordre d'oubli)
    this.states.set(path, state);
    while (this.states.size > this.max) {
      const oldest = this.states.keys().next().value as string;
      this.states.delete(oldest);
    }
  }
}

export const thumbnails = new ThumbnailStore();
