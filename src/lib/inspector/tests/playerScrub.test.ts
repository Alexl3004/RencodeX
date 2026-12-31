import { describe, expect, it } from "vitest";
import { previewCenter, previewMs, scrubSegments, segmentAt, segmentFill, timeAtPointer } from "#lib/inspector/playerScrub";
import type { ChapterInfo } from "#lib/stores/types";

const ch = (title: string, start_secs: number, end_secs = start_secs + 1) => ({ title, start_secs, end_secs }) as ChapterInfo;

describe("scrubSegments", () => {
  it("couvre toute la durée, dans l'ordre", () => {
    expect(scrubSegments([ch("Partie A", 180), ch("Prologue", 0), ch("", 90)], 600_000)).toEqual([
      { title: "Prologue", startMs: 0, endMs: 90_000 },
      { title: "Chapitre 3", startMs: 90_000, endMs: 180_000 },
      { title: "Partie A", startMs: 180_000, endMs: 600_000 },
    ]);
  });
  it("sans chapitre, durée inconnue ou chapitres hors durée : une seule barre", () => {
    expect(scrubSegments([], 1000)).toEqual([{ title: "", startMs: 0, endMs: 1000 }]);
    expect(scrubSegments([ch("A", 0)], 0)).toHaveLength(1);
    expect(scrubSegments([ch("Loin", 50)], 1000)).toEqual([{ title: "", startMs: 0, endMs: 1000 }]);
  });
  it("complète un début non couvert et ignore les débuts en double", () => {
    expect(scrubSegments([ch("A", 10), ch("B", 10)], 60_000).map((s) => [s.title, s.startMs])).toEqual([["", 0], ["B", 10_000]]);
  });
});

describe("position", () => {
  const segs = scrubSegments([ch("A", 0), ch("B", 60)], 120_000);
  it("trouve le chapitre et sa part lue", () => {
    expect(segmentAt(segs, 59_999).title).toBe("A");
    expect(segmentAt(segs, 60_000).title).toBe("B");
    expect(segmentAt(segs, -5).title).toBe("A");
    expect(segs.map((s) => segmentFill(s, 90_000))).toEqual([100, 50]);
  });
  it("reste dans la barre", () => {
    expect(timeAtPointer(150, 100, 200, 120_000)).toBe(30_000);
    expect(timeAtPointer(0, 100, 200, 120_000)).toBe(0);
    expect(timeAtPointer(999, 100, 200, 120_000)).toBe(120_000);
    expect(previewCenter(0, 120_000, 1000, 200)).toBe(100);
    expect(previewCenter(60_000, 120_000, 1000, 200)).toBe(500);
    expect(previewCenter(120_000, 120_000, 1000, 200)).toBe(900);
  });
  it("arrondit la vignette sans dépasser la fin", () => {
    expect(previewMs(12_400, 120_000)).toBe(10_000);
    expect(previewMs(3_999_000, 7_200_000)).toBe(3_990_000);
    expect(previewMs(120_000, 120_000)).toBe(119_000);
  });
});
