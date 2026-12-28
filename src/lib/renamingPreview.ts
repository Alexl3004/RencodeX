// renamingPreview.ts — nom d'aperçu du bandeau commun aux fenêtres du Nommage (NamingPreviewBar).
// Source : le fichier sélectionné dans la liste, calculé comme dans la file (préréglage, pistes, tags de langue) ;
// sans sélection, un exemple neutre (« Film » 2024 / « Série » S01E01…), jamais une œuvre réelle.
// Lire dans un `$derived` : `encoder.getDisplayName` lit les réglages réactifs.

import { encoder } from "#lib/stores/encoder.svelte";
import { inspector } from "#lib/stores/app/inspector.store.svelte";
import type { CleanedName, MediaKind } from "#lib/stores/types";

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

/** Type d'exemple du bandeau d'aperçu : les trois gabarits + les deux types d'animation (qui utilisent Film / Série). */
export type PreviewMode = "series" | "movie" | "anime" | "animation_movie" | "animation_series";

export const PREVIEW_MODES: readonly { id: PreviewMode; label: string }[] = [
  { id: "series", label: "Série" },
  { id: "movie", label: "Film" },
  { id: "anime", label: "Animé" },
  { id: "animation_movie", label: "Film d'animation" },
  { id: "animation_series", label: "Série d'animation" },
];

/** Gabarit utilisé par un type d'exemple : il n'y a pas de gabarit propre aux films / séries d'animation. */
export function previewKindOf(mode: PreviewMode): MediaKind {
  if (mode === "movie" || mode === "animation_movie") return "movie";
  return mode === "anime" ? "anime" : "series";
}

/** Titre de l'exemple neutre (sans fichier sélectionné). */
const NEUTRAL_TITLES: Record<PreviewMode, string> = {
  series: "Série", movie: "Film", anime: "Animé", animation_movie: "Film d'animation", animation_series: "Série d'animation",
};

/**
 * Champs de l'aperçu : un type « film » force une année (celle du fichier, sinon 2024, sans S/E) ; les autres forcent
 * un S/E (celui du fichier, sinon S01E01, sans année). Le reste vient du fichier sélectionné.
 */
export function previewCleaned(mode: PreviewMode, base: CleanedName): CleanedName {
  const title = base.title || NEUTRAL_TITLES[mode];
  return previewKindOf(mode) === "movie"
    ? { ...base, season_episode: "", year: base.year || "2024", title }
    : { ...base, year: "", season_episode: base.season_episode || "S01E01", title };
}

/**
 * Nom d'aperçu. Avec un fichier sélectionné, il est calculé sur ce fichier réel (son préréglage, ses pistes et ses
 * tags de langue) ; le type d'exemple force le gabarit, le S/E et l'année (un fichier détecté animé montre bien le
 * gabarit Série sous « Série »). `mode` à `null` : exactement le nom que montre la file.
 */
export function previewName(mode: PreviewMode | null = "series"): string {
  const f = selectedFile();
  if (f?.cleaned) {
    return encoder.getDisplayName(mode
      ? { ...f, cleaned: previewCleaned(mode, f.cleaned), content_kind_override: previewKindOf(mode) }
      : f);
  }
  const m = mode ?? "series";
  return encoder.getDisplayName({
    cleaned: previewCleaned(m, { ...NEUTRAL_CLEANED, title: NEUTRAL_TITLES[m] }),
    content_kind_override: previewKindOf(m),
    output_name: "VOSTFR AAC",
    path: "",
    filename: "Nom d'origine.mkv",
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
