// detectionActions.ts — actions du bloc « Détection » (Inspector › Infos) et du menu fichier.
//
// Fine couche sur le store : « Actualiser les métadonnées », « Revenir à la détection », ouverture de la fiche TMDB.
// Aucune décision de type ici (voir `resolveDetection`) ; ces fonctions ne font que déclencher et journaliser.

import { encoder } from "#lib/stores/encoder.svelte";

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

/**
 * Détection forcée : interroge TMDB pour ces fichiers seulement, MÊME si la détection automatique est désactivée
 * (la clé API reste nécessaire). Le verdict est rangé sur les fichiers comme une actualisation ; rien d'autre ne change.
 */
export async function detectNow(paths: string[]): Promise<boolean> {
  const r = await encoder.refreshKinds(paths, { force: true });
  if (r.error) {
    encoder.log(`Détection forcée impossible : ${r.error}`, "warn");
    return false;
  }
  encoder.log(`Détection forcée lancée (${r.sent} fichier${r.sent > 1 ? "s" : ""}) — détection automatique inchangée`, "info");
  return true;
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
