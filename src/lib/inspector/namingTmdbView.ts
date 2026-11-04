// namingTmdbView.ts — logique pure du bloc « Titre TMDB » de l'onglet Nom de sortie (ex-Aperçu, ex-Nommage) de l'inspecteur.
//
// Dit, pour un fichier, d'où vient le titre du nom de sortie et pourquoi TMDB n'est éventuellement pas utilisé.
// Aucune dépendance Svelte / Tauri / store : `source` et `active` (détection distante activée + clé) arrivent en paramètres.

import type { AppFile, TitleSource } from "#lib/stores/types";
import { tmdbNamingOf } from "#lib/stores/tmdbNaming";

export type NamingSourceState = "file" | "disabled" | "used" | "unused";

export interface NamingSourceView {
  state: NamingSourceState;
  /** Titre retenu pour le nom (TMDB), `null` si le titre vient du fichier. */
  title: string | null;
  /** « #129 », `null` sans identifiant utilisable. */
  idLabel: string | null;
  /** Explication quand TMDB n'est pas (ou pas encore) utilisé, sinon `null`. */
  note: string | null;
}

export const NOTE_DISABLED = "Détection distante désactivée : le titre du fichier est conservé.";
export const NOTE_NO_ANSWER = "Pas encore de réponse TMDB pour ce fichier : titre du fichier conservé.";
export const NOTE_UNREACHABLE = "TMDB injoignable : titre du fichier conservé.";
export const NOTE_AMBIGUOUS = "Correspondance ambiguë ou introuvable : titre du fichier conservé.";
export const NOTE_CLOSE = "Correspondance proche seulement : choisissez « TMDB proche » pour l'accepter.";

export function namingSourceView(file: AppFile, source: TitleSource, active: boolean): NamingSourceView {
  if (source === "file") {
    const t = tmdbNamingOf(file.remote_kind, file.remote_state, source);
    return { state: "file", title: null, idLabel: t?.id ? `#${t.id}` : null, note: null };
  }
  if (!active) return { state: "disabled", title: null, idLabel: null, note: NOTE_DISABLED };
  const t = tmdbNamingOf(file.remote_kind, file.remote_state, source);
  if (t?.title) {
    return { state: "used", title: `${t.title}${t.year ? ` (${t.year})` : ""}`, idLabel: t.id ? `#${t.id}` : null, note: null };
  }
  let note = NOTE_NO_ANSWER;
  if (file.remote_state === "unreachable" && !file.remote_kind) note = NOTE_UNREACHABLE;
  else if (file.remote_kind?.confidence === "close") note = NOTE_CLOSE;
  else if (file.remote_kind) note = NOTE_AMBIGUOUS;
  return { state: "unused", title: null, idLabel: null, note };
}

/** Nombre de fichiers dont le titre vient de TMDB (sélection multiple). */
export function countTmdbTitles(files: readonly AppFile[], source: TitleSource, active: boolean): number {
  if (source === "file" || !active) return 0;
  return files.filter((f) => namingSourceView(f, source, active).state === "used").length;
}
