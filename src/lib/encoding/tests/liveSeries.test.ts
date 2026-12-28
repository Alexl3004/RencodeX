import { describe, expect, it } from "vitest";
import { autoMax, chartSegments, pushSample, SERIES_LENGTH, type Series } from "../liveSeries";

describe("liveSeries", () => {
  it("garde les derniers relevés, une valeur illisible devient un trou", () => {
    let s: Series = [];
    for (let i = 0; i < SERIES_LENGTH + 5; i++) s = pushSample(s, i);
    expect(s).toHaveLength(SERIES_LENGTH);
    expect(s[0]).toBe(5);
    expect(pushSample([], NaN)).toEqual([null]);
  });

  it("place le dernier relevé au bord droit, 0 en bas et le maximum en haut", () => {
    const [seg] = chartSegments([0, 100], 100, 118, 30);
    expect(seg.line).toBe("116.0,29.0 118.0,1.0");
    expect(seg.area).toBe("116.0,30 116.0,29.0 118.0,1.0 118.0,30");
  });

  it("coupe la courbe aux trous et ignore un relevé isolé", () => {
    expect(chartSegments([10, 20, null, 30, null, 40, 50], 100, 100, 30)).toHaveLength(2);
    expect(chartSegments([10], 100, 100, 30)).toEqual([]);
    expect(chartSegments([], 100, 100, 30)).toEqual([]);
  });

  it("échelle automatique : au-dessus du plus haut, jamais nulle", () => {
    expect(autoMax([10, null, 20])).toBeCloseTo(22, 5);
    expect(autoMax([0, 0])).toBe(1);
    expect(autoMax([])).toBe(1);
  });
});
