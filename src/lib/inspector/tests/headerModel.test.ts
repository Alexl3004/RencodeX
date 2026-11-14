import { describe, expect, it } from "vitest";
import { HEADER_GHOST_TITLE, inspectorHeader, selectionTitle, type HeaderFile } from "../headerModel";

const f = (over: Partial<HeaderFile> = {}): HeaderFile => ({
  filename: "Film.mkv", kindLabel: "Film", sizeMb: 2048, durationSecs: 7384, ...over,
});

describe("inspectorHeader", () => {
  it("inspectorHeader", () => {
    // aucun fichier → fantôme avec invite, sans sous-ligne
    {
      expect(inspectorHeader([])).toEqual({ kind: "ghost", title: HEADER_GHOST_TITLE, subtitle: "" });
    }
    // mono : nom + « type · taille · durée »
    {
      expect(inspectorHeader([f()])).toEqual({
        kind: "single", title: "Film.mkv", subtitle: "Film · 2,00 Go · 2h 03m 04s",
      });
    }
    // mono : valeurs inconnues omises (fichier en analyse)
    {
      expect(inspectorHeader([f({ sizeMb: 0, durationSecs: 0 })]).subtitle).toBe("Film");
      expect(inspectorHeader([f({ durationSecs: 0 })]).subtitle).toBe("Film · 2,00 Go");
      expect(inspectorHeader([f({ kindLabel: "", sizeMb: NaN, durationSecs: 90 })]).subtitle).toBe("1m 30s");
    }
    // mono : préréglage ajouté en fin de sous-ligne, omis s'il est vide
    {
      expect(inspectorHeader([f({ presetLabel: "HEVC Standard" })]).subtitle).toBe("Film · 2,00 Go · 2h 03m 04s · Préréglage : HEVC Standard");
      expect(inspectorHeader([f({ presetLabel: "" })]).subtitle).toBe("Film · 2,00 Go · 2h 03m 04s");
    }
    // multi : le préréglage n'entre pas dans les totaux
    {
      const m = inspectorHeader([f({ presetLabel: "A" }), f({ presetLabel: "B", sizeMb: 1024, durationSecs: 3600 })]);
      expect(m.subtitle).toBe("3,00 Go · 3h 03m 04s");
    }
    // multi : « N fichiers sélectionnés » + totaux
    {
      const m = inspectorHeader([f(), f({ filename: "B.mkv", sizeMb: 1024, durationSecs: 3600 })]);
      expect(m).toEqual({ kind: "multi", title: "2 fichiers sélectionnés", subtitle: "3,00 Go · 3h 03m 04s" });
    }
    // multi : une taille ou durée inconnue n'annule pas le total
    {
      const m = inspectorHeader([f({ sizeMb: 100, durationSecs: 0 }), f({ sizeMb: NaN, durationSecs: 60 })]);
      expect(m.subtitle).toBe("100,0 Mo · 1m 00s");
    }
    // multi : totaux tous inconnus → sous-ligne vide
    {
      expect(inspectorHeader([f({ sizeMb: 0, durationSecs: 0 }), f({ sizeMb: 0, durationSecs: 0 })]).subtitle).toBe("");
    }
  });
});

describe("selectionTitle", () => {
  it("accords singulier / pluriel", () => {
    expect(selectionTitle(1)).toBe("1 fichier sélectionné");
    expect(selectionTitle(12)).toBe("12 fichiers sélectionnés");
  });
});
