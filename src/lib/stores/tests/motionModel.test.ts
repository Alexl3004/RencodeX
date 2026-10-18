import { describe, it, expect } from "vitest";
import { DEFAULT_MOTION, LIST_DURATION_MS, resolveMotion, sanitizeMotion } from "../appearance/motionModel";

describe("motionModel — animations de listes", () => {
  it("valeurs par défaut valides pour un stockage ancien ou vide", () => {
    const m = sanitizeMotion({ level: "full" });
    expect(m.table).toBe(DEFAULT_MOTION.table);
    expect(m.list).toBe(DEFAULT_MOTION.list);
    expect(m.listDuration).toBe(DEFAULT_MOTION.listDuration);
  });

  it("rejette les valeurs inconnues", () => {
    const m = sanitizeMotion({ table: "explode", list: 3, listDuration: "forever" });
    expect(m).toMatchObject({ table: DEFAULT_MOTION.table, list: DEFAULT_MOTION.list, listDuration: DEFAULT_MOTION.listDuration });
  });

  it("conserve les choix valides", () => {
    const m = sanitizeMotion({ table: "none", list: "fade", listDuration: "long" });
    expect(m).toMatchObject({ table: "none", list: "fade", listDuration: "long" });
  });

  it("niveau « Complet » : styles et durée appliqués tels quels", () => {
    const r = resolveMotion({ ...DEFAULT_MOTION, table: "slide", list: "slide", listDuration: "short" });
    expect(r).toMatchObject({ table: "slide", list: "slide", listMs: LIST_DURATION_MS.short });
  });

  it("niveau « Réduit » : le glissement devient un fondu", () => {
    const r = resolveMotion({ ...DEFAULT_MOTION, level: "reduced", table: "slide", list: "slide" });
    expect(r).toMatchObject({ table: "fade", list: "fade" });
  });

  it("niveau « Aucun » : plus aucune animation de liste", () => {
    const r = resolveMotion({ ...DEFAULT_MOTION, level: "none", table: "slide", list: "slide" });
    expect(r).toMatchObject({ table: "none", list: "none", scale: 0 });
  });
});
