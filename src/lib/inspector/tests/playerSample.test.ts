import { describe, expect, it } from "vitest";
import { mapPlayerPosition, sampleTotalMs, toSampleMs, toSourceMs, type SampleWindow } from "../playerSample";

const one: SampleWindow = { path: "x.mkv", passes: [{ startMs: 696_000, clipMs: 30_000 }] };
const three: SampleWindow = {
  path: "x.mkv",
  passes: [
    { startMs: 300_000, clipMs: 10_000 },
    { startMs: 700_000, clipMs: 10_000 },
    { startMs: 1_000_000, clipMs: 10_000 },
  ],
};

describe("playerSample", () => {
  it("garde la même scène de la source vers l'extrait", () => {
    expect(toSampleMs(710_000, one)).toBe(14_000);
    expect(toSampleMs(704_000, three)).toBe(14_000);
  });

  it("vise le passage le plus proche hors des passages", () => {
    expect(toSampleMs(100_000, one)).toBe(0);
    expect(toSampleMs(650_000, three)).toBe(10_000);
    expect(toSampleMs(400_000, three)).toBe(0);
    expect(toSampleMs(2_000_000, three)).toBe(20_000);
  });

  it("repasse de l'extrait à la source, passage par passage", () => {
    expect(toSourceMs(14_000, one)).toBe(710_000);
    expect(toSourceMs(14_000, three)).toBe(704_000);
    expect(toSourceMs(25_000, three)).toBe(1_005_000);
    expect(toSourceMs(99_000, three)).toBe(1_010_000);
  });

  it("calcule la durée totale", () => {
    expect(sampleTotalMs(three)).toBe(30_000);
  });

  it("choisit la conversion selon le fichier lu", () => {
    expect(mapPlayerPosition(710_000, "source", "sample", one)).toBe(14_000);
    expect(mapPlayerPosition(14_000, "sample", "source", one)).toBe(710_000);
    expect(mapPlayerPosition(500_000, "source", "output", one)).toBe(500_000);
    expect(mapPlayerPosition(14_000, "sample", "source", null)).toBe(14_000);
  });
});
