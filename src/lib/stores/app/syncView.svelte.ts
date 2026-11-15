// syncView.svelte.ts — calage d'une piste affiché EN PLACE (zone centrale, à la place de la file et de l'inspecteur).
//
// Remplace les anciennes fenêtres flottantes de calage. Un seul calage affiché à la fois ; en ouvrir un autre remplace
// le précédent. Fermer (← File d'attente, Échap) ne perd rien : brouillon, position et réglages vivent dans les
// sessions existantes (`audioSyncSessions`, `syncSessions`), indépendantes de cet état d'affichage.
// Aucune règle métier ici : qui peut caler quoi reste décidé par les écrans qui ouvrent le calage.

import type { SubtitleSearchResult } from "#lib/subtitles/searchModel";

export type SyncRequest =
  /** Piste audio du fichier (index de flux source, même clé que `track_edits`). */
  | { kind: "audio"; path: string; streamIndex: number }
  /** Sous-titre interne du fichier. */
  | { kind: "subtitle"; path: string; streamIndex: number }
  /** Sous-titre externe déjà ajouté au fichier (.srt / .ass). */
  | { kind: "external"; path: string; externalPath: string }
  /** Sous-titre téléchargé (OpenSubtitles) ou choisi sur le disque, pas encore ajouté. */
  | { kind: "download"; path: string; result: SubtitleSearchResult | null; srtPath: string | null }
  /** Lecteur de l'inspecteur agrandi (même place que le calage). */
  | { kind: "player"; path: string };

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
    case "player":
      return `player:${r.path}`;
  }
}

class SyncViewStore {
  current = $state<SyncRequest | null>(null);

  open(r: SyncRequest) {
    this.current = r;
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
