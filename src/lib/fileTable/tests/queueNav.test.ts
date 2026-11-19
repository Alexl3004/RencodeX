import { describe, expect, it } from "vitest";
import { encodingPath, needsReview, neighborPath, nextReviewPath } from "../queueNav";
import type { AppFile } from "../../stores/types";

type F = Pick<AppFile, "path" | "status" | "result">;
const f = (path: string, status: AppFile["status"] = "ready", verify?: "ok" | "warning" | "failed"): F =>
  ({ path, status, result: verify ? ({ verify: { status: verify } } as unknown as AppFile["result"]) : undefined });

describe("neighborPath", () => {
  const files = [f("a"), f("b"), f("c")];
  it("rend le voisin au-dessus / en dessous, null en bout de liste ou sans fichier", () => {
    expect(neighborPath(files, "b", -1)).toBe("a");
    expect(neighborPath(files, "b", 1)).toBe("c");
    expect(neighborPath(files, "a", -1)).toBeNull();
    expect(neighborPath(files, "c", 1)).toBeNull();
    expect(neighborPath(files, null, 1)).toBeNull();
    expect(neighborPath(files, "zz", 1)).toBeNull();
  });
});

describe("needsReview", () => {
  it("erreur, ignoré, vérification en avertissement ou échec ; pas un fichier prêt ou encodé sans souci", () => {
    expect(needsReview(f("a", "error"))).toBe(true);
    expect(needsReview(f("a", "skipped"))).toBe(true);
    expect(needsReview(f("a", "done", "warning"))).toBe(true);
    expect(needsReview(f("a", "done", "failed"))).toBe(true);
    expect(needsReview(f("a", "done", "ok"))).toBe(false);
    expect(needsReview(f("a", "done"))).toBe(false);
    expect(needsReview(f("a", "ready"))).toBe(false);
  });
});

describe("nextReviewPath", () => {
  const files = [f("a"), f("b", "error"), f("c"), f("d", "done", "warning"), f("e")];
  it("avance et recule en bouclant", () => {
    expect(nextReviewPath(files, "a", 1)).toBe("b");
    expect(nextReviewPath(files, "b", 1)).toBe("d");
    expect(nextReviewPath(files, "d", 1)).toBe("b");
    expect(nextReviewPath(files, "c", -1)).toBe("b");
    expect(nextReviewPath(files, "b", -1)).toBe("d");
  });
  it("sans fichier de départ : le premier (ou le dernier) à revoir", () => {
    expect(nextReviewPath(files, null, 1)).toBe("b");
    expect(nextReviewPath(files, null, -1)).toBe("d");
    expect(nextReviewPath(files, "inconnu", 1)).toBe("b");
  });
  it("un seul fichier à revoir : y reste ; aucun : null", () => {
    expect(nextReviewPath([f("a"), f("b", "error")], "b", 1)).toBe("b");
    expect(nextReviewPath([f("a"), f("b")], "a", 1)).toBeNull();
    expect(nextReviewPath([], null, 1)).toBeNull();
  });
});

describe("encodingPath", () => {
  it("rend le fichier en cours d'encodage, ou null", () => {
    expect(encodingPath([f("a", "done"), f("b", "encoding"), f("c", "queued")])).toBe("b");
    expect(encodingPath([f("a", "ready")])).toBeNull();
  });
});
