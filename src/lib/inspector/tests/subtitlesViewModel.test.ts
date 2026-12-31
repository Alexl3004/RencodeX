import { describe, it, expect } from "vitest";
import type { SearchTarget } from "#lib/subtitles/searchModel";
import { DISABLED_TEXT, INCOMPLETE_TEXT, QUOTA_NOTE, episodeText, searchLabel, subtitlesBlock, workText } from "../subtitlesViewModel";

const t = (id: number | null, season: number | null = 1, episode: number | null = 5, type: "tv" | "movie" = "tv"): SearchTarget =>
  ({ work: id === null ? null : { type, id, title: `Œuvre ${id}` }, season, episode });

describe("subtitlesBlock", () => {
  const input = { enabled: true, configured: true, quotaExhausted: false, resetIn: null };
  it("dit ce qui empêche de chercher ou de télécharger", () => {
    expect(subtitlesBlock(input)).toBeNull();
    expect(subtitlesBlock({ ...input, enabled: false, configured: false })).toEqual({ text: DISABLED_TEXT, settings: true });
    expect(subtitlesBlock({ ...input, configured: false })).toEqual({ text: INCOMPLETE_TEXT, settings: true });
    expect(subtitlesBlock({ ...input, quotaExhausted: true, resetIn: "dans 3 h" })).toEqual({ text: "Quota épuisé. Réinitialisation : dans 3 h.", settings: false });
  });
});

describe("cible affichée", () => {
  it("nomme l'œuvre, ou dit qu'il faut la choisir", () => {
    expect(workText([t(1), t(1, 1, 6)])).toBe("Œuvre 1");
    expect(workText([t(1), t(2)])).toBe("2 œuvres");
    expect(workText([t(1), t(null)])).toContain("non reconnues");
    expect(workText([t(null)])).toContain("Non reconnue");
  });
  it("donne l'épisode d'un seul fichier", () => {
    expect(episodeText([t(1)])).toBe("S01E05");
    expect(episodeText([t(1, null, 12)])).toBe("12, saison à indiquer");
    expect(episodeText([t(1, null, null)])).toBe("À indiquer");
    expect(episodeText([t(null, null, null)])).toBe("");
    expect(episodeText([t(1, null, null, "movie")])).toBe("");
    expect(episodeText([t(1), t(1)])).toBe("");
  });
  it("compte les fichiers, et rappelle le coût", () => {
    expect(searchLabel(1)).toBe("Rechercher…");
    expect(searchLabel(3)).toBe("Rechercher… (3)");
    expect(QUOTA_NOTE).toContain("1 unité de quota");
  });
});
