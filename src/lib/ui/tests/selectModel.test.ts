import { describe, it, expect } from "vitest";
import { edgeIndex, moveIndex, pageIndex, placeList, selectKeyAction, stepIndex } from "#lib/ui/selectModel";

const opts = [{}, { disabled: true }, {}, {}, { disabled: true }];

describe("navigation dans les options", () => {
  it("navigation dans les options", () => {
    // saute les options désactivées, sans boucler
    {
      expect(stepIndex(opts, 0, 1)).toBe(2);
      expect(stepIndex(opts, 2, -1)).toBe(0);
      expect(stepIndex(opts, 3, 1)).toBe(3); // la dernière activable : on reste
      expect(stepIndex(opts, 0, -1)).toBe(0);
    }
    // trouve la première et la dernière option activable
    {
      expect(edgeIndex(opts, "first")).toBe(0);
      expect(edgeIndex(opts, "last")).toBe(3);
      expect(edgeIndex([{ disabled: true }], "first")).toBe(-1);
    }
    // descend d'une page en restant borné et activable
    {
      const many = Array.from({ length: 25 }, (_, i) => ({ disabled: i === 10 }));
      expect(pageIndex(many, 0, 1)).toBe(9); // 10 désactivée → on recule
      expect(pageIndex(many, 20, 1)).toBe(24);
      expect(pageIndex(many, 3, -1)).toBe(0);
    }
    // part d'un bord quand aucune option n'est active
    {
      expect(moveIndex(opts, -1, "next")).toBe(0);
      expect(moveIndex(opts, -1, "prev")).toBe(3);
    }
  });
});

describe("touches", () => {
  it("touches", () => {
    // fermée : ouvre avec Entrée, Espace, Alt+↓ et F4
    {
      for (const e of [{ key: "Enter" }, { key: " " }, { key: "ArrowDown", altKey: true }, { key: "F4" }]) {
        expect(selectKeyAction(e, false)).toEqual({ type: "open" });
      }
    }
    // fermée : les flèches changent la valeur sans ouvrir
    {
      expect(selectKeyAction({ key: "ArrowDown" }, false)).toEqual({ type: "move", to: "next" });
      expect(selectKeyAction({ key: "Home" }, false)).toEqual({ type: "move", to: "first" });
    }
    // ouverte : Entrée et Tab valident, Échap annule
    {
      expect(selectKeyAction({ key: "Enter" }, true)).toEqual({ type: "close", commit: true });
      expect(selectKeyAction({ key: "Tab" }, true)).toEqual({ type: "close", commit: true });
      expect(selectKeyAction({ key: "Escape" }, true)).toEqual({ type: "close", commit: false });
    }
    // Espace pendant une saisie fait partie de la recherche
    {
      expect(selectKeyAction({ key: " " }, true, true)).toEqual({ type: "type", char: " " });
      expect(selectKeyAction({ key: "f" }, true)).toEqual({ type: "type", char: "f" });
    }
    // laisse passer les raccourcis Ctrl
    {
      expect(selectKeyAction({ key: "a", ctrlKey: true }, true)).toEqual({ type: "none" });
    }
  });
});

describe("placement de la liste", () => {
  const vp = { w: 1000, h: 800 };

  it("placement de la liste", () => {
    // s'ouvre sous le champ quand il y a la place
    {
      const p = placeList({ left: 100, top: 100, width: 200, height: 32 }, { width: 150, height: 200 }, vp);
      expect(p).toMatchObject({ above: false, top: 136, left: 100, minWidth: 200 });
    }
    // bascule au-dessus près du bas de la fenêtre
    {
      const p = placeList({ left: 100, top: 700, width: 200, height: 32 }, { width: 200, height: 200 }, vp);
      expect(p.above).toBe(true);
      expect(p.top).toBe(700 - 4 - 200);
    }
    // reste dans la fenêtre à droite
    {
      const p = placeList({ left: 900, top: 100, width: 80, height: 32 }, { width: 300, height: 100 }, vp);
      expect(p.left).toBe(1000 - 8 - 300);
    }
  });
});
