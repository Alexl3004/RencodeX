import { describe, expect, it } from "vitest";
import { cueWindow, indexAt, rowTop, scrollToRow } from "../cueListWindow";

const base = { total: 100, scrollTop: 0, viewH: 280, rowH: 28, expanded: null as number | null, expandedH: 0, overscan: 0 };

describe("fenêtrage de la liste des répliques", () => {
  it("fenêtrage de la liste des répliques", () => {
    // sans ligne ouverte : lignes régulières
    {
      expect(cueWindow(base)).toEqual({ start: 0, end: 11, padTop: 0, padBottom: 89 * 28 });
      expect(indexAt(base, 57)).toBe(2);
    }
    // ligne ouverte : les suivantes sont décalées de la hauteur de l'éditeur
    {
      const i = { ...base, expanded: 5, expandedH: 200 };
      expect(rowTop(i, 5)).toBe(140);
      expect(rowTop(i, 6)).toBe(140 + 28 + 200);
      expect(indexAt(i, 150)).toBe(5);
      expect(indexAt(i, 300)).toBe(5);
      expect(indexAt(i, 368)).toBe(6);
      const w = cueWindow({ ...i, scrollTop: 0 });
      expect(w.start).toBe(0);
      expect(w.padTop + w.padBottom + (rowTop(i, w.end) - rowTop(i, w.start))).toBe(100 * 28 + 200);
    }
    // fait défiler pour montrer toute la ligne ouverte
    {
      const i = { ...base, expanded: 20, expandedH: 200 };
      expect(scrollToRow(i, 20)).toBe(rowTop(i, 20) + 228 - 280);
      expect(scrollToRow({ ...i, scrollTop: 560 }, 20)).toBeNull();
      expect(scrollToRow({ ...i, scrollTop: 1000 }, 3)).toBe(84);
    }
  });
});
