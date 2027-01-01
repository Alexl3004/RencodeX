import { describe, expect, it } from "vitest";
import { episodeMark, tileTitle } from "#lib/fileTable/middleTrim";

const ep = "Mushishi S01E02 VF 1080P H265.mkv";

describe("tileTitle", () => {
  it("met l'épisode en tête quand l'œuvre est dans l'en-tête du groupe", () => {
    expect(tileTitle(ep, "S01E02", true, "La lueur des paupières")).toEqual({ head: "S01E02", sub: "La lueur des paupières" });
    expect(tileTitle(ep, "S01E02", true)).toEqual({ head: "S01E02", sub: "VF 1080P H265" });
  });
  it("garde le titre de l'œuvre hors groupe", () => {
    expect(tileTitle(ep, "S01E02", false).head).toBe("Mushishi · S01E02");
  });
  it("coupe un film après son année", () => {
    expect(tileTitle("Arrival (2016) VO 720P.mkv", null, true)).toEqual({ head: "Arrival (2016)", sub: "VO 720P" });
  });
  it("garde le nom entier sans repère, ou si le nom ne contient pas l'épisode", () => {
    expect(tileTitle("vacances.mp4", "", true)).toEqual({ head: "vacances", sub: "" });
    expect(tileTitle("2012.mkv", null, true).head).toBe("2012");
    expect(tileTitle("perso.mkv", "S01E01", true).head).toBe("perso");
  });
  it("donne un repère court pour l'image absente", () => {
    expect(episodeMark("S01E02")).toBe("E02");
    expect(episodeMark(undefined)).toBe("");
  });
});
