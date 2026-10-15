import { describe, it, expect } from "vitest";
import {
  DEFAULT_SOURCE_ACTION, DEFAULT_SOURCE_MOVE_DIR, SOURCE_ACTION_OPTIONS,
  isSourceAction, isSourceActionEffective, sanitizeSourceAction, sanitizeSourceMoveDir,
  sourceActionFeedback, canApplySourceLater, isSourceGone, sourceLaterBlockedReason,
  moveDirLabel, laterConfirmText,
} from "../encoding/sourceAction";
import { SOURCE_ACTIONS } from "../types";
import type { FileResult, SourceActionResult, VerifyReport } from "../types";
import { searchEncoding } from "../prefs/sectionsIndex";

describe("valeurs par défaut = comportement actuel", () => {
  it("la source est conservée, le dossier est _originals", () => {
    expect(DEFAULT_SOURCE_ACTION).toBe("keep");
    expect(DEFAULT_SOURCE_MOVE_DIR).toBe("_originals");
  });
});

describe("isSourceAction / sanitizeSourceAction", () => {
  it("accepte exactement les trois actions", () => {
    for (const a of SOURCE_ACTIONS) expect(isSourceAction(a)).toBe(true);
    expect([...SOURCE_ACTIONS]).toEqual(["keep", "move", "trash"]);
  });
  it("refuse tout le reste (dont la suppression définitive)", () => {
    for (const v of ["delete", "remove", "MOVE", "", undefined, null, 1, {}]) {
      expect(isSourceAction(v)).toBe(false);
    }
  });
  it("une valeur absente ou inconnue retombe sur « keep »", () => {
    expect(sanitizeSourceAction("move")).toBe("move");
    expect(sanitizeSourceAction("trash")).toBe("trash");
    expect(sanitizeSourceAction("delete")).toBe("keep");
    expect(sanitizeSourceAction(undefined)).toBe("keep");
  });
  it("les options de l'interface couvrent exactement les actions, dans l'ordre", () => {
    expect(SOURCE_ACTION_OPTIONS.map((o) => o.id)).toEqual([...SOURCE_ACTIONS]);
  });
});

describe("sanitizeSourceMoveDir", () => {
  it("garde une chaîne telle quelle, sans rogner (réglage mis à jour à chaque frappe)", () => {
    expect(sanitizeSourceMoveDir("D:\\Archives")).toBe("D:\\Archives");
    expect(sanitizeSourceMoveDir("mon dossier ")).toBe("mon dossier ");
  });
  it("garde une chaîne vide (Rust retombe alors sur _originals)", () => {
    expect(sanitizeSourceMoveDir("")).toBe("");
  });
  it("absent ou pas une chaîne → _originals", () => {
    expect(sanitizeSourceMoveDir(undefined)).toBe("_originals");
    expect(sanitizeSourceMoveDir(null)).toBe("_originals");
    expect(sanitizeSourceMoveDir(42)).toBe("_originals");
  });
});

describe("isSourceActionEffective", () => {
  it("exige la vérification", () => {
    expect(isSourceActionEffective(false, "move")).toBe(false);
    expect(isSourceActionEffective(false, "trash")).toBe(false);
    expect(isSourceActionEffective(true, "move")).toBe(true);
    expect(isSourceActionEffective(true, "trash")).toBe(true);
  });
  it("« keep » n'est jamais effectif", () => {
    expect(isSourceActionEffective(true, "keep")).toBe(false);
    expect(isSourceActionEffective(false, "keep")).toBe(false);
  });
});

