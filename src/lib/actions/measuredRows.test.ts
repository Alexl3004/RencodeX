import { describe, expect, it } from "vitest";
import { computeItemWindow } from "#lib/fileTable/virtualWindow";
import { MEASURED_MIN, MEASURED_OVERSCAN, measuredOffsets } from "./measuredRows.svelte";

const keys = Array.from({ length: 300 }, (_, i) => `f${i}`);

describe("lignes de hauteurs différentes", () => {
  it("une ligne jamais montée prend la moyenne des lignes mesurées", () => {
    expect(measuredOffsets(["a", "b", "c"], new Map([["a", 40], ["c", 60]]))).toEqual([0, 40, 90, 150]);
    expect(measuredOffsets(["a", "b"], new Map(), 48)).toEqual([0, 48, 96]);
    expect(measuredOffsets([], new Map())).toEqual([0]);
  });

  it("300 fichiers : une trentaine de lignes montées, hauteur totale gardée", () => {
    const o = measuredOffsets(keys, new Map([["f0", 50]]));
    const w = computeItemWindow(o, 5000, 700, MEASURED_MIN, MEASURED_OVERSCAN);
    expect(w.end - w.start).toBeLessThan(35);
    expect(w.start).toBeLessThanOrEqual(100);
    expect(w.end).toBeGreaterThan(113);
    expect(w.padTop + (w.end - w.start) * 50 + w.padBottom).toBe(300 * 50);
  });

  it("un petit lot est monté en entier", () => {
    const o = measuredOffsets(keys.slice(0, 40), new Map());
    expect(computeItemWindow(o, 0, 700, MEASURED_MIN, MEASURED_OVERSCAN).virtual).toBe(false);
  });
});
