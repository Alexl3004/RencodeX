import { describe, expect, it } from "vitest";
import { waveColumns, wavePath, waveRef } from "../waveform";

describe("waveColumns", () => {
  const peaks = new Uint8Array([0, 255, 0, 0, 64, 0, 0, 0, 0, 0]); // 100 ms
  it("pic maximum par colonne, rapporté à la référence", () => {
    expect(waveColumns(peaks, 0, 100, 2)).toEqual([1, 0]);
    expect(waveColumns(peaks, 40, 50, 1)[0]).toBeCloseTo(Math.pow(64 / 255, 0.8));
    expect(waveColumns(peaks, 40, 50, 1, 0, 64)[0]).toBe(1);
  });
  it("référence : 98e centile", () => {
    const p = new Uint8Array(100).fill(50);
    p[0] = 255;
    expect(waveRef(p)).toBe(50);
  });
  it("suit le décalage de l'audio", () => {
    expect(waveColumns(peaks, 0, 100, 2, 50)).toEqual([0, 1]);
  });
  it("hors des pics : zéro", () => {
    expect(waveColumns(peaks, 500, 600, 3)).toEqual([0, 0, 0]);
  });
  it("chemin : une barre par colonne", () => {
    expect(wavePath([0, 1]).match(/M/g)?.length).toBe(2);
  });
});
