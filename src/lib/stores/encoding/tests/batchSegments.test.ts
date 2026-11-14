import { describe, expect, it } from "vitest";
import { batchSegments, segmentKind, segmentsSummary } from "../batchSegments";

const f = (status: Parameters<typeof segmentKind>[0]) => ({ status });

describe("batchSegments", () => {
  it("batchSegments", () => {
    // classe chaque statut
    {
      expect(["pending", "analysing", "ready", "queued"].map((s) => segmentKind(s as never))).toEqual(["wait", "wait", "wait", "wait"]);
      expect(segmentKind("encoding")).toBe("run");
      expect(segmentKind("done")).toBe("done");
      expect(segmentKind("error")).toBe("error");
      expect(segmentKind("skipped")).toBe("stopped");
      expect(segmentKind("cancelled")).toBe("stopped");
    }
    // garde un segment par fichier, dans l'ordre, sous le seuil
    {
      const segs = batchSegments([f("done"), f("encoding"), f("ready")]);
      expect(segs).toEqual([
        { kind: "done", weight: 1 },
        { kind: "run", weight: 1 },
        { kind: "wait", weight: 1 },
      ]);
    }
    // regroupe par état au-delà du seuil, dans l'ordre du parcours
    {
      const files = [f("ready"), f("done"), f("error"), f("ready"), f("done")];
      expect(batchSegments(files, 4)).toEqual([
        { kind: "done", weight: 2 },
        { kind: "error", weight: 1 },
        { kind: "wait", weight: 2 },
      ]);
    }
    // liste vide → aucun segment
    {
      expect(batchSegments([])).toEqual([]);
    }
    // résume les comptes
    {
      expect(segmentsSummary([f("done"), f("done"), f("encoding"), f("queued")])).toBe("2 terminés · 1 en cours · 1 en attente");
    }
  });
});
