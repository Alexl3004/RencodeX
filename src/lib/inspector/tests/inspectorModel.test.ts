import { describe, it, expect } from "vitest";
import {
  computeInspectorTargets, inspectorMode, isInspectorTab, INSPECTOR_TABS, INSPECTOR_TAB_LABELS,
} from "$lib/inspector/inspectorModel";

const ORDER = ["a", "b", "c", "d", "e"];
const t = (o: Partial<Parameters<typeof computeInspectorTargets>[0]> = {}) =>
  computeInspectorTargets({ selectedForEncoding: [], selectedForState: [], focusedPath: null, order: ORDER, ...o });

describe("computeInspectorTargets — les 5 cas", () => {
  it("1. vide : ni sélection ni focus", () => {
    expect(t()).toEqual([]);
    expect(inspectorMode(t())).toBe("empty");
  });

  it("2. mono : pas de sélection → le fichier focalisé", () => {
    expect(t({ focusedPath: "c" })).toEqual(["c"]);
    expect(inspectorMode(t({ focusedPath: "c" }))).toBe("single");
  });

  it("3. multi-encoding : sélection d'encodage seule", () => {
    const r = t({ selectedForEncoding: ["d", "b"], focusedPath: "a" });
    expect(r).toEqual(["b", "d"]); // la sélection l'emporte sur le focus, ordre de la file
    expect(inspectorMode(r)).toBe("multi");
  });

  it("4. multi-state : fichiers non prêts cochés seuls", () => {
    const r = t({ selectedForState: ["e", "c"], focusedPath: "a" });
    expect(r).toEqual(["c", "e"]);
    expect(inspectorMode(r)).toBe("multi");
  });

  it("5. union : encodage ∪ état, sans doublon", () => {
    const r = t({ selectedForEncoding: ["b", "c"], selectedForState: ["c", "e"] });
    expect(r).toEqual(["b", "c", "e"]);
  });
});

describe("computeInspectorTargets — bords", () => {
  it("une seule case cochée = mono, même si le focus est ailleurs", () => {
    const r = t({ selectedForEncoding: ["d"], focusedPath: "a" });
    expect(r).toEqual(["d"]);
    expect(inspectorMode(r)).toBe("single");
  });

  it("accepte des Set (type réel du store)", () => {
    expect(t({ selectedForEncoding: new Set(["b"]), selectedForState: new Set(["a"]) })).toEqual(["a", "b"]);
  });

  it("écarte les chemins périmés quand `order` est fourni", () => {
    expect(t({ selectedForEncoding: ["b", "zzz"] })).toEqual(["b"]);
    expect(t({ focusedPath: "zzz" })).toEqual([]);
  });

  it("sélection entièrement périmée → retombe sur le focus", () => {
    expect(t({ selectedForEncoding: ["zzz"], focusedPath: "c" })).toEqual(["c"]);
  });

  it("sans `order` : ordre d'insertion (encodage puis état), pas de filtre", () => {
    const r = computeInspectorTargets({
      selectedForEncoding: ["x", "y"], selectedForState: ["y", "w"], focusedPath: null,
    });
    expect(r).toEqual(["x", "y", "w"]);
    expect(computeInspectorTargets({ selectedForEncoding: [], selectedForState: [], focusedPath: "p" })).toEqual(["p"]);
  });

  it("n'a aucune entrée « extraction » : la signature l'interdit", () => {
    // Garde-fou documentaire : toute clé inconnue est ignorée à l'exécution.
    const r = computeInspectorTargets({
      selectedForEncoding: [], selectedForState: [], focusedPath: null, order: ORDER,
      ...({ selectedForExtraction: ["a", "b"] } as object),
    });
    expect(r).toEqual([]);
  });
});

describe("onglets", () => {
  it("6 onglets dans l'ordre acté, tous libellés", () => {
    expect([...INSPECTOR_TABS]).toEqual(["infos", "pistes", "chapitre", "commande", "apercu", "configuration"]);
    for (const id of INSPECTOR_TABS) expect(INSPECTOR_TAB_LABELS[id]).toBeTruthy();
  });
  it("isInspectorTab", () => {
    expect(isInspectorTab("pistes")).toBe(true);
    expect(isInspectorTab("nope")).toBe(false);
    expect(isInspectorTab(undefined)).toBe(false);
  });
});
