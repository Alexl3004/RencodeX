import { describe, it, expect } from "vitest";
import { DEFAULT_SOURCE_ACTION, DEFAULT_SOURCE_MOVE_DIR, isSourceAction, isSourceActionEffective, sanitizeSourceAction, canApplySourceLater, isSourceGone, sourceLaterBlockedReason } from "../encoding/sourceAction";

import type { FileResult, SourceActionResult, VerifyReport } from "../types";


describe("valeurs par défaut = comportement actuel", () => {
  it("la source est conservée, le dossier est _originals", () => {
    expect(DEFAULT_SOURCE_ACTION).toBe("keep");
    expect(DEFAULT_SOURCE_MOVE_DIR).toBe("_originals");
  });
});

describe("isSourceAction / sanitizeSourceAction", () => {
  it("isSourceAction / sanitizeSourceAction", () => {
    // refuse tout le reste (dont la suppression définitive)
    {
      for (const v of ["delete", "remove", "MOVE", "", undefined, null, 1, {}]) {
        expect(isSourceAction(v)).toBe(false);
      }
    }
    // une valeur absente ou inconnue retombe sur « keep »
    {
      expect(sanitizeSourceAction("move")).toBe("move");
      expect(sanitizeSourceAction("trash")).toBe("trash");
      expect(sanitizeSourceAction("delete")).toBe("keep");
      expect(sanitizeSourceAction(undefined)).toBe("keep");
    }
  });
});


describe("isSourceActionEffective", () => {
  it("isSourceActionEffective", () => {
    // exige la vérification
    {
      expect(isSourceActionEffective(false, "move")).toBe(false);
      expect(isSourceActionEffective(false, "trash")).toBe(false);
      expect(isSourceActionEffective(true, "move")).toBe(true);
      expect(isSourceActionEffective(true, "trash")).toBe(true);
    }
    // « keep » n'est jamais effectif
    {
      expect(isSourceActionEffective(true, "keep")).toBe(false);
      expect(isSourceActionEffective(false, "keep")).toBe(false);
    }
  });
});


// ─── Action après coup depuis le rapport ─────────────────────────────────────

function fileResult(over: Partial<FileResult> = {}, verify: "ok" | "warning" | "failed" | null = "ok"): FileResult {
  return {
    job_id: "j", path: "C:/out/a.mkv", name: "a.mkv", status: "ok",
    original_mb: 100, encoded_mb: 40, duration_secs: 60, encode_secs: 10,
    ...(verify ? { verify: { status: verify, checks: [] } as unknown as VerifyReport } : {}),
    ...over,
  };
}
const done = (outcome: SourceActionResult["outcome"]): SourceActionResult =>
  ({ action: "move", outcome, message: "m" });

describe("canApplySourceLater", () => {
  it("canApplySourceLater", () => {
    // propose l'action quand le rapport est OK et la source encore là
    {
      expect(canApplySourceLater(fileResult())).toBe(true);
      expect(canApplySourceLater(fileResult({ source_action: done("kept") }))).toBe(true);
      expect(canApplySourceLater(fileResult({ source_action: done("failed") }))).toBe(true); // nouvel essai
    }
    // jamais sur un rapport en avertissement, en échec ou absent
    {
      expect(canApplySourceLater(fileResult({}, "warning"))).toBe(false);
      expect(canApplySourceLater(fileResult({}, "failed"))).toBe(false);
      expect(canApplySourceLater(fileResult({}, null))).toBe(false);
    }
    // refuse sans sortie connue, sur un fichier non encodé, ou sans résultat
    {
      expect(canApplySourceLater(fileResult({ path: "" }))).toBe(false);
      expect(canApplySourceLater(fileResult({ status: "error" }))).toBe(false);
      expect(canApplySourceLater(null)).toBe(false);
      expect(canApplySourceLater(undefined)).toBe(false);
    }
  });
});

describe("isSourceGone / sourceLaterBlockedReason", () => {
  it("la source n'est partie que pour moved et trashed", () => {
    expect(isSourceGone(fileResult({ source_action: done("moved") }))).toBe(true);
    expect(isSourceGone(fileResult({ source_action: done("trashed") }))).toBe(true);
    expect(isSourceGone(fileResult({ source_action: done("kept") }))).toBe(false);
    expect(isSourceGone(fileResult({ source_action: done("failed") }))).toBe(false);
    expect(isSourceGone(fileResult())).toBe(false);
    expect(isSourceGone(null)).toBe(false);
  });
});

