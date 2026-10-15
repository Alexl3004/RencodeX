import { describe, it, expect } from "vitest";
import { loadTablePrefs, saveTablePrefs, defaultTablePrefs, sanitizeTablePrefs, TABLE_PREFS_KEY } from "../tablePrefs";
import { DEFAULT_COL_WIDTHS, MIN_COL_WIDTHS, resizeColumn } from "../columnWidths";

const fakeStorage = (initial?: string) => {
  const data: Record<string, string> = initial === undefined ? {} : { [TABLE_PREFS_KEY]: initial };
  return {
    data,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => { data[k] = v; },
  };
};

describe("tablePrefs", () => {
  it("défauts : aucun tri, largeurs d'usine", () => {
    expect(loadTablePrefs(fakeStorage())).toEqual(defaultTablePrefs());
    expect(loadTablePrefs(null)).toEqual(defaultTablePrefs());
  });
  it("aller-retour tri + largeurs", () => {
    const s = fakeStorage();
    const prefs = {
      sort: { key: "size" as const, dir: "desc" as const },
      colWidths: resizeColumn(defaultTablePrefs().colWidths, ["name", "size", "audio", "subs", "time", "preset", "status"], "size", 2),
    };
    saveTablePrefs(prefs, s);
    expect(loadTablePrefs(s)).toEqual(prefs);
  });
  it("migre l'ancien format (colNameWidth seul)", () => {
    const p = loadTablePrefs(fakeStorage(JSON.stringify({ sort: { key: "name", dir: "asc" }, colNameWidth: 50 })));
    expect(p.sort).toEqual({ key: "name", dir: "asc" });
    expect(p.colWidths.name).toBe(50);
    expect(p.colWidths.size).toBeLessThan(DEFAULT_COL_WIDTHS.size);
  });
  it("valeurs corrompues : retombe sur les défauts", () => {
    expect(loadTablePrefs(fakeStorage("pas du json"))).toEqual(defaultTablePrefs());
    const p = loadTablePrefs(fakeStorage(JSON.stringify({ sort: { key: "bogus", dir: "x" }, colWidths: { name: "a", size: 1 } })));
    expect(p.sort.key).toBeNull();
    expect(p.colWidths.name).toBe(DEFAULT_COL_WIDTHS.name);
    expect(p.colWidths.size).toBe(MIN_COL_WIDTHS.size);
  });
  it("sanitizeTablePrefs : tolère n'importe quoi", () => {
    expect(sanitizeTablePrefs(null)).toEqual(defaultTablePrefs());
    expect(sanitizeTablePrefs("x")).toEqual(defaultTablePrefs());
    expect(sanitizeTablePrefs({ sort: { key: "preset", dir: "desc" } }).sort).toEqual({ key: "preset", dir: "desc" });
  });
  it("ne mémorise pas les filtres", () => {
    const s = fakeStorage();
    saveTablePrefs(defaultTablePrefs(), s);
    expect(Object.keys(JSON.parse(s.data[TABLE_PREFS_KEY])).sort()).toEqual(["colWidths", "sort"]);
  });
  it("ne plante pas si le stockage échoue", () => {
    expect(() => saveTablePrefs(defaultTablePrefs(), { setItem: () => { throw new Error("quota"); } })).not.toThrow();
  });
});
