import { describe, it, expect } from "vitest";
import {
  DEFAULT_SOURCE_ACTION, DEFAULT_SOURCE_MOVE_DIR, SOURCE_ACTION_OPTIONS,
  isSourceAction, isSourceActionEffective, sanitizeSourceAction, sanitizeSourceMoveDir,
  sourceActionFeedback,
} from "../encoding/sourceAction";
import { SOURCE_ACTIONS } from "../types";
import type { SourceActionResult } from "../types";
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
