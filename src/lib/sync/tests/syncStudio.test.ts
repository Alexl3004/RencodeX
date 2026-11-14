import { describe, expect, it } from "vitest";
import { blocksIn, msAt, pctOf, tickLabel, ticksFor, windowFor } from "../timelineModel";
import { describeGap, loopAround, markerGap, proposedDelay } from "../audioMarkers";

describe("frise temporelle", () => {
  it("frise temporelle", () => {
    // centre la fenêtre sur la tête de lecture, bornée au fichier
    {
      expect(windowFor(60_000, 30_000, 600_000)).toEqual({ startMs: 45_000, endMs: 75_000 });
      expect(windowFor(2_000, 30_000, 600_000)).toEqual({ startMs: 0, endMs: 30_000 });
      expect(windowFor(599_000, 30_000, 600_000)).toEqual({ startMs: 570_000, endMs: 600_000 });
      expect(windowFor(10_000, 0, 600_000)).toEqual({ startMs: 0, endMs: 600_000 });
      expect(windowFor(10_000, 30_000, 20_000)).toEqual({ startMs: 0, endMs: 20_000 });
    }
    // convertit instants et positions
    {
      const w = { startMs: 10_000, endMs: 20_000 };
      expect(pctOf(15_000, w)).toBe(50);
      expect(pctOf(5_000, w)).toBe(0);
      expect(msAt(50, 200, w)).toBe(12_500);
      expect(msAt(-10, 200, w)).toBe(10_000);
    }
    // gradue avec un pas rond
    {
      const t = ticksFor({ startMs: 45_000, endMs: 75_000 });
      expect(t[0].label).toBe("0:45");
      expect(t.map((x) => x.ms)).toEqual([45_000, 50_000, 55_000, 60_000, 65_000, 70_000, 75_000]);
      expect(tickLabel(3_750_000)).toBe("1:02:30");
    }
    // ne garde que les répliques visibles
    {
      const cues = [{ startMs: 0, endMs: 1_000 }, { startMs: 12_000, endMs: 14_000 }, { startMs: 30_000, endMs: 31_000 }];
      const b = blocksIn(cues, { startMs: 10_000, endMs: 20_000 });
      expect(b).toEqual([{ index: 1, left: 20, width: 20 }]);
    }
  });
});

describe("repères audio", () => {
  it("repères audio", () => {
    // mesure l'écart et propose la correction
    {
      const m = { imageMs: 10_000, soundMs: 10_240 };
      expect(markerGap(m)).toBe(240);
      expect(proposedDelay(m, 100)).toBe(-140);
      expect(proposedDelay({ imageMs: 10_000, soundMs: null }, 0)).toBeNull();
    }
    // décrit l'écart
    {
      expect(describeGap(240)).toBe("Le son arrive 240 ms après l'image.");
      expect(describeGap(-1500)).toBe("Le son arrive 1,5 s avant l'image.");
      expect(describeGap(0)).toBe("Le son tombe pile sur l'image.");
    }
    // borne la boucle de réécoute
    {
      expect(loopAround(10_000, 5_000, 600_000)).toEqual({ startMs: 7_500, endMs: 12_500 });
      expect(loopAround(1_000, 5_000, 600_000)).toEqual({ startMs: 0, endMs: 5_000 });
    }
  });
});
