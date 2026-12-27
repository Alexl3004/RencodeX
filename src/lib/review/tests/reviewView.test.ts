import { describe, expect, it } from "vitest";
import { commonValue, liveRow, tailPath, trackLines, typedName } from "../reviewView";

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

describe("liveRow", () => {
  const lib = (to: string) => ({ key: "k", name: "a.mkv", from: "D:\\out", to, state: "ready" as const, note: "", checked: true, selectable: true });
  const row = { key: "k", outputName: "a.mkv", outputDir: "D:\\out", detail: "x", library: lib("D:\\B"), preset: null } as any;
  const live = { key: "1", detail: "y", outputName: "b.mp4", outputDir: "E:\\o", libraryDir: null, preset: null };

  it("suit les réglages actuels et le rangement recalculé", () => {
    expect(liveRow(row, undefined, undefined)).toEqual(row);
    expect(liveRow(row, live, undefined)).toMatchObject({ outputName: "b.mp4", outputDir: "E:\\o", detail: "y", library: { to: "D:\\B" } });
    expect(liveRow(row, live, new Map([["k", lib("D:\\C")]])).library?.to).toBe("D:\\C");
    expect(liveRow(row, live, new Map()).library).toBeNull();
  });
  it("montre aussitôt un dossier de bibliothèque imposé", () => {
    expect(liveRow({ ...row, library: null }, { ...live, libraryDir: "F:\\P" }, new Map()).library).toMatchObject({ to: "F:\\P", state: "ready", selectable: true });
  });
});

describe("typedName", () => {
  it("retire l'extension, les sauts de ligne et les caractères interdits", () => {
    expect(typedName("  Dune\r\n2021.MKV ", ".mkv")).toBe("Dune 2021");
    expect(typedName('a/b\\c:"d"?*', ".mkv")).toBe("abcd");
    expect(typedName("Fin...", ".mkv")).toBe("Fin");
    expect(typedName(" .mkv", ".mkv")).toBe("");
    expect(typedName("Dr. House", ".mkv")).toBe("Dr. House");
  });
});
