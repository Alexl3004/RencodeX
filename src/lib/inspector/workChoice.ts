// workChoice.ts — choix de l'œuvre TMDB par l'utilisateur : ce qu'il y a à choisir, et comment décrire une fiche.
// Pur : aucune dépendance Svelte / Tauri. L'état de la fenêtre est dans workChooser.svelte.ts.

import type { AppFile, RemoteKindResult } from "#lib/stores/types";
import { normalizeTitle } from "#lib/stores/files/animationTitles";
import { lookupTitleOf } from "#lib/stores/files/remoteLookup";
import type { TmdbPreview } from "#lib/stores/files/remoteKind";
import { voAdjective } from "./inspectorSummary";

/** Une œuvre à choisir, et les fichiers qui la recevront. */
export interface WorkToChoose {
  paths: string[];
  /** Nom du premier fichier, pour situer le choix. */
  filename: string;
  /** Titre lu, proposé à la recherche. */
  query: string;
  year: number | null;
  /** Faux : aucun titre lu, `query` vient du nom du fichier. Rien n'est alors cherché sans action de l'utilisateur. */
  readable: boolean;
  /** Fiche déjà associée (voir `workKey`). */
  current: string | null;
}

/** Une fiche TMDB n'est unique que par son type et son identifiant. */
export const workKey = (r: Pick<RemoteKindResult, "media_type" | "provider_id">): string | null =>
  r.media_type && r.provider_id ? `${r.media_type}:${r.provider_id}` : null;

/** Fiche retenue pour un fichier : exacte ou proche. */
export const currentWork = (f: Pick<AppFile, "remote_kind">): string | null =>
  f.remote_kind && (f.remote_kind.confidence === "exact" || f.remote_kind.confidence === "close") ? workKey(f.remote_kind) : null;

/** Regroupe les fichiers par titre et année lus : une question par œuvre, pas par épisode. */
export function worksToChoose(files: readonly AppFile[]): WorkToChoose[] {
  const works = new Map<string, WorkToChoose>();
  for (const f of files) {
    const title = lookupTitleOf(f);
    const year = Number(/\d{4}/.exec(f.cleaned?.year ?? "")?.[0]) || null;
    const key = title ? `${normalizeTitle(title)}|${year ?? ""}` : `path|${f.path}`;
    const known = works.get(key);
    if (known) {
      known.paths.push(f.path);
      // Épisodes associés à des fiches différentes : aucune n'est « la » fiche actuelle.
      if (known.current !== currentWork(f)) known.current = null;
      continue;
    }
    const query = title ?? f.filename.replace(/\.[^.]+$/, "").replace(/[._]+/g, " ").trim();
    works.set(key, { paths: [f.path], filename: f.filename, query, year, readable: title !== null, current: currentWork(f) });
  }
  return [...works.values()];
}

function kindOf({ media_type, is_animation, original_language }: RemoteKindResult): string {
  if (media_type === "movie") return is_animation ? "Film d'animation" : "Film";
  if (!is_animation) return "Série";
  return original_language === "ja" ? "Animé" : "Série d'animation";
}

/** « Animé, 2009, VO japonaise ». */
export const workFacts = ({ remote: r }: Pick<TmdbPreview, "remote">): string =>
  [kindOf(r), r.year ?? "date inconnue", r.original_language ? `VO ${voAdjective(r.original_language)}` : ""].filter(Boolean).join(", ");

/** « 5 saisons, 64 épisodes » ; vide pour un film ou une fiche pas encore complète. */
export const workLength = ({ seasons, episodes }: TmdbPreview): string =>
  [seasons && `${seasons} saison${seasons > 1 ? "s" : ""}`, episodes && `${episodes} épisode${episodes > 1 ? "s" : ""}`].filter(Boolean).join(", ");

export const filesLabel = (n: number): string => (n > 1 ? `${n} fichiers` : "ce fichier");

/** Entrée du menu fichier et boutons de l'inspecteur : « … » car rien n'est appliqué avant validation. */
export const chooseLabel = (n: number): string => (n > 1 ? `Choisir l'œuvre… (${n})` : "Choisir l'œuvre…");
