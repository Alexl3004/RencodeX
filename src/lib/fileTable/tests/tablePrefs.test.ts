import { describe, it, expect } from "vitest";
import {
  defaultTablePrefs, sanitizeTablePrefs, loadTablePrefs, saveTablePrefs, TABLE_PREFS_KEY,
} from "#lib/fileTable/tablePrefs";

const mem = (initial?: string) => {
  const m = new Map<string, string>();
  if (initial !== undefined) m.set(TABLE_PREFS_KEY, initial);
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe("tablePrefs : tri + groupement", () => {
  it("tablePrefs : tri + groupement", () => {
    // défaut : file non triée, groupement « Saison »
    {
      expect(defaultTablePrefs()).toEqual({ sort: { key: null, dir: "asc" }, groupBy: "season" });
    }
    // anciennes préférences (sans groupBy) : tri conservé, groupement par défaut
    {
      expect(sanitizeTablePrefs({ sort: { key: "size", dir: "desc" } }))
        .toEqual({ sort: { key: "size", dir: "desc" }, groupBy: "season" });
    }
    // ancien tri par colonne retirée du menu (type, codec, audio, sous-titres) → ordre de la file
    {
      for (const key of ["mediaKind", "codec", "audio", "subs"]) {
        expect(sanitizeTablePrefs({ sort: { key, dir: "desc" } }).sort).toEqual({ key: null, dir: "asc" });
      }
    }
    // les 4 clés du menu sont conservées, « durée » comprise
    {
      for (const key of ["name", "size", "duration", "status"]) {
        expect(sanitizeTablePrefs({ sort: { key, dir: "desc" } }).sort).toEqual({ key, dir: "desc" });
      }
    }
    // valeurs invalides → défaut, sans erreur
    {
      for (const bad of [null, undefined, 42, "x", [], { sort: 3, groupBy: 7 }, { sort: { key: "name", dir: "up" }, groupBy: "kind" }]) {
        expect(() => sanitizeTablePrefs(bad)).not.toThrow();
      }
      expect(sanitizeTablePrefs({ sort: { key: "name", dir: "up" }, groupBy: "kind" }))
        .toEqual({ sort: { key: "name", dir: "asc" }, groupBy: "season" });
    }
    // groupBy valides conservés
    {
      for (const g of ["none", "season", "series", "status"]) expect(sanitizeTablePrefs({ groupBy: g }).groupBy).toBe(g);
    }
    // aller-retour stockage ; JSON corrompu ou stockage absent → défaut
    {
      const s = mem();
      saveTablePrefs({ sort: { key: "duration", dir: "desc" }, groupBy: "status" }, s);
      expect(loadTablePrefs(s)).toEqual({ sort: { key: "duration", dir: "desc" }, groupBy: "status" });
      expect(loadTablePrefs(mem("{pas du json"))).toEqual(defaultTablePrefs());
      expect(loadTablePrefs(null)).toEqual(defaultTablePrefs());
      expect(loadTablePrefs(mem(JSON.stringify({ sort: { key: "size", dir: "asc" } })))).toEqual({ sort: { key: "size", dir: "asc" }, groupBy: "season" });
    }
  });
});
