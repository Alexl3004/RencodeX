// syncSessions.svelte.ts — sessions de calage conservées quand la fenêtre est fermée (puis rouverte).
// Fermer la fenêtre ne perd plus rien : décalage, échelle, position, réglages d'affichage et champs du pied
// (langue, titre, drapeaux, destination) restent liés au couple (vidéo, résultat OpenSubtitles). La vidéo, elle, est
// libérée à la fermeture (fichier relâché) ; à la réouverture le proxy déjà généré est repris du cache disque.
// Les sessions vivent le temps de l'application (aucune persistance disque). Plafond : les plus anciennes sont closes.

import type { SaveOutputPath } from "./saveModel";
import { createSyncStore, type SyncStore } from "./syncStore.svelte";

export interface SyncForm {
  lang: string;
  forced: boolean;
  sdh: boolean;
  title: string;
  outputPath: SaveOutputPath;
  customDir: string;
}

export interface SyncSession {
  readonly key: string;
  readonly sync: SyncStore;
  /** Champs du pied de fenêtre (réactifs : liés par `bind:`). */
  readonly form: SyncForm;
  /** Position (ms réelles) au moment de la fermeture : la vidéo y reprend. `null` = première ouverture. */
  resumeMs: number | null;
}

export const MAX_SESSIONS = 8;

const sessions = new Map<string, SyncSession>();
/** Incrémenté à chaque création / suppression : rend `hasSession` réactif. */
let version = $state(0);

export const sessionKey = (videoPath: string, fileId: number | string): string => `${videoPath}\u0000${fileId}`;

/** Une session existe pour cette clé (ex. libellé « Reprendre le calage »). Réactif. */
export function hasSession(key: string): boolean {
  void version;
  return sessions.has(key);
}

/** Récupère la session (la plus récemment utilisée passe en fin de liste) ou la crée avec `initForm`. */
export function getSession(key: string, initForm: () => SyncForm): SyncSession {
  const existing = sessions.get(key);
  if (existing) {
    sessions.delete(key);
    sessions.set(key, existing);
    return existing;
  }
  const form = $state<SyncForm>(initForm());
  const created: SyncSession = { key, sync: createSyncStore(), form, resumeMs: null };
  sessions.set(key, created);
  while (sessions.size > MAX_SESSIONS) {
    const oldest = sessions.keys().next().value as string;
    dropSession(oldest);
  }
  version++;
  return created;
}

/** Abandonne une session (annulation explicite, ou sous-titre ajouté au fichier). */
export function dropSession(key: string): void {
  const s = sessions.get(key);
  if (!s) return;
  s.sync.close();
  sessions.delete(key);
  version++;
}

export function clearSyncSessions(): void {
  for (const k of [...sessions.keys()]) dropSession(k);
}
