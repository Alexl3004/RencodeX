// renamingPreview.ts — noms d'aperçu (série / film) des fenêtres Nommage › Format, qualité et team et
// Nommage › Aperçu des noms générés.
// Source : le fichier sélectionné dans la liste (ses champs détectés : titre, source, provider…) ; sans sélection,
// un exemple neutre (« Film » 2024 / « Série » S01E01), jamais une œuvre réelle.
// Lire dans un `$derived` : `encoder.getDisplayName` lit les réglages réactifs.

import { encoder } from "#lib/stores/encoder.svelte";
import { inspector } from "#lib/stores/app/inspector.store.svelte";
import type { CleanedName } from "#lib/stores/types";

/** Exemple neutre quand aucun fichier n'est sélectionné. */
export const NEUTRAL_CLEANED: CleanedName = {
  title: "Titre",
  year: "",
  season_episode: "",
  resolution: "1080P",
  source: "BluRay",
  provider: "AMZN",
  audio_tags: "VOSTFR",
  suggested: "",
  edition: "",
  hdr: "",
};

/** Fichier sélectionné (fiche, sinon fichier ciblé par l'inspecteur dans la file) et analysé, sinon `null`. */
export function selectedFile() {
  const path = encoder.selectedDetailPath ?? inspector.focusedPath ?? inspector.targets[0] ?? null;
  if (!path) return null;
  const f = encoder.files.find((x) => x.path === path);
  return f?.cleaned ? f : null;
}

/** Libellé de l'origine de l'aperçu, pour l'afficher à côté des noms. */
export function previewSourceLabel(): string {
  const f = selectedFile();
  return f ? `Basé sur le fichier sélectionné : ${f.filename}` : "Exemple neutre : sélectionnez un fichier pour voir son nom.";
}

/**
 * Champs de l'aperçu : « série » force un S/E (celui du fichier, sinon S01E01, sans année) ;
 * « film » force une année (celle du fichier, sinon 2024, sans S/E). Le reste vient du fichier sélectionné.
 */
export function previewCleaned(mode: "series" | "movie", base: CleanedName): CleanedName {
  return mode === "movie"
    ? { ...base, season_episode: "", year: base.year || "2024", title: base.title || "Film" }
    : { ...base, year: "", season_episode: base.season_episode || "S01E01", title: base.title || "Série" };
}

export function previewName(mode: "series" | "movie" = "series"): string {
  const f = selectedFile();
  const base = f?.cleaned ?? { ...NEUTRAL_CLEANED, title: mode === "movie" ? "Film" : "Série" };
  return encoder.getDisplayName({
    cleaned: previewCleaned(mode, base),
    output_name: "VOSTFR AAC",
    path: "",
    filename: "",
    size_mb: 0,
    duration_secs: 0,
    fps: 0,
    audio_langs: [],
    sub_langs: [],
    streams: [],
    status: "ready",
    output_ext: ".mkv",
    sub_extract_status: "none",
    external_subs: [],
  });
}
