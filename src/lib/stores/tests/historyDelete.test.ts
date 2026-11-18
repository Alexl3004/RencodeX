import { describe, expect, it } from "vitest";
import { deleteCopy, pruneSelection, selectionState, toggleAll, toggleRow } from "#lib/stores/app/historyDelete";

const ORDER = ["a", "b", "c", "d", "e"];

describe("sélection de lignes", () => {
  it("état de la case d'en-tête", () => {
    expect(selectionState(new Set(), ORDER)).toBe("none");
    expect(selectionState(new Set(["b"]), ORDER)).toBe("some");
    expect(selectionState(new Set(ORDER), ORDER)).toBe("all");
    expect(selectionState(new Set(["z"]), ORDER)).toBe("none");
    expect(selectionState(new Set(["a"]), [])).toBe("none");
  });

  it("bascule une ligne, ou une plage avec Maj", () => {
    let r = toggleRow(new Set(), "b", ORDER, null, false);
    expect([...r.sel]).toEqual(["b"]);
    r = toggleRow(r.sel, "d", ORDER, r.anchor, true);
    expect([...r.sel].sort()).toEqual(["b", "c", "d"]);
    // Maj sur une ligne cochée : la plage est décochée
    r = toggleRow(r.sel, "c", ORDER, "d", true);
    expect([...r.sel]).toEqual(["b"]);
    // ancre absente de l'ordre affiché : simple bascule
    r = toggleRow(r.sel, "e", ORDER, "zz", true);
    expect([...r.sel].sort()).toEqual(["b", "e"]);
  });

  it("tout cocher / tout décocher ne touche que les lignes visibles", () => {
    const hidden = new Set(["x"]);
    const all = toggleAll(hidden, ORDER);
    expect(all.size).toBe(6);
    const none = toggleAll(all, ORDER);
    expect([...none]).toEqual(["x"]);
  });

  it("oublie les lignes disparues", () => {
    expect([...pruneSelection(new Set(["a", "q"]), ORDER)]).toEqual(["a"]);
  });
});

describe("textes de confirmation", () => {
  it("sessions d'encodage", () => {
    const c = deleteCopy("encode", 3, { files: 27, range: ["3 nov.", "12 nov."] });
    expect(c.title).toBe("Supprimer 3 sessions ?");
    expect(c.body).toContain("Les 3 sessions sélectionnées (27 fichiers) du 3 nov. au 12 nov.");
    expect(c.body).toContain("historique des encodages");
    expect(c.body).toContain("définitive");
    expect(c.confirm).toBe("Supprimer 3 sessions");
  });

  it("une seule session d'extraction, un seul jour", () => {
    const c = deleteCopy("extract", 1, { files: 1, range: ["5 nov.", "5 nov."] });
    expect(c.title).toBe("Supprimer cette session ?");
    expect(c.body).toBe("La session sélectionnée (1 fichier) du 5 nov. sera retirée de l'historique des extractions. Cette suppression est définitive.");
    expect(c.confirm).toBe("Supprimer");
  });

  it("fichiers", () => {
    const c = deleteCopy("files", 2);
    expect(c.title).toBe("Supprimer 2 fichiers de l'historique ?");
    expect(c.body).toContain("Les 2 fichiers sélectionnés seront retirés");
    expect(c.keep).toContain("disque");
  });
});
