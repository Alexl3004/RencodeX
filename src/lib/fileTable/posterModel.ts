// posterModel.ts — référence TMDB d'une œuvre, pour son affiche (direction Studio). Logique pure.
// Une œuvre (groupe de la file, ou série de la colonne de vues) n'a d'affiche que si la DÉTECTION l'a déjà identifiée :
// au moins un de ses fichiers porte un verdict TMDB (`remote_kind`) avec un identifiant et un type série / film.
// Plusieurs identifiants (détection hésitante) : le plus fréquent l'emporte, à égalité le premier rencontré.

import type { AppFile, RemoteMediaType } from "#lib/stores/types";

export interface TmdbRef {
  id: number;
  mediaType: RemoteMediaType;
}

/** Clé de cache d'une référence : « tv:82728 ». */
export const tmdbRefKey = (r: TmdbRef) => `${r.mediaType}:${r.id}`;

export function workTmdbRef(files: readonly Pick<AppFile, "remote_kind">[]): TmdbRef | null {
  const counts = new Map<string, { ref: TmdbRef; n: number }>();
  for (const f of files) {
    const r = f.remote_kind;
    if (!r || r.provider !== "tmdb" || r.provider_id === null || r.media_type === null) continue;
    const ref = { id: r.provider_id, mediaType: r.media_type };
    const k = tmdbRefKey(ref);
    const c = counts.get(k);
    if (c) c.n++;
    else counts.set(k, { ref, n: 1 });
  }
  let best: { ref: TmdbRef; n: number } | null = null;
  for (const c of counts.values()) if (!best || c.n > best.n) best = c;
  return best?.ref ?? null;
}
