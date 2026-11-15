// posters.svelte.ts — affiches TMDB des œuvres (en-têtes d'œuvre de la file, colonne de vues ; direction Studio).
//
// L'adresse de l'affiche n'est pas rangée sur les fichiers : elle est demandée par la commande EXISTANTE
// `preview_tmdb_id` (celle d'« Identifier par ID TMDB », clé TMDB de l'utilisateur), UNE requête par œuvre, une à la
// fois, et seulement pour les œuvres déjà identifiées par la détection (voir posterModel). Seul l'identifiant TMDB est
// envoyé. Le résultat (adresse, ou « pas d'affiche ») est gardé localement, borné : pas de nouvelle requête aux
// lancements suivants. Une erreur réseau n'est PAS mémorisée (nouvel essai au prochain lancement).
// Fetcher injectable : testable sans Tauri.

import { SvelteMap } from "svelte/reactivity";
import { invoke } from "@tauri-apps/api/core";
import { isTmdbPreview } from "#lib/stores/files/remoteKind";
import { tmdbRefKey, type TmdbRef } from "#lib/fileTable/posterModel";

export const POSTERS_STORAGE_KEY = "rencodex.posters";
export const POSTERS_MAX = 200;

export type PosterState = { status: "loading" } | { status: "ok"; url: string } | { status: "none" };

/** Adresse de l'affiche (ou `null` : la fiche n'en a pas). Rejette en cas d'erreur (réseau, clé…). */
export type PosterFetcher = (ref: TmdbRef) => Promise<string | null>;

const tauriFetcher: PosterFetcher = async (ref) => {
  const preview: unknown = await invoke("preview_tmdb_id", { tmdbId: ref.id, mediaType: ref.mediaType });
  if (!isTmdbPreview(preview)) throw new Error("Réponse TMDB inattendue");
  return preview.poster_url;
};

/** Relit le cache stocké : { clé: adresse | null }, entrées invalides écartées, borné. Pur. */
export function sanitizePosterCache(raw: unknown, max = POSTERS_MAX): [string, string | null][] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const out: [string, string | null][] = [];
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^(tv|movie):\d+$/.test(k)) continue;
    if (v === null || (typeof v === "string" && v.startsWith("https://image.tmdb.org/"))) out.push([k, v]);
  }
  return out.slice(-max);
}

export class PosterStore {
  readonly states = new SvelteMap<string, PosterState>();
  #queue: TmdbRef[] = [];
  #busy = false;
  /** Échecs de la session : jamais écrits dans le cache local. */
  #failed = new Set<string>();

  constructor(
    private readonly fetcher: PosterFetcher = tauriFetcher,
    private readonly storage: Pick<Storage, "getItem" | "setItem"> | null = typeof localStorage === "undefined" ? null : localStorage,
    private readonly max = POSTERS_MAX,
  ) {
    try {
      const raw = this.storage?.getItem(POSTERS_STORAGE_KEY);
      for (const [k, v] of sanitizePosterCache(raw ? JSON.parse(raw) : null, max)) {
        this.states.set(k, v ? { status: "ok", url: v } : { status: "none" });
      }
    } catch {
      /* stockage indisponible ou JSON invalide : cache vide */
    }
  }

  get(ref: TmdbRef | null): PosterState | undefined {
    return ref ? this.states.get(tmdbRefKey(ref)) : undefined;
  }

  /** Demande l'affiche de `ref` (sans effet si elle est connue, en cours ou en file). */
  request(ref: TmdbRef): void {
    const k = tmdbRefKey(ref);
    if (this.states.has(k)) return;
    this.states.set(k, { status: "loading" });
    this.#queue.push(ref);
    void this.#pump();
  }

  async #pump(): Promise<void> {
    if (this.#busy) return;
    this.#busy = true;
    while (this.#queue.length > 0) {
      const ref = this.#queue.shift()!;
      const k = tmdbRefKey(ref);
      try {
        const url = await this.fetcher(ref);
        this.states.delete(k);
        this.states.set(k, url ? { status: "ok", url } : { status: "none" });
        this.#trim();
        this.#save();
      } catch {
        this.states.set(k, { status: "none" }); // repli monogramme pour la session ; non mémorisé
        this.#failed.add(k);
      }
    }
    this.#busy = false;
  }

  #trim(): void {
    while (this.states.size > this.max) this.states.delete(this.states.keys().next().value as string);
  }

  #save(): void {
    if (!this.storage) return;
    const obj: Record<string, string | null> = {};
    for (const [k, s] of this.states) {
      if (s.status === "loading" || this.#failed.has(k)) continue;
      obj[k] = s.status === "ok" ? s.url : null;
    }
    try {
      this.storage.setItem(POSTERS_STORAGE_KEY, JSON.stringify(obj));
    } catch {
      /* quota / indisponible : le cache reste en mémoire */
    }
  }
}

export const posters = new PosterStore();
