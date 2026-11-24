import { describe, it, expect } from "vitest";
import { tableKeyBlocked, FILE_LIST_ATTR, type NavTarget } from "../selection";

// Faux nœud : `matches` = sélecteurs simples auxquels il répond ; `closest` remonte les parents et renvoie
// le premier nœud dont un des sélecteurs (liste séparée par des virgules) correspond.
class FakeEl implements NavTarget {
  constructor(public matches: string[], public parent: FakeEl | null = null) {}
  closest(selector: string): FakeEl | null {
    const wanted = selector.split(",").map((s) => s.trim());
    for (let n: FakeEl | null = this; n; n = n.parent) {
      if (n.matches.some((m) => wanted.includes(m))) return n;
    }
    return null;
  }
}

const fileList = new FakeEl(['[role="listbox"]', `[${FILE_LIST_ATTR}]`]);
const row = new FakeEl(['[role="option"]'], fileList);
const rowButton = new FakeEl(["button"], row);
const rowInput = new FakeEl(["input"], row);

describe("tableKeyBlocked", () => {
  it("tableKeyBlocked", () => {
    // ne bloque pas une ligne de la liste de fichiers (role=option dans le listbox de la table)
    {
      for (const key of ["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " ", "Enter"]) {
        expect(tableKeyBlocked(row, key, false)).toBe(false);
      }
    }
    // ne bloque pas le conteneur de la liste lui-même
    {
      expect(tableKeyBlocked(fileList, "ArrowDown", false)).toBe(false);
    }
    // bloque le renommage inline (champ dans une ligne)
    {
      expect(tableKeyBlocked(rowInput, "ArrowDown", false)).toBe(true);
    }
    // bloque les touches d'une liste déroulante (<Select>, role=combobox), comme un <select> natif
    {
      const combo = new FakeEl(['[role="combobox"]', "button"]);
      for (const key of ["ArrowDown", "ArrowUp", "Home", "End", " "]) {
        expect(tableKeyBlocked(combo, key, false)).toBe(true);
      }
    }
    // bloque Espace sur un bouton d'une ligne, mais pas les flèches
    {
      expect(tableKeyBlocked(rowButton, " ", false)).toBe(true);
      expect(tableKeyBlocked(rowButton, "ArrowDown", false)).toBe(false);
    }
    // ne bloque pas Espace sur une tuile de la grille (un bouton qui EST le fichier), mais bien sur un bouton hors liste
    {
      const grid = new FakeEl(['[role="group"]', `[${FILE_LIST_ATTR}]`]);
      const tile = new FakeEl(["button", "[data-file-path]"], grid);
      expect(tableKeyBlocked(tile, " ", false)).toBe(false);
      expect(tableKeyBlocked(new FakeEl(["button", "[data-file-path]"]), " ", false)).toBe(true);
    }
    // bloque un autre listbox (ex. palette de commandes)
    {
      const palette = new FakeEl(['[role="listbox"]']);
      const item = new FakeEl(['[role="option"]'], palette);
      expect(tableKeyBlocked(item, "ArrowDown", false)).toBe(true);
    }
    // bloque tout si une fenêtre ou un menu est ouvert
    {
      expect(tableKeyBlocked(row, "ArrowDown", true)).toBe(true);
    }
    // ne bloque pas sans cible (focus sur le body)
    {
      expect(tableKeyBlocked(null, "ArrowDown", false)).toBe(false);
    }
  });
});
