import { describe, it, expect } from "vitest";
import { toggleExpanded, pruneExpanded } from "../../fileTable/expandedRows";

describe("toggleExpanded", () => {
  it("déplie puis replie la même ligne", () => {
    const a = toggleExpanded(new Set(), "a", 1);
    expect([...a]).toEqual(["a"]);
    expect(toggleExpanded(a, "a", 1).size).toBe(0);
  });
  it("max = 1 : déplier une autre ligne referme la première", () => {
    const a = toggleExpanded(new Set(), "a", 1);
    expect([...toggleExpanded(a, "b", 1)]).toEqual(["b"]);
  });
  it("max = 2 : referme la plus ancienne seulement", () => {
    let s = toggleExpanded(new Set(), "a", 2);
    s = toggleExpanded(s, "b", 2);
    s = toggleExpanded(s, "c", 2);
    expect([...s]).toEqual(["b", "c"]);
  });
  it("max = Infinity : aucune limite", () => {
    let s = new Set<string>();
    for (const p of ["a", "b", "c", "d"]) s = toggleExpanded(s, p, Infinity);
    expect(s.size).toBe(4);
  });
  it("ne modifie pas le Set d'origine", () => {
    const a = new Set(["a"]);
    toggleExpanded(a, "b", 1);
    expect([...a]).toEqual(["a"]);
  });
});

describe("pruneExpanded", () => {
  it("pruneExpanded retire les chemins disparus", () => {
    expect([...pruneExpanded(new Set(["a", "b"]), new Set(["b"]))]).toEqual(["b"]);
  });
});
