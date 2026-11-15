import { describe, it, expect } from "vitest";
import { batchDetail, batchDetailHeading } from "../encoding/batchDetail";

const f = (path: string, status: string, error_msg: string | null = null) => ({ path, status, error_msg }) as never;
const files = [f("a", "done"), f("b", "queued"), f("c", "encoding"), f("d", "error", "boom"), f("e", "queued"), f("g", "ready")];
const nameOf = (x: { path: string }) => x.path.toUpperCase();
const reasonOf = (x: { error_msg?: string | null }) => x.error_msg ?? null;

describe("batchDetail (audit UI C-6)", () => {
  it("batchDetail (audit UI C-6)", () => {
    // ordonne en cours, en attente puis erreurs, et ignore terminés et prêts hors de la liste
    {
      const d = batchDetail(files, nameOf, reasonOf);
      expect(d.rows.map((r) => r.name)).toEqual(["C", "B", "E", "D"]);
      expect([d.running, d.queued, d.errors, d.done]).toEqual([1, 2, 1, 1]);
    }
    // ne porte la cause que sur les erreurs
    {
      const d = batchDetail(files, nameOf, reasonOf);
      expect(d.rows.map((r) => r.reason)).toEqual([null, null, null, "boom"]);
    }
    // tronque à la limite et compte le reste
    {
      const many = Array.from({ length: 5 }, (_, i) => f(`q${i}`, "queued"));
      const d = batchDetail(many, nameOf, reasonOf, 3);
      expect(d.rows).toHaveLength(3);
      expect(d.hidden).toBe(2);
      expect(d.queued).toBe(5); // les compteurs portent sur tout le lot, pas sur les lignes affichées
    }
    // en-tête : omet les zéros et accorde le pluriel
    {
      expect(batchDetailHeading({ running: 1, queued: 3, done: 2, errors: 1 })).toBe("1 en cours · 3 en attente · 2 terminés · 1 erreur");
      expect(batchDetailHeading({ running: 0, queued: 0, done: 1, errors: 0 })).toBe("1 terminé");
    }
  });
});
