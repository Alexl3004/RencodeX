// syncView.svelte.ts — calage d'une piste affiché EN PLACE (zone centrale, à la place de la file et de l'inspecteur).
//
// Remplace les anciennes fenêtres flottantes de calage. Un seul calage affiché à la fois ; en ouvrir un autre remplace
// le précédent. Fermer (← File d'attente, Échap) ne perd rien : brouillon, position et réglages vivent dans les
// sessions existantes (`audioSyncSessions`, `syncSessions`), indépendantes de cet état d'affichage.
// Aucune règle métier ici : qui peut caler quoi reste décidé par les écrans qui ouvrent le calage.

import type { SubtitleSearchResult } from "#lib/subtitles/searchModel";
import { studioTabOf, type StudioTab } from "#lib/sync/studioModel";

export type SyncRequest =
  /** Piste audio du fichier (index de flux source, même clé que `track_edits`). */
  | { kind: "audio"; path: string; streamIndex: number }
  /** Sous-titre interne du fichier. */
  | { kind: "subtitle"; path: string; streamIndex: number }
  /** Sous-titre externe déjà ajouté au fichier (.srt / .ass). */
  | { kind: "external"; path: string; externalPath: string }
  /** Sous-titre téléchargé (OpenSubtitles) ou choisi sur le disque, pas encore ajouté. */
  | { kind: "download"; path: string; result: SubtitleSearchResult | null; srtPath: string | null }
  /** Studio, onglet Ajouter : recherche OpenSubtitles et sous-titre local, avant l'aperçu calé (`download`). */
  | { kind: "add"; path: string }
  /** Studio, onglet Couper : passages à retirer de la vidéo. */
  | { kind: "cut"; path: string }
  /** Studio, onglet Chapitres : voir et éditer les chapitres sur l'image. */
  | { kind: "chapters"; path: string }
  /** Lecteur de l'inspecteur agrandi (même place que le calage). */
  /** `sample` : lecteur de l'essai d'encodage, ouvert sur l'extrait, indépendant de l'aperçu (qui reste en place). */
  | { kind: "player"; path: string; sample?: boolean };

/** Clé d'affichage : même clé = même calage (le composant n'est pas recréé). */
export function syncRequestKey(r: SyncRequest): string {
  switch (r.kind) {
    case "audio":
    case "subtitle":
      return `${r.kind}:${r.path}:${r.streamIndex}`;
    case "external":
      return `external:${r.path}:${r.externalPath}`;
    case "download":
      return `download:${r.path}:${r.result ? r.result.file_id : `local:${r.srtPath ?? ""}`}`;
    case "add":
      return `add:${r.path}`;
    case "cut":
      return `cut:${r.path}`;
    case "chapters":
      return `chapters:${r.path}`;
    case "player":
      return `player:${r.path}${r.sample ? ":essai" : ""}`;
  }
}

class SyncViewStore {
  current = $state<SyncRequest | null>(null);
  /** Dernier calage ouvert par fichier et par onglet du Studio (`chemin|onglet`) : revenir à un onglet le retrouve. */
  #last = new Map<string, SyncRequest>();

  open(r: SyncRequest) {
    this.current = r;
    const tab = studioTabOf(r);
    if (tab) this.#last.set(`${r.path}|${tab}`, r);
  }

  /** Dernier calage ouvert dans cet onglet pour ce fichier (`null` si aucun). */
  lastFor(path: string, tab: StudioTab): SyncRequest | null {
    return this.#last.get(`${path}|${tab}`) ?? null;
  }

  close() {
    this.current = null;
  }

  /** Le calage affiché concerne-t-il ce fichier ? */
  isFor(path: string): boolean {
    return this.current?.path === path;
  }
}

export const syncView = new SyncViewStore();
