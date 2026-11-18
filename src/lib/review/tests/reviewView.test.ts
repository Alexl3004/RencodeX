import { describe, expect, it } from "vitest";
import { commonValue, tailPath, trackLines } from "../reviewView";

const t = (o: Partial<Parameters<typeof trackLines>[0]>) => ({ audioKept: 0, audioTotal: 0, subKept: 0, subTotal: 0, subExternal: 0, dropped: [], ...o });

describe("reviewView", () => {
  it("décrit les pistes en mots", () => {
    expect(trackLines(t({ audioKept: 1, audioTotal: 1, subKept: 0, subTotal: 1, dropped: ["sous-titres · eng · ass"] })))
      .toEqual({ kept: "1 audio · 0 sous-titre", dropped: "1 sous-titre retiré" });
    expect(trackLines(t({ audioKept: 1, audioTotal: 3, subKept: 2, subTotal: 2, subExternal: 1, dropped: ["audio · eng", "audio · fre"] })))
      .toEqual({ kept: "1 audio · 2 sous-titres · +1 externe", dropped: "2 audio retirés" });
    expect(trackLines(t({}))).toEqual({ kept: "aucune piste", dropped: null });
  });

  it("repère une valeur commune à tout le lot", () => {
    expect(commonValue(["a", "a"], (x) => x)).toBe("a");
    expect(commonValue(["a", "b"], (x) => x)).toBeNull();
    expect(commonValue(["a"], (x) => x)).toBeNull();
  });

  it("raccourcit un chemin par la fin", () => {
    expect(tailPath("D:\\Anime\\Anime\\Kannagi\\S01")).toBe("…\\Kannagi\\S01");
    expect(tailPath("D:\\Anime\\Encoder")).toBe("D:\\Anime\\Encoder");
  });
});
