import { describe, it, expect } from "vitest";
import { FILE_COLUMNS, SORT_KEY_LABELS, ariaSortFor, sortHint } from "#lib/fileTable/columns";
import { isSortKey, nextSort, type SortState } from "#lib/fileTable/sortFilter";

describe("colonnes de la liste", () => {
  it("colonnes de la liste", () => {
    // chaque colonne pointe vers une clé de tri valide et libellée
    {
      for (const c of FILE_COLUMNS) {
        expect(isSortKey(c.sortKey)).toBe(true);
        expect(SORT_KEY_LABELS[c.sortKey]).toBeTruthy();
      }
    }
    // les ids de colonnes sont uniques
    {
      expect(new Set(FILE_COLUMNS.map((c) => c.id)).size).toBe(FILE_COLUMNS.length);
    }
    // aria-sort : seule la colonne triée porte un sens
    {
      const s: SortState = { key: "size", dir: "desc" };
      expect(ariaSortFor(s, "size")).toBe("descending");
      expect(ariaSortFor(s, "name")).toBe("none");
      expect(ariaSortFor({ key: "name", dir: "asc" }, "name")).toBe("ascending");
      expect(ariaSortFor({ key: null, dir: "asc" }, "name")).toBe("none");
    }
    // l'infobulle annonce l'effet du prochain clic, en accord avec nextSort
    {
      const name = FILE_COLUMNS[0];
      let s: SortState = { key: null, dir: "asc" };
      expect(sortHint(s, name)).toBe("Trier par nom");
      s = nextSort(s, "name");
      expect(sortHint(s, name)).toContain("croissant. Cliquer pour trier en décroissant");
      s = nextSort(s, "name");
      expect(sortHint(s, name)).toContain("Cliquer pour retirer le tri");
      s = nextSort(s, "name");
      expect(s.key).toBeNull();
    }
  });
});
