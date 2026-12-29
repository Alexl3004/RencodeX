// detectionActions.ts — actions de l'onglet « Détection » de l'inspecteur et du menu fichier.
//
// Fine couche sur le store : relance de la détection, association d'une œuvre validée, « Revenir à la détection », ouverture de la fiche TMDB.
// Aucune décision de type ici (voir `resolveDetection`) ; ces fonctions ne font que déclencher et journaliser.

import { encoder } from "#lib/stores/encoder.svelte";
import type { TmdbPreview } from "#lib/stores/files/remoteKind";

const TMDB_PREFIX = "https://www.themoviedb.org/";

/**
 * Relance la recherche distante (sans cache) de ces fichiers. Non bloquant : les verdicts arrivent plus tard
 * (`kind-lookup-result`) et mettent le badge à jour. Retourne `true` si une recherche est partie ; sinon le motif
 * lisible est écrit au journal.
 */
export async function refreshMetadata(paths: string[]): Promise<boolean> {
  const r = await encoder.refreshKinds(paths);
  if (r.error) {
    encoder.log(`Actualisation des métadonnées impossible : ${r.error}`, "warn");
    return false;
  }
  encoder.log(`Actualisation des métadonnées lancée (${r.sent} fichier${r.sent > 1 ? "s" : ""})`, "info");
  return true;
}

/** Résultat d'une association : `message` est affiché tel quel en cas d'échec. */
export interface IdentifyOutcome {
  ok: boolean;
  message: string;
}

/** « Choisir l'œuvre », après validation : range la fiche sur ces fichiers. */
export function confirmIdentification(paths: string[], preview: TmdbPreview): IdentifyOutcome {
  const r = encoder.applyTmdbIdentification(paths, preview);
  if (r.error) {
    encoder.log(`Association de l'œuvre impossible : ${r.error}`, "warn");
    return { ok: false, message: r.error };
  }
  const n = r.applied;
  const id = preview.remote.provider_id;
  const what = r.title ?? `#${id}`;
  encoder.log(`Œuvre validée : ${what}, TMDB #${id} (${n} fichier${n > 1 ? "s" : ""})`, "success");
  return { ok: true, message: `${what} · ${n} fichier${n > 1 ? "s" : ""}` };
}

/** Retire la correction manuelle (type ET animation) : la détection automatique reprend (mêmes actions que l'onglet Configuration). */
export function revertDetection(paths: string[]): void {
  encoder.setContentKind(paths, null);
  encoder.setAnimation(paths, null);
  encoder.log("Détection automatique du type rétablie", "success");
}

/** Ouvre une fiche TMDB dans le navigateur par défaut (`shell:allow-open`). Toute autre adresse est refusée. */
export async function openTmdbPage(url: string): Promise<boolean> {
  if (!url.startsWith(TMDB_PREFIX)) return false;
  try {
    const { open } = await import("@tauri-apps/plugin-shell");
    await open(url);
    return true;
  } catch (e) {
    encoder.log(`Impossible d'ouvrir la page TMDB : ${e}`, "warn");
    return false;
  }
}
