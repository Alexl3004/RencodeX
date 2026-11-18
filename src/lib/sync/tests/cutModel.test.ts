import { describe, expect, it } from "vitest";
import { addCut, cutAt, cutChapters, describeLength, mapMs, normalizeCuts, removeCutAt, removedMs, setCutAt } from "../cutModel";

const c = (s: number, e: number) => ({ start_ms: s, end_ms: e });

describe("cutModel", () => {
  it("normalise : tri, fusion, bornes, passages trop courts ignorés", () => {
    expect(normalizeCuts([c(5000, 6000), c(1000, 2000), c(1500, 3000), c(-50, 20), c(9000, 9050)], 5500)).toEqual([c(1000, 3000), c(5000, 5500)]);
    expect(removedMs([c(0, 1000), c(500, 2000)])).toBe(2000);
  });

  it("recale un instant sur la sortie coupée", () => {
    const n = [c(10_000, 20_000), c(30_000, 35_000)];
    expect(mapMs(5_000, n)).toBe(5_000);
    expect(mapMs(15_000, n)).toBe(10_000);
    expect(mapMs(40_000, n)).toBe(25_000);
    expect(cutAt(n, 30_000)).toEqual(c(30_000, 35_000));
    expect(cutAt(n, 35_000)).toBeNull();
  });

  it("ajoute, règle et retire des passages", () => {
    let cuts = addCut([], 20_000, 10_000);
    expect(cuts).toEqual([c(10_000, 20_000)]);
    cuts = addCut(cuts, 18_000, 25_000);
    expect(cuts).toEqual([c(10_000, 25_000)]);
    cuts = setCutAt(cuts, 0, c(12_000, 25_000));
    expect(cuts).toEqual([c(12_000, 25_000)]);
    expect(removeCutAt(cuts, 0)).toEqual([]);
  });

  it("recale les chapitres et retire ceux qui disparaissent", () => {
    const chapters = [
      { start_secs: 0, end_secs: 90, title: "Générique" },
      { start_secs: 90, end_secs: 600, title: "Partie A" },
      { start_secs: 600, end_secs: 1440, title: "Partie B" },
    ];
    expect(cutChapters(chapters, [c(0, 90_000)], 1440)).toEqual([
      { start_secs: 0, end_secs: 510, title: "Partie A" },
      { start_secs: 510, end_secs: 1350, title: "Partie B" },
    ]);
    expect(cutChapters([], [c(0, 1000)], 10)).toBeNull();
  });

  it("décrit une durée", () => {
    expect(describeLength(12_500)).toBe("12,5 s");
    expect(describeLength(90_000)).toBe("1 min 30 s");
    expect(describeLength(120_000)).toBe("2 min");
    expect(describeLength(3_720_000)).toBe("1 h 02 min");
  });
});

describe("cutModel : navigation et chapitres", () => {
  const cuts = [c(10_000, 20_000), c(30_000, 40_000)];
  it("trouve le passage proche, le suivant et le précédent", async () => {
    const { cutIndexNear, neighborCut } = await import("../cutModel");
    expect(cutIndexNear(cuts, 20_000)).toBe(0);
    expect(cutIndexNear(cuts, 25_000)).toBeNull();
    expect(neighborCut(cuts, 0, 1)).toBe(0);
    expect(neighborCut(cuts, 10_000, 1)).toBe(1);
    expect(neighborCut(cuts, 40_000, 1)).toBeNull();
    expect(neighborCut(cuts, 30_000, -1)).toBe(0);
    expect(neighborCut(cuts, 10_200, -1)).toBeNull();
  });
  it("sait si un chapitre est déjà retiré et lequel contient un instant", async () => {
    const { isRemoved, chapterAt } = await import("../cutModel");
    expect(isRemoved(cuts, 10_000, 20_000)).toBe(true);
    expect(isRemoved(cuts, 9_000, 20_000)).toBe(false);
    const chapters = [{ start_secs: 0, end_secs: 90, title: "OP" }, { start_secs: 90, end_secs: 200, title: "A" }];
    expect(chapterAt(chapters, 45_000)?.title).toBe("OP");
    expect(chapterAt(chapters, 300_000)).toBeNull();
  });
});
