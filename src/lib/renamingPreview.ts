// renamingPreview.ts — nom d'aperçu du bandeau commun aux fenêtres du Nommage (NamingPreviewBar).
// Source : le fichier sélectionné dans la liste, calculé comme dans la file (préréglage, pistes, tags de langue) ;
// sans sélection, un exemple neutre (« Film » 2024 / « Série » S01E01), jamais une œuvre réelle.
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

/**
 * Nom d'aperçu. Avec un fichier sélectionné, il est calculé sur ce fichier réel (son préréglage, ses pistes et ses
 * tags de langue) ; le S/E et l'année suivent le type d'exemple, ou restent ceux du fichier si `mode` est `null`
 * (c'est alors exactement le nom que montre la file).
 */
export function previewName(mode: "series" | "movie" | null = "series"): string {
  const f = selectedFile();
  if (f?.cleaned) return encoder.getDisplayName(mode ? { ...f, cleaned: previewCleaned(mode, f.cleaned) } : f);
  const base = { ...NEUTRAL_CLEANED, title: mode === "movie" ? "Film" : "Série" };
  return encoder.getDisplayName({
    cleaned: previewCleaned(mode ?? "series", base),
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

/** Extension de l'aperçu : celle du fichier sélectionné, sinon `.mkv`. */
export function previewExt(): string {
  return selectedFile()?.output_ext || ".mkv";
}
