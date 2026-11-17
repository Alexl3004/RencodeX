// openStudio.ts — « Ouvrir le Studio » depuis le menu du fichier, l'inspecteur ou ailleurs : un seul chemin.
// Choisit le calage à afficher (dernier ouvert dans l'onglet, sinon première piste, voir studioModel) et l'ouvre.

import type { AppFile } from "#lib/stores/types";
import { encoder } from "#lib/stores/encoder.svelte";
import { langName } from "#lib/stores/naming";
import { syncView } from "#lib/stores/app/syncView.svelte";
import { syncEntries } from "#lib/inspector/syncEntries";
import { defaultTab, requestForTab, type StudioTab } from "./studioModel";

/** Ouvre le Studio sur `tab` (par défaut : Sous-titres, sinon Audio, sinon Ajouter). `false` si l'onglet est vide. */
export function openStudio(file: Pick<AppFile, "path" | "streams" | "external_subs">, tab?: StudioTab): boolean {
  const entries = syncEntries(file, encoder.trackEdits[file.path], langName);
  const t = tab ?? defaultTab(entries);
  const r = requestForTab(file.path, t, entries, syncView.lastFor(file.path, t));
  if (!r) return false;
  syncView.open(r);
  return true;
}

/** Raison pour laquelle le Studio est indisponible pour ce fichier, `null` s'il peut s'ouvrir. */
export function studioUnavailableReason(f: Pick<AppFile, "status">, encoding: boolean): string | null {
  if (encoding) return "Indisponible pendant un encodage";
  if (f.status === "pending" || f.status === "analysing") return "Disponible après l'analyse";
  if (f.status !== "ready") return "Fichier en file, en cours ou terminé : modifications impossibles";
  return null;
}
