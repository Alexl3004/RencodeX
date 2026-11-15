import { describe, it, expect } from "vitest";
import type { FileTrackEdits } from "../types";
import { fileEditParts, fileEditTitle } from "../encoding/fileEdits";

const none = { custom_chapters: undefined, external_subs: [] };
const edits = (n: number): FileTrackEdits => ({
  edits: Object.fromEntries(Array.from({ length: n }, (_, i) => [String(i + 1), { title: "x" }])),
  audio_order: [],
  sub_order: [],
});

describe("fileEditParts", () => {
  it("fileEditParts", () => {
    // fichier intact : aucune modification
    {
      expect(fileEditParts(none, {})).toEqual([]);
      expect(fileEditParts(none, { trackEdits: { edits: {}, audio_order: [], sub_order: [] } })).toEqual([]);
      expect(fileEditTitle([])).toBe("");
    }
    // liste chaque famille de modification
    {
      const parts = fileEditParts(
        { custom_chapters: [], external_subs: [{} as never, {} as never] },
        { langSelection: true, trackEdits: edits(2), streamOverrides: 1 },
      );
      expect(parts).toEqual([
        "sélection de langues",
        "2 pistes modifiées",
        "langues ou codecs forcés",
        "2 sous-titres externes",
        "chapitres édités",
      ]);
    }
    // accorde au singulier ; une liste de chapitres vide reste une édition
    {
      expect(fileEditParts(none, { trackEdits: edits(1) })).toEqual(["1 piste modifiée"]);
      expect(fileEditParts({ custom_chapters: [], external_subs: [{} as never] }, {})).toEqual([
        "1 sous-titre externe",
        "chapitres édités",
      ]);
    }
    // titre : préfixe + séparateurs
    {
      expect(fileEditTitle(["a", "b"])).toBe("Modifié à la main : a · b");
    }
  });
});