describe("sourceActionFeedback (journal + toast)", () => {
  const base: SourceActionResult = { action: "move", outcome: "moved", message: "Film.mkv : source déplacée vers D:\\_originals." };

  it("déplacée → succès, pictogramme dossier, message repris tel quel", () => {
    const fb = sourceActionFeedback(base);
    expect(fb.level).toBe("success");
    expect(fb.log).toBe("📁 " + base.message);
    expect(fb.toast).toBe(base.message);
  });
  it("corbeille → succès, pictogramme corbeille", () => {
    const fb = sourceActionFeedback({ action: "trash", outcome: "trashed", message: "Film.mkv : source mise à la corbeille." });
    expect(fb.level).toBe("success");
    expect(fb.log.startsWith("🗑 ")).toBe(true);
  });
  it("non faite (vérification pas OK) → avertissement", () => {
    const fb = sourceActionFeedback({ action: "trash", outcome: "kept", message: "Film.mkv : source conservée (la vérification a échoué)." });
    expect(fb.level).toBe("warn");
    expect(fb.log.startsWith("⚠ ")).toBe(true);
  });
  it("impossible → avertissement", () => {
    const fb = sourceActionFeedback({ action: "move", outcome: "failed", message: "Film.mkv : déplacement de la source impossible." });
    expect(fb.level).toBe("warn");
  });
});

describe("recherche dans les réglages", () => {
  it("retrouve l'action sur la source dans Vérification", () => {
    for (const q of ["corbeille", "_originals", "déplacer source", "ranger"]) {
      expect(searchEncoding(q).some((e) => e.tab === "verify" && e.anchor === "Fichier source"), q).toBe(true);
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
  it("propose l'action quand le rapport est OK et la source encore là", () => {
    expect(canApplySourceLater(fileResult())).toBe(true);
    expect(canApplySourceLater(fileResult({ source_action: done("kept") }))).toBe(true);
    expect(canApplySourceLater(fileResult({ source_action: done("failed") }))).toBe(true); // nouvel essai
  });
  it("jamais sur un rapport en avertissement, en échec ou absent", () => {
    expect(canApplySourceLater(fileResult({}, "warning"))).toBe(false);
    expect(canApplySourceLater(fileResult({}, "failed"))).toBe(false);
    expect(canApplySourceLater(fileResult({}, null))).toBe(false);
  });
  it("plus rien à proposer une fois la source déplacée ou à la corbeille", () => {
    expect(canApplySourceLater(fileResult({ source_action: done("moved") }))).toBe(false);
    expect(canApplySourceLater(fileResult({ source_action: done("trashed") }))).toBe(false);
  });
  it("refuse sans sortie connue, sur un fichier non encodé, ou sans résultat", () => {
    expect(canApplySourceLater(fileResult({ path: "" }))).toBe(false);
    expect(canApplySourceLater(fileResult({ status: "error" }))).toBe(false);
    expect(canApplySourceLater(null)).toBe(false);
    expect(canApplySourceLater(undefined)).toBe(false);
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
  it("explique le blocage seulement quand le rapport n'est pas OK", () => {
    expect(sourceLaterBlockedReason(fileResult())).toBeNull();
    expect(sourceLaterBlockedReason(fileResult({}, "warning"))).toMatch(/vérification est OK/);
    expect(sourceLaterBlockedReason(fileResult({}, "failed"))).toMatch(/vérification est OK/);
    expect(sourceLaterBlockedReason(fileResult({ source_action: done("moved") }, "warning"))).toBeNull();
  });
});

describe("moveDirLabel / laterConfirmText", () => {
  it("vide ou guillemets seuls → _originals ; guillemets de « Copier le chemin » retirés", () => {
    expect(moveDirLabel("")).toBe("_originals");
    expect(moveDirLabel('  ""  ')).toBe("_originals");
    expect(moveDirLabel('"D:\\Originaux"')).toBe("D:\\Originaux");
  });
  it("la confirmation nomme la destination, ou la corbeille", () => {
    expect(laterConfirmText("trash", "peu importe")).toMatch(/corbeille/);
    expect(laterConfirmText("move", "")).toContain("_originals");
    expect(laterConfirmText("move", "D:\\Old")).toContain("D:\\Old");
  });
});
