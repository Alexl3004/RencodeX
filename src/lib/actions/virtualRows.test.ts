import { describe, expect, it } from "vitest";
import { FALLBACK_ROW_H, FALLBACK_VIEW_H, measureStride, tableWindow } from "./virtualRows.svelte";
import { OVERSCAN, VIRTUAL_MIN } from "#lib/fileTable/virtualWindow";

const row = (top: number) => ({ getBoundingClientRect: () => ({ top }) });

describe("tableWindow", () => {
  it("monte tout sous le seuil", () => {
    const w = tableWindow(VIRTUAL_MIN, 0, 500, 37);
    expect(w).toEqual({ virtual: false, start: 0, end: VIRTUAL_MIN, padTop: 0, padBottom: 0 });
  });

  it("ne monte qu'une fenêtre avant toute mesure (valeurs de repli)", () => {
    const w = tableWindow(700, 0, 0, 0);
    expect(w.virtual).toBe(true);
    expect(w.start).toBe(0);
    expect(w.end).toBe(Math.ceil(FALLBACK_VIEW_H / FALLBACK_ROW_H) + OVERSCAN);
    expect(w.padBottom).toBe((700 - w.end) * FALLBACK_ROW_H);
  });

  it("suit le défilement avec la hauteur mesurée", () => {
    const w = tableWindow(700, 3700, 370, 37); // ligne 100 en haut, 10 lignes visibles
    expect(w.start).toBe(100 - OVERSCAN);
    expect(w.end).toBe(110 + OVERSCAN);
    expect(w.padTop).toBe((100 - OVERSCAN) * 37);
    expect(w.padTop + (w.end - w.start) * 37 + w.padBottom).toBe(700 * 37);
  });

  it("borne un défilement négatif (rebond) ou au-delà de la fin", () => {
    expect(tableWindow(700, -50, 370, 37).start).toBe(0);
    const end = tableWindow(700, 999_999, 370, 37);
    expect(end.end).toBe(700);
    expect(end.start).toBeLessThan(700);
  });
});

describe("measureStride", () => {
  it("mesure l'écart entre deux lignes", () => {
    expect(measureStride([row(100), row(137), row(174)])).toBe(37);
  });
  it("renvoie null sans deux lignes ou avec un écart nul", () => {
    expect(measureStride([])).toBeNull();
    expect(measureStride([row(10)])).toBeNull();
    expect(measureStride([row(10), row(10)])).toBeNull();
  });
});
