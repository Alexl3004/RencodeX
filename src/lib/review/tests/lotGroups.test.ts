import { describe, expect, it } from "vitest";
import { lotGroups, lotItems } from "../lotGroups";

const rows = ["a1", "a2", "b1", "a3"];
const work = (r: string) => r[0];

describe("lotGroups", () => {
  it("garde l'ordre d'encodage : seules les lignes qui se suivent sont réunies", () => {
    expect(lotGroups(rows, work, true).map((g) => [g.key, g.rows])).toEqual([["a#0", ["a1", "a2"]], ["b#0", ["b1"]], ["a#1", ["a3"]]]);
  });
  it("réunit toute l'œuvre quand l'ordre ne compte pas", () => {
    expect(lotGroups(rows, work, false).map((g) => g.rows)).toEqual([["a1", "a2", "a3"], ["b1"]]);
  });
});

describe("lotItems", () => {
  const groups = lotGroups(rows, work, false);
  it("une tête par œuvre, sauf pour un fichier seul", () => {
    expect(lotItems(groups, new Set(), (r) => r).map((i) => i.key)).toEqual(["head:a#0", "a1", "a2", "a3", "b1"]);
  });
  it("marque les bords des panneaux", () => {
    const r = lotItems(groups, new Set(), (x) => x).filter((i) => i.type === "row");
    expect(r.map((i) => [i.first, i.last])).toEqual([[false, false], [false, false], [false, true], [true, true]]);
  });
  it("un groupe replié ne garde que sa tête ; un fichier seul ne se replie pas", () => {
    expect(lotItems(groups, new Set(["a#0", "b#0"]), (r) => r).map((i) => i.key)).toEqual(["head:a#0", "b1"]);
  });
});
