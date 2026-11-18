// studioModel.ts — le Studio : un seul écran par fichier pour caler l'audio, caler les sous-titres, couper
// des passages et ajouter des pistes.
//
// Logique pure (aucun store) : quel onglet montre un calage demandé, et quel calage ouvrir quand on choisit un onglet.
// Les calages eux-mêmes (AudioSyncView, SubtitleDelayView, SubtitleSyncView) et leurs règles d'enregistrement ne
// changent pas : le Studio ne fait que les réunir derrière des onglets.

import type { SyncRequest } from "#lib/stores/app/syncView.svelte";
import type { SyncEntry } from "#lib/inspector/syncEntries";

export type StudioTab = "audio" | "subtitle" | "chapters" | "cut" | "add";

export const STUDIO_TABS: readonly { id: StudioTab; label: string }[] = [
  { id: "audio", label: "Audio" },
  { id: "subtitle", label: "Sous-titres" },
  { id: "chapters", label: "Chapitres" },
  { id: "cut", label: "Couper" },
  { id: "add", label: "Ajouter" },
];

/** Onglet qui montre ce calage ; `null` = hors Studio (lecteur agrandi). */
export function studioTabOf(r: SyncRequest): StudioTab | null {
  switch (r.kind) {
    case "audio":
      return "audio";
    case "subtitle":
    case "external":
      return "subtitle";
    case "download":
    case "add":
      return "add";
    case "cut":
      return "cut";
    case "chapters":
      return "chapters";
    case "player":
      return null;
  }
}

/** Pistes de l'onglet (Audio : pistes audio ; Sous-titres : internes puis externes ; Couper, Ajouter : aucune). */
export function tabEntries(entries: readonly SyncEntry[], tab: StudioTab): SyncEntry[] {
  if (tab === "add" || tab === "cut" || tab === "chapters") return [];
  return entries.filter((e) => e.kind === (tab === "audio" ? "audio" : "subtitle"));
}

/** Onglet lié à des pistes (Audio, Sous-titres) : grisé quand le fichier n'en a aucune. */
export function tabNeedsTracks(tab: StudioTab): boolean {
  return tab === "audio" || tab === "subtitle";
}

/** Clé d'un calage dans la liste des pistes (même clé que `syncEntries`), `null` hors liste. */
export function entryKeyOf(r: SyncRequest): string | null {
  if (r.kind === "audio" || r.kind === "subtitle") return `${r.kind}:${r.streamIndex}`;
  if (r.kind === "external") return `external:${r.externalPath}`;
  return null;
}

/**
 * Calage à ouvrir pour un onglet : le dernier ouvert dans cet onglet s'il existe encore, sinon sa première piste ;
 * l'onglet Ajouter ouvre la recherche. `null` : onglet vide (aucune piste de ce type).
 */
export function requestForTab(
  path: string,
  tab: StudioTab,
  entries: readonly SyncEntry[],
  last: SyncRequest | null = null,
): SyncRequest | null {
  if (tab === "add") return last && last.kind === "download" ? last : { kind: "add", path };
  if (tab === "cut") return { kind: "cut", path };
  if (tab === "chapters") return { kind: "chapters", path };
  const list = tabEntries(entries, tab);
  const lastKey = last ? entryKeyOf(last) : null;
  const kept = lastKey ? list.find((e) => e.key === lastKey) : undefined;
  return (kept ?? list[0])?.request ?? null;
}

/** Onglet ouvert par « Ouvrir le Studio » sans précision : Sous-titres s'il y en a, sinon Audio, sinon Ajouter. */
export function defaultTab(entries: readonly SyncEntry[]): StudioTab {
  if (entries.some((e) => e.kind === "subtitle")) return "subtitle";
  if (entries.some((e) => e.kind === "audio")) return "audio";
  return "add";
}
