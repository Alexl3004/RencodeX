import { describe, expect, it } from "vitest";
import { pxToMs, targetAt } from "../timelineModel";

describe("targetAt", () => {
  const layers = {
    cues: [{ startMs: 1000, endMs: 2000 }],
    cuts: [{ startMs: 5000, endMs: 8000 }],
    markers: [{ ms: 1500, label: "Image" }],
  };
  it("priorise le repère proche, puis la réplique, puis le passage", () => {
    expect(targetAt(1520, layers, 50)).toEqual({ kind: "marker", label: "Image", ms: 1500 });
    expect(targetAt(1800, layers, 50)).toEqual({ kind: "cue", index: 0, ms: 1800 });
    expect(targetAt(6000, layers)).toEqual({ kind: "cut", index: 0, ms: 6000 });
    expect(targetAt(8000, layers)).toEqual({ kind: "empty", ms: 8000 });
  });
  it("convertit des pixels en millisecondes", () => {
    expect(pxToMs(6, 600, { startMs: 0, endMs: 30_000 })).toBe(300);
  });
});

describe("targetAt : chapitres", () => {
  it("vise le chapitre en dernier recours, la frise vide avant le premier", () => {
    const chapters = [{ startMs: 1000, endMs: 5000 }, { startMs: 5000, endMs: 9000 }];
    expect(targetAt(6000, { chapters })).toEqual({ kind: "chapter", index: 1, ms: 6000 });
    expect(targetAt(500, { chapters })).toEqual({ kind: "empty", ms: 500 });
  });
});
