import { describe, expect, it } from "vitest";
import { PEAKS_PER_SEC, addSpan, waveBins, waveColumns, wavePath, waveRef, windowToLoad } from "../waveform";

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

describe("parties connues de l'onde", () => {
  const secs = (start: number, end: number) => ({ start: start * PEAKS_PER_SEC, end: end * PEAKS_PER_SEC });
  it("fusionne les tranches qui se touchent", () => {
    expect(addSpan([secs(0, 10), secs(50, 60)], secs(10, 20))).toEqual([secs(0, 20), secs(50, 60)]);
    expect(addSpan([secs(0, 10), secs(50, 60)], secs(5, 55))).toEqual([secs(0, 60)]);
    expect(addSpan([secs(0, 10)], secs(20, 20))).toEqual([secs(0, 10)]);
  });
  it("niveau de référence : les parties inconnues ne comptent pas", () => {
    const p = new Uint8Array(1000).fill(0);
    p.fill(80, 500, 600);
    expect(waveRef(p, [{ start: 500, end: 600 }])).toBe(80);
    expect(waveRef(p, [])).toBe(255);
  });
  it("demande la zone proche, puis la zone large, puis plus rien", () => {
    expect(windowToLoad([], 600, 3600)).toEqual({ start: 580, secs: 40 });
    expect(windowToLoad([secs(580, 620)], 600, 3600)).toEqual({ start: 525, secs: 150 });
    expect(windowToLoad([secs(525, 675)], 600, 3600)).toBeNull();
  });
  it("reste dans le fichier et ne redemande pas la fin", () => {
    expect(windowToLoad([], 0, 3600)).toEqual({ start: 0, secs: 20 });
    expect(windowToLoad([], 3600, 3600)).toEqual({ start: 3580, secs: 20 });
    expect(windowToLoad([secs(3525, 3600)], 3600, 3600)).toBeNull();
    expect(windowToLoad([], 5, 0)).toBeNull();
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
