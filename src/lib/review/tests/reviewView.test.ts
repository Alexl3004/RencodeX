import { describe, expect, it } from "vitest";
import { commonValue, droppedSubLangs, liveRow, mosaicPick, nameParts, settingsLine, sizeStory, tailPath, timeShare, trackLines, typedName } from "../reviewView";
import { formatGain } from "#lib/fileTable/outputEstimate";
import { formatSize } from "#lib/utils";

const t = (o: Partial<Parameters<typeof trackLines>[0]>) => ({ audioKept: 0, audioTotal: 0, subKept: 0, subTotal: 0, subExternal: 0, subImage: 0, dropped: [], ...o });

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
    expect(typedName('a/b\\c:"d"?*', ".mkv")).toBe("a-b-c - 'd'");
    expect(typedName("Fin...", ".mkv")).toBe("Fin");
    expect(typedName(" .mkv", ".mkv")).toBe("");
    expect(typedName("Dr. House", ".mkv")).toBe("Dr. House");
  });
});

describe("carte du lot et réglages repliés", () => {
  const set = (...k: string[]) => new Set(k);
  it("annonce la taille finale et le gain", () => {
    expect(sizeStory(1000, 500, set("encode"))).toEqual({
      big: `≈ ${formatSize(500)}`, aside: `au lieu de ${formatSize(1000)}`, line: `${formatGain(-50)} · ${formatSize(500)} de moins`, fill: 0.5,
    });
    expect(sizeStory(1000, 1100, set("encode"))).toMatchObject({ line: `${formatGain(10)} · ${formatSize(100)} de plus`, fill: 1 });
    expect(sizeStory(1000, 999, set("encode", "copy")).line).toBe("Taille à peu près identique");
  });
  it("n'invente pas de gain", () => {
    expect(sizeStory(1000, null, set("encode"))).toMatchObject({ big: formatSize(1000), fill: null });
    expect(sizeStory(1000, 1000, set("copy")).line).toContain("sans réencodage");
    expect(sizeStory(1000, 1000, set("lowGain")).line).toContain("gain faible");
    expect(sizeStory(0, 0, set())).toMatchObject({ big: "Taille inconnue", fill: null });
  });
  it("retire du temps la part des fichiers retirés, hors copie", () => {
    const x = (secs: number, copy: boolean, kept: boolean) => ({ secs, copy, kept });
    expect(timeShare([x(100, false, true), x(300, false, false), x(500, true, false)])).toBe(0.25);
    expect(timeShare([x(100, true, true)])).toBe(1);
  });
  it("résume les réglages", () => {
    expect(settingsLine({ action: "keep", verify: true, end: "Rien" })).toBe("Originaux conservés · Vérification activée · Rien à la fin");
    expect(settingsLine({ action: "", verify: false, end: "Arrêt du PC", outDir: "D:\\A\\B\\C\\D" }))
      .toBe("Originaux au cas par cas · Vérification désactivée · Arrêt du PC à la fin · Sortie : …\\C\\D");
  });
  it("montre une image par œuvre avant de compléter", () => {
    const id = (s: string) => s[0];
    expect(mosaicPick(["a1", "a2", "b1", "c1", "d1"], id)).toEqual(["a1", "b1", "c1"]);
    expect(mosaicPick(["a1", "a2", "b1"], id)).toEqual(["a1", "b1", "a2"]);
    expect(mosaicPick(["a1"], id)).toEqual(["a1"]);
  });
  it("garde l'épisode et l'extension à part", () => {
    expect(nameParts("Frieren S01E03 VOSTFR.mkv", "S01E03")).toEqual({ head: "Frieren ", tail: "S01E03 VOSTFR", ext: ".mkv" });
    expect(nameParts("Dune.mkv")).toEqual({ head: "Dune", tail: "", ext: ".mkv" });
  });
  it("nomme les langues des sous-titres retirés", () => {
    expect(droppedSubLangs(["audio · fre · aac", "sous-titres · eng · ass", "sous-titres · eng · srt", "sous-titres · langue inconnue · ass"], (l) => l.toUpperCase()))
      .toBe("ENG, langue inconnue");
  });
});
