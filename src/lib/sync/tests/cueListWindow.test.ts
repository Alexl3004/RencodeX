import { describe, expect, it } from "vitest";
import { cueWindow, scrollToRow } from "../cueListWindow";

const base = { total: 100, scrollTop: 0, viewH: 280, rowH: 28, overscan: 0 };

describe("fenêtrage de la liste du Studio", () => {
  it("ne garde que les lignes visibles, avec des marges de même hauteur que les autres", () => {
    expect(cueWindow(base)).toEqual({ start: 0, end: 11, padTop: 0, padBottom: 89 * 28 });
    const w = cueWindow({ ...base, scrollTop: 1000, overscan: 3 });
    expect(w.start).toBe(32);
    expect(w.padTop + w.padBottom + (w.end - w.start) * 28).toBe(2800);
    expect(cueWindow({ ...base, total: 0 })).toEqual({ start: 0, end: 0, padTop: 0, padBottom: 0 });
  });

  it("amène une ligne cachée au milieu, sans bouger pour une ligne visible", () => {
    expect(scrollToRow(base, 5)).toBeNull();
    expect(scrollToRow(base, 50)).toBe(1400 - 126);
    expect(scrollToRow({ ...base, scrollTop: 1000 }, 1)).toBe(0);
  });
});
