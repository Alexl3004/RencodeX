import { describe, it, expect } from "vitest";
import { History, MAX_HISTORY, isHistoryIdle, filesLabel } from "../files/sessionHistory";

describe("History", () => {
  it("History", () => {
    // annuler rend l'état d'avant et empile l'état courant côté « refaire »
    {
      const h = new History<string>();
      h.push("A", "s0");
      h.push("B", "s1");
      const u = h.undo("s2");
      expect(u?.state).toBe("s1");
      expect(u?.label).toBe("B");
      expect(h.canRedo).toBe(true);
      expect(h.redoLabel).toBe("B");
      const r = h.redo("s1");
      expect(r?.state).toBe("s2");
      expect(h.undoLabel).toBe("B");
    }
    // une nouvelle modification vide « refaire »
    {
      const h = new History<number>();
      h.push("A", 0);
      h.undo(1);
      expect(h.canRedo).toBe(true);
      h.push("C", 0);
      expect(h.canRedo).toBe(false);
    }
    // borne la taille : les plus anciennes entrées sont oubliées
    {
      const h = new History<number>(3);
      for (let i = 0; i < 5; i++) h.push(`e${i}`, i);
      expect(h.size).toBe(3);
      expect(h.undo(9)?.state).toBe(4);
      expect(h.undo(9)?.state).toBe(3);
      expect(h.undo(9)?.state).toBe(2);
      expect(h.undo(9)).toBeNull();
      expect(MAX_HISTORY).toBeGreaterThan(0);
    }
    // annuler / refaire à vide → null, sans effet
    {
      const h = new History<number>();
      expect(h.undo(0)).toBeNull();
      expect(h.redo(0)).toBeNull();
      expect(h.canUndo).toBe(false);
    }
    // clear vide tout ; l'id identifie la dernière entrée
    {
      const h = new History<number>();
      const id = h.push("A", 0);
      expect(h.undoId).toBe(id);
      h.push("B", 1);
      expect(h.undoId).not.toBe(id);
      h.clear();
      expect(h.canUndo).toBe(false);
      expect(h.undoId).toBeNull();
    }
  });
});

describe("helpers", () => {
  it("helpers", () => {
    // isHistoryIdle refuse analyse / file / encodage
    {
      expect(isHistoryIdle(["ready", "done", "error"])).toBe(true);
      expect(isHistoryIdle([])).toBe(true);
      for (const s of ["pending", "analysing", "queued", "encoding"]) expect(isHistoryIdle(["ready", s])).toBe(false);
    }
    // filesLabel
    {
      expect(filesLabel(1)).toBe("1 fichier");
      expect(filesLabel(3)).toBe("3 fichiers");
    }
  });
});
