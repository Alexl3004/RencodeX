import { describe, it, expect } from "vitest";
import {
  selectionRange, mergeSelection, nextFocusIndex, planRowClick, isStateSelectable, stateSelectionRange,
  type RowClickInput,
} from "../selection";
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

describe("isStateSelectable / stateSelectionRange", () => {
  const list = files(["a"], ["b", "error"], ["c", "done"], ["d", "cancelled"], ["e", "skipped"], ["f", "queued"]);
  it("échec, annulé, ignoré et terminé seulement", () => {
    expect(list.map((f) => isStateSelectable(f))).toEqual([false, true, true, true, true, false]);
  });
  it("plage : les fichiers « état » entre deux lignes, dans les deux sens", () => {
    expect(stateSelectionRange(list, "a", "e")).toEqual(["b", "c", "d", "e"]);
    expect(stateSelectionRange(list, "e", "c")).toEqual(["c", "d", "e"]);
    expect(stateSelectionRange(list, "zzz", "c")).toEqual([]);
  });
});

describe("planRowClick — fichiers non prêts", () => {
  const list = files(["a"], ["b", "error"], ["c", "done"], ["d"], ["q", "queued"]);
  const base = (over: Partial<RowClickInput> = {}): RowClickInput => ({
    file: list[1], files: list, shiftKey: false, ctrlKey: false, anchorPath: null,
    encodeSelectionMode: false, extractSelectionMode: false,
    selectedForEncoding: new Set(), selectedForState: new Set(),
    ...over,
  });

  it("clic simple hors mode sélection : détail, pas de sélection", () => {
    expect(planRowClick(base())).toMatchObject({ openDetail: true, toggleState: false, toggleEncode: false });
  });
  it("Ctrl+clic sur un échec : active le mode, bascule la sélection « état », jamais celle d'encodage", () => {
    const p = planRowClick(base({ ctrlKey: true }));
    expect(p).toMatchObject({ enableEncodeMode: true, toggleState: true, toggleEncode: false, newAnchor: "b", openDetail: false });
  });
  it("clic en mode sélection sur un fichier terminé : bascule « état »", () => {
    const p = planRowClick(base({ file: list[2], encodeSelectionMode: true }));
    expect(p).toMatchObject({ toggleState: true, toggleEncode: false, openDetail: false });
  });
  it("fichier en file : jamais sélectionnable", () => {
    const p = planRowClick(base({ file: list[4], encodeSelectionMode: true }));
    expect(p).toMatchObject({ toggleState: false, toggleEncode: false });
  });
  it("Shift+clic : prêts → sélection d'encodage, non prêts → sélection « état »", () => {
    const p = planRowClick(base({
      file: list[3], shiftKey: true, anchorPath: "a", selectedForState: new Set(["z"]),
    }));
    expect(p.setEncodeSelection).toEqual(["a", "d"]);
    expect(p.setStateSelection).toEqual(["z", "b", "c"]);
    expect(p.enableEncodeMode).toBe(true);
    expect(p.newAnchor).toBeNull();
  });
  it("Shift+clic sans fichier « état » dans la plage : sélection « état » inchangée", () => {
    const p = planRowClick(base({ file: list[3], shiftKey: true, anchorPath: "d" }));
    expect(p.setStateSelection).toBeNull();
  });
});
