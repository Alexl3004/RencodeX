import { describe, it, expect } from "vitest";
import { autoHiddenCols } from "$lib/fileTable/columns";
import { DEFAULT_COL_WIDTHS } from "$lib/fileTable/columnWidths";

describe("autoHiddenCols", () => {
  it("masque « Préréglage » quand tous les fichiers suivent les réglages globaux", () => {
    expect(autoHiddenCols(["global", "global", "global"])).toEqual(["preset"]);
  });
  it("garde la colonne dès qu'un fichier a son propre préréglage", () => {
    expect(autoHiddenCols(["global", "preset"])).toEqual([]);
  });
  it("garde la colonne si un préréglage est introuvable (à signaler)", () => {
    expect(autoHiddenCols(["global", "missing"])).toEqual([]);
  });
  it("ne masque rien pour une liste vide", () => {
    expect(autoHiddenCols([])).toEqual([]);
  });
});

describe("DEFAULT_COL_WIDTHS", () => {
  it("totalise 100 %", () => {
    const sum = Object.values(DEFAULT_COL_WIDTHS).reduce((a, b) => a + b, 0);
    expect(sum).toBe(100);
  });
});
