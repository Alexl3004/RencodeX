import { describe, expect, it } from "vitest";
import { mapPlayerPosition, toSampleMs, toSourceMs, type SampleWindow } from "../playerSample";

const w: SampleWindow = { path: "x.mkv", startMs: 696_000, clipMs: 30_000 };

describe("playerSample", () => {
  it("garde la même scène de la source vers l'extrait", () => {
    expect(toSampleMs(710_000, w)).toBe(14_000);
  });

  it("revient au début de l'extrait hors de sa fenêtre", () => {
    expect(toSampleMs(100_000, w)).toBe(0);
    expect(toSampleMs(726_000, w)).toBe(0);
  });

  it("repasse de l'extrait à la source", () => {
    expect(toSourceMs(14_000, w)).toBe(710_000);
    expect(toSourceMs(99_000, w)).toBe(726_000);
  });

  it("choisit la conversion selon le fichier lu", () => {
    expect(mapPlayerPosition(710_000, "source", "sample", w)).toBe(14_000);
    expect(mapPlayerPosition(14_000, "sample", "source", w)).toBe(710_000);
    expect(mapPlayerPosition(500_000, "source", "output", w)).toBe(500_000);
    expect(mapPlayerPosition(14_000, "sample", "source", null)).toBe(14_000);
  });
});
