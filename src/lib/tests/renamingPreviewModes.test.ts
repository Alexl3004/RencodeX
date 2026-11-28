import { describe, it, expect } from "vitest";
import { PREVIEW_MODES, previewCleaned, previewKindOf, NEUTRAL_CLEANED } from "../renamingPreview";

// Bandeau d'aperçu du Nommage : cinq types d'exemple ; chacun force un gabarit (les types d'animation
// reprennent Film / Série, faute de gabarit propre), le S/E et l'année.

describe("types d'exemple du bandeau d'aperçu", () => {
  it("propose les cinq types, dans l'ordre", () => {
    expect(PREVIEW_MODES.map((m) => m.label)).toEqual(["Série", "Film", "Animé", "Film d'animation", "Série d'animation"]);
  });

  it("chaque type force son gabarit", () => {
    expect(previewKindOf("series")).toBe("series");
    expect(previewKindOf("movie")).toBe("movie");
    expect(previewKindOf("anime")).toBe("anime");
    expect(previewKindOf("animation_movie")).toBe("movie");
    expect(previewKindOf("animation_series")).toBe("series");
  });

  it("types « film » : une année, pas de S/E ; les autres : un S/E, pas d'année", () => {
    const base = { ...NEUTRAL_CLEANED, title: "Bluey", season_episode: "S01E12", year: "2018" };
    for (const m of ["movie", "animation_movie"] as const) {
      expect(previewCleaned(m, base)).toMatchObject({ season_episode: "", year: "2018", title: "Bluey" });
    }
    for (const m of ["series", "anime", "animation_series"] as const) {
      expect(previewCleaned(m, base)).toMatchObject({ season_episode: "S01E12", year: "", title: "Bluey" });
    }
  });

  it("valeurs par défaut de l'exemple neutre", () => {
    expect(previewCleaned("animation_movie", { ...NEUTRAL_CLEANED, title: "" })).toMatchObject({ year: "2024", title: "Film d'animation" });
    expect(previewCleaned("anime", { ...NEUTRAL_CLEANED, title: "" })).toMatchObject({ season_episode: "S01E01", title: "Animé" });
  });
});
