import { describe, it, expect } from "vitest";
import { computeWindow, scrollTargetForRow, VIRTUAL_MIN, OVERSCAN } from "../../fileTable/virtualWindow";

const base = { scrollTop: 0, viewH: 440, rowH: 44, headH: 36 };

describe("computeWindow", () => {
  it("n'agit pas sur une petite liste", () => {
    expect(computeWindow({ ...base, total: VIRTUAL_MIN })).toEqual({ virtual: false, start: 0, end: VIRTUAL_MIN, padTop: 0, padBottom: 0 });
  });

  it("en haut de liste : monte la zone visible + la marge du bas", () => {
    const w = computeWindow({ ...base, total: 900 });
    expect(w.virtual).toBe(true);
    expect(w.start).toBe(0);
    expect(w.end).toBe(Math.ceil((440 - 36) / 44) + OVERSCAN);
    expect(w.padTop).toBe(0);
    expect(w.padBottom).toBe((900 - w.end) * 44);
  });

  it("au milieu : fenêtre centrée, les espaces gardent la hauteur totale", () => {
    const w = computeWindow({ ...base, total: 900, scrollTop: 20000 });
    expect(w.start).toBeGreaterThan(0);
    expect(w.end).toBeLessThan(900);
    expect(w.padTop + (w.end - w.start) * 44 + w.padBottom).toBe(900 * 44);
    // la ligne tout en haut de la zone visible est bien montée
    expect(Math.floor((20000 - 36) / 44)).toBeGreaterThanOrEqual(w.start);
    expect(Math.floor((20000 - 36) / 44)).toBeLessThan(w.end);
  });

  it("tout en bas : va jusqu'à la dernière ligne", () => {
    const total = 900;
    const w = computeWindow({ ...base, total, scrollTop: 36 + total * 44 - 440 });
    expect(w.end).toBe(total);
    expect(w.padBottom).toBe(0);
  });

  it("défilement périmé après un vidage partiel : reste dans les bornes et monte au moins une ligne", () => {
    const w = computeWindow({ ...base, total: 200, scrollTop: 900000 });
    expect(w.start).toBe(199);
    expect(w.end).toBe(200);
  });
});

describe("scrollTargetForRow", () => {
  const v = { scrollTop: 1000, clientHeight: 440, rowH: 44, headH: 36 };
  it("null si la ligne est déjà visible", () => {
    expect(scrollTargetForRow(30, v)).toBeNull(); // top = 36 + 1320 = 1356, dans [1036, 1440]
  });
  it("remonte sous l'en-tête collant pour une ligne au-dessus", () => {
    expect(scrollTargetForRow(5, v)).toBe(36 + 5 * 44 - 36);
  });
  it("descend pour une ligne en dessous", () => {
    expect(scrollTargetForRow(100, v)).toBe(36 + 100 * 44 + 44 - 440);
  });
});
