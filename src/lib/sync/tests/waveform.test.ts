import { describe, expect, it } from "vitest";
import { waveBins, waveColumns, wavePath, waveRef } from "../waveform";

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
  it("chemin : une seule enveloppe fermée, deux points par colonne", () => {
    const d = wavePath([0, 1]);
    expect(d.match(/M/g)?.length).toBe(1);
    expect(d.match(/[ML]/g)?.length).toBe(4);
    expect(d.endsWith("Z")).toBe(true);
  });
});

describe("waveBins", () => {
  it("une barre garde sa hauteur quand la fenêtre glisse", () => {
    const p = new Uint8Array(1000).map((_, i) => (i * 37) % 256);
    const a = waveBins(p, 1000, 4000, 30);
    const b = waveBins(p, 1050, 4050, 30); // fenêtre décalée d'une demi-colonne (100 ms par colonne)
    expect(a.shift).toBeCloseTo(0);
    expect(b.shift).toBeCloseTo(0.5);
    expect(b.heights.slice(0, 10)).toEqual(a.heights.slice(0, 10));
  });
});
