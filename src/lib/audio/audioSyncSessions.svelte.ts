// audioSyncSessions.svelte.ts — brouillon de calage audio conservé quand la fenêtre est fermée (puis rouverte).
// Même esprit que `syncSessions` des sous-titres : fermer ne perd rien ; « Appliquer » ou « Annuler » supprime la session.
// Vit le temps de l'application (aucune persistance disque).

import type { EditSnapshot } from "#lib/subtitles/cueEdits";

export interface AudioSyncSession {
  readonly key: string;
  /** Décalage en cours d'édition (ms), pas encore écrit dans les corrections du fichier. */
  delayMs: number;
  /** Position (ms réelles) à la fermeture : la vidéo y reprend. `null` = première ouverture. */
  resumeMs: number | null;
}

export const MAX_AUDIO_SESSIONS = 8;

const sessions = new Map<string, AudioSyncSession>();
/**
 * Brouillons d'édition des répliques d'un sous-titre (calage d'un sous-titre du fichier), par clé de session.
 * Hors de l'état réactif : de grosses pistes n'ont pas à être observées, et le store compare les pistes par identité.
 */
const subtitleEdits = new Map<string, EditSnapshot>();

export function getSubtitleEdits(key: string): EditSnapshot | null {
  return subtitleEdits.get(key) ?? null;
}
export function setSubtitleEdits(key: string, snapshot: EditSnapshot | null): void {
  if (snapshot) subtitleEdits.set(key, snapshot);
  else subtitleEdits.delete(key);
}
let version = $state(0);

export const audioSessionKey = (videoPath: string, streamIndex: number): string => `${videoPath}\u0000audio:${streamIndex}`;
/** Clé du brouillon de calage d'un sous-titre interne (même magasin : un brouillon = un décalage + une position). */
export const externalSubDelaySessionKey = (videoPath: string, subPath: string): string => `${videoPath}\u0000extsub:${subPath}`;
export const subtitleDelaySessionKey = (videoPath: string, streamIndex: number): string => `${videoPath}\u0000sub:${streamIndex}`;

/** Une session existe pour cette clé. Réactif. */
export function hasAudioSession(key: string): boolean {
  void version;
  return sessions.has(key);
}

/** Renvoie la session de la clé, ou la crée avec `initialDelayMs`. */
export function getAudioSession(key: string, initialDelayMs: number): AudioSyncSession {
  const found = sessions.get(key);
  if (found) return found;
  const created = $state<AudioSyncSession>({ key, delayMs: initialDelayMs, resumeMs: null });
  sessions.set(key, created);
  if (sessions.size > MAX_AUDIO_SESSIONS) {
    const oldest = sessions.keys().next().value;
    if (oldest !== undefined) { sessions.delete(oldest); subtitleEdits.delete(oldest); }
  }
  version++;
  return created;
}

export function dropAudioSession(key: string): void {
  subtitleEdits.delete(key);
  if (sessions.delete(key)) version++;
}

export function clearAudioSessions(): void {
  sessions.clear();
  subtitleEdits.clear();
  version++;
}
