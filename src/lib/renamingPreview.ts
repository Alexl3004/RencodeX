// renamingPreview.ts — noms d'exemple (série / film) utilisés par les fenêtres Nommage › Format, qualité et team et
// Nommage › Aperçu des noms générés. Déplacé tel quel de l'ancienne page `RenamingSettings.svelte` (coquille supprimée au 2/3).
// Lire dans un `$derived` : `encoder.getDisplayName` lit les réglages réactifs.

import { encoder } from "#lib/stores/encoder.svelte";

export function previewName(mode: "series" | "movie" = "series"): string {
  if (mode === "movie") {
    return encoder.getDisplayName({
      cleaned: {
        title: "Inception",
        year: "2010",
        season_episode: "",
        resolution: "1080P",
        source: "BluRay",
        provider: "AMZN",
        audio_tags: "VOSTFR",
        suggested: "",
        edition: "",
        hdr: "",
      },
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
  return encoder.getDisplayName({
    cleaned: {
      title: "Jujutsu Kaisen",
      year: "",
      season_episode: "S03E01",
      resolution: "1080P",
      source: "BluRay",
      provider: "NF",
      audio_tags: "VOSTFR",
      suggested: "",
      edition: "",
      hdr: "",
    },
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
