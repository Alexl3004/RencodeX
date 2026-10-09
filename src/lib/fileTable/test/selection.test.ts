import { describe, it, expect } from "vitest";
import { selectionRange, mergeSelection, nextFocusIndex, planRowClick, type RowClickInput } from "../selection";
import { files, makeFile } from "./helpers";

describe("selectionRange", () => {
  const list = files(["a"], ["b"], ["c", "done"], ["d"], ["e"]);

  it("retourne les fichiers ready entre ancre et cible (inclus)", () => {
    expect(selectionRange(list, "a", "d")).toEqual(["a", "b", "d"]);
  });
  it("fonctionne dans les deux sens", () => {
    expect(selectionRange(list, "e", "b")).toEqual(["b", "d", "e"]);
  });
  it("ignore les fichiers non ready", () => {
    expect(selectionRange(list, "c", "c")).toEqual([]);
  });
  it("retourne [] si l'ancre ou la cible n'est plus affichée", () => {
    expect(selectionRange(list, "zzz", "b")).toEqual([]);
    expect(selectionRange(list, "a", "zzz")).toEqual([]);
  });
});

describe("mergeSelection", () => {
  it("fait l'union sans doublon", () => {
    expect(mergeSelection(new Set(["a", "b"]), ["b", "c"])).toEqual(["a", "b", "c"]);
  });
});

describe("nextFocusIndex", () => {
  it("part du bord quand rien n'est focalisé", () => {
    expect(nextFocusIndex(-1, 5, 1)).toBe(0);
    expect(nextFocusIndex(-1, 5, -1)).toBe(4);
  });
  it("reste borné", () => {
    expect(nextFocusIndex(0, 5, -1)).toBe(0);
    expect(nextFocusIndex(4, 5, 1)).toBe(4);
    expect(nextFocusIndex(2, 5, 1)).toBe(3);
  });
  it("liste vide → -1", () => {
    expect(nextFocusIndex(-1, 0, 1)).toBe(-1);
  });
});

describe("planRowClick", () => {
  const list = files(["a"], ["b"], ["c"], ["d", "done"]);
  const base = (over: Partial<RowClickInput> = {}): RowClickInput => ({
    file: list[1],
    files: list,
    shiftKey: false,
    ctrlKey: false,
    anchorPath: null,
    encodeSelectionMode: false,
    extractSelectionMode: false,
    selectedForEncoding: new Set(),
    ...over,
  });

  it("clic simple hors mode sélection → ouvre le détail et pose l'ancre", () => {
    const p = planRowClick(base());
    expect(p).toMatchObject({ focusPath: "b", openDetail: true, newAnchor: "b", toggleEncode: false });
  });

  it("Ctrl+clic → active le mode sélection, bascule, pose l'ancre", () => {
    const p = planRowClick(base({ ctrlKey: true }));
    expect(p).toMatchObject({ enableEncodeMode: true, toggleEncode: true, newAnchor: "b", openDetail: false });
  });

  it("Ctrl+clic en mode déjà actif → n'active pas une 2e fois", () => {
    const p = planRowClick(base({ ctrlKey: true, encodeSelectionMode: true }));
    expect(p.enableEncodeMode).toBe(false);
  });

  it("Ctrl+clic bascule aussi l'extraction si ce mode est actif et le fichier éligible", () => {
    const f = makeFile({ path: "x", sub_langs: ["fre"] });
    const p = planRowClick(base({ file: f, files: [f], ctrlKey: true, extractSelectionMode: true }));
    expect(p.toggleExtract).toBe(true);
  });

  it("Shift+clic avec ancre → sélectionne la plage sans bouger l'ancre", () => {
    const p = planRowClick(base({
      file: list[2], shiftKey: true, anchorPath: "a", selectedForEncoding: new Set(["z"]),
    }));
    expect(p.setEncodeSelection).toEqual(["z", "a", "b", "c"]);
    expect(p.enableEncodeMode).toBe(true);
    expect(p.newAnchor).toBeNull();
    expect(p.openDetail).toBe(false);
  });

  it("Shift+clic sans ancre → pas de plage, pas de détail", () => {
    const p = planRowClick(base({ shiftKey: true }));
    expect(p.setEncodeSelection).toBeNull();
    expect(p.openDetail).toBe(false);
    expect(p.newAnchor).toBe("b");
  });

  it("clic en mode sélection → bascule la ligne éligible, pas de détail", () => {
    const p = planRowClick(base({ encodeSelectionMode: true }));
    expect(p).toMatchObject({ toggleEncode: true, openDetail: false });
  });

  it("clic en mode sélection sur un fichier non prêt → rien à basculer", () => {
    const p = planRowClick(base({ file: list[3], encodeSelectionMode: true }));
    expect(p.toggleEncode).toBe(false);
  });
});
