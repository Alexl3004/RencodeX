import { describe, expect, it } from "vitest";
import {
  canEncodeOnly, fileStateActions, batchOf, revealTargets, stateActionOfShortcut,
  STATE_ACTION_SHORTCUT, REVEAL_MAX_FOLDERS, type BatchFile,
} from "../../fileTable/contextActions";
import type { AppFile, FileResult } from "../types";

type F = Pick<AppFile, "status" | "error_msg" | "skip_reason" | "result" | "video_copy">;
const ctx = { encoding: false, paused: false, canMoveFirst: true };
const ids = (f: F, c = ctx) => fileStateActions(f, c).map((a) => a.id);
const res = (over: Partial<FileResult> = {}): FileResult => ({
  job_id: "j", path: "C:\\o\\a.mkv", name: "a", status: "ok", original_mb: 100, encoded_mb: 50,
  duration_secs: 1, encode_secs: 1, ...over,
});

describe("fileStateActions", () => {
  it("prêt : encoder ce fichier ; grisé pendant un lot", () => {
    expect(ids({ status: "ready" })).toEqual(["encode"]);
    expect(fileStateActions({ status: "ready" }, { ...ctx, encoding: true })[0].disabled).toBeTruthy();
  });
  it("annulé : relancer", () => {
    const a = fileStateActions({ status: "cancelled" }, ctx);
    expect(a.map((x) => x.id)).toEqual(["encode"]);
    expect(a[0].label).toMatch(/Relancer/);
  });
  it("en file : tête de file seulement si possible", () => {
    expect(ids({ status: "queued" })).toEqual(["move-first"]);
    expect(ids({ status: "queued" }, { ...ctx, canMoveFirst: false })).toEqual([]);
  });
  it("en cours : pause / passer / annuler, puis reprendre quand en pause", () => {
    expect(ids({ status: "encoding" }, { ...ctx, encoding: true })).toEqual(["pause", "skip-current", "cancel-all"]);
    const p = fileStateActions({ status: "encoding" }, { encoding: true, paused: true, canMoveFirst: false });
    expect(p.map((x) => x.id)).toEqual(["resume", "skip-current", "cancel-all"]);
    expect(p[1].disabled).toBeTruthy();
    expect(p[2].danger).toBe(true);
  });
  it("terminé : destination, rapport, copie du chemin", () => {
    expect(ids({ status: "done", result: res() })).toEqual(["open-output", "copy-output-path"]);
    const withVerify = res({ verify: { status: "ok", checks: [] } as unknown as FileResult["verify"] });
    expect(ids({ status: "done", result: withVerify })).toEqual(["open-output", "report", "copy-output-path"]);
  });
  it("terminé en défaut : propose le ré-encodage", () => {
    const heavy = res({ encoded_mb: 150, verify: { status: "ok", checks: [] } as unknown as FileResult["verify"] });
    expect(ids({ status: "done", result: heavy })).toEqual(["open-output", "report", "reencode", "copy-output-path"]);
  });
  it("terminé sans chemin de sortie : pas d'ouverture", () => {
    expect(ids({ status: "done", result: res({ path: "" }) })).toEqual([]);
  });
  it("échec d'encodage : réessayer, erreur, copie ; erreur d'analyse : rien", () => {
    expect(ids({ status: "error", error_msg: "x" })).toEqual(["retry", "error-view", "error-copy"]);
    expect(ids({ status: "error" })).toEqual([]);
  });
  it("ignoré : réessayer (sortie existante) ou encoder (passé à la main)", () => {
    expect(ids({ status: "skipped", skip_reason: "Sortie déjà existante" })).toEqual(["retry"]);
    expect(ids({ status: "skipped" })).toEqual(["encode"]);
  });
  it("analyse en cours : rien", () => {
    expect(ids({ status: "pending" })).toEqual([]);
    expect(ids({ status: "analysing" })).toEqual([]);
  });
});

describe("canEncodeOnly", () => {
  it("prêt, annulé, ignoré à la main", () => {
    expect(canEncodeOnly({ status: "ready" })).toBe(true);
    expect(canEncodeOnly({ status: "cancelled" })).toBe(true);
    expect(canEncodeOnly({ status: "skipped" })).toBe(true);
    expect(canEncodeOnly({ status: "skipped", skip_reason: "r" })).toBe(false);
    expect(canEncodeOnly({ status: "done" })).toBe(false);
    expect(canEncodeOnly({ status: "queued" })).toBe(false);
  });
});

// ─── Sélection multiple ─────────────────────────────────────────────────────

const bf = (path: string, over: Partial<BatchFile> = {}): BatchFile => ({ path, status: "ready", ...over });
const A = (f: F, batch: BatchFile[], c = ctx) => fileStateActions(f, { ...c, batch });

describe("fileStateActions — sélection multiple", () => {
  it("moins de 2 fichiers : comportement du fichier seul", () => {
    expect(A({ status: "error", error_msg: "x" }, []).map((a) => a.id)).toEqual(["retry", "error-view", "error-copy"]);
    expect(A({ status: "error", error_msg: "x" }, [bf("a", { status: "error", error_msg: "x" })])[0].label).toBe("Réessayer ce fichier");
  });

  it("échecs : « Réessayer (N) » remplace « Réessayer ce fichier », avec les chemins visés", () => {
    const batch = [
      bf("a", { status: "error", error_msg: "x" }),
      bf("b", { status: "error", error_msg: "y" }),
      bf("c", { status: "skipped", skip_reason: "Sortie déjà existante" }),
      bf("d", { status: "error" }), // erreur d'analyse : non relançable
    ];
    const a = A({ status: "error", error_msg: "x" }, batch);
    expect(a.map((x) => x.id)).toEqual(["retry", "error-view", "error-copy"]);
    expect(a[0].label).toBe("Réessayer (3)");
    expect(a[0].paths).toEqual(["a", "b", "c"]);
  });

  it("annulés : « Relancer (N) » ; prêts : « Encoder (N) » ; mélange : « Encoder / relancer (N) »", () => {
    const lab = (batch: BatchFile[]) => A({ status: "ready" }, batch).find((x) => x.id === "encode")?.label;
    expect(lab([bf("a"), bf("b")])).toBe("Encoder (2)");
    expect(lab([bf("a", { status: "cancelled" }), bf("b", { status: "cancelled" })])).toBe("Relancer (2)");
    expect(lab([bf("a"), bf("b", { status: "cancelled" }), bf("c", { status: "skipped" })])).toBe("Encoder / relancer (3)");
  });

  it("terminés : « Ouvrir la destination (N) » ne compte que ceux qui ont une sortie", () => {
    const batch = [
      bf("a", { status: "done", result: res({ path: "C:\\o\\a.mkv" }) }),
      bf("b", { status: "done", result: res({ path: "C:\\o\\b.mkv" }) }),
      bf("c", { status: "done", result: res({ path: "" }) }),
    ];
    const a = A({ status: "done", result: res() }, batch);
    expect(a.map((x) => x.id)).toEqual(["open-output", "copy-output-path"]);
    expect(a[0].label).toBe("Ouvrir la destination (2)");
    expect(a[0].paths).toEqual(["a", "b"]);
  });

  it("fichier cliqué terminé, lot avec des échecs : les actions du lot passent en tête", () => {
    const batch = [
      bf("a", { status: "done", result: res() }),
      bf("b", { status: "error", error_msg: "x" }),
      bf("c", { status: "error", error_msg: "y" }),
    ];
    const ids = A({ status: "done", result: res() }, batch).map((x) => x.id);
    expect(ids).toEqual(["retry", "open-output", "copy-output-path"]);
  });

  it("pendant un encodage : encoder / réessayer grisés, ouvrir reste disponible", () => {
    const batch = [
      bf("a", { status: "error", error_msg: "x" }),
      bf("b", { status: "cancelled" }),
      bf("c", { status: "done", result: res() }),
    ];
    const a = A({ status: "error", error_msg: "x" }, batch, { ...ctx, encoding: true });
    const by = Object.fromEntries(a.map((x) => [x.id, x]));
    expect(by["encode"].disabled).toBeTruthy();
    expect(by["retry"].disabled).toBeTruthy();
    expect(by["open-output"].disabled).toBeUndefined();
  });

  it("les actions propres au fichier en cours restent celles du fichier cliqué", () => {
    const batch = [bf("a", { status: "encoding" }), bf("b", { status: "cancelled" })];
    const ids = A({ status: "encoding" }, batch, { ...ctx, encoding: true }).map((x) => x.id);
    expect(ids).toEqual(["encode", "pause", "skip-current", "cancel-all"]);
  });
});

describe("batchOf", () => {
  const files = [{ path: "a" }, { path: "b" }, { path: "c" }];
  it("réunit les ensembles de sélection quand le fichier cliqué en fait partie", () => {
    expect(batchOf(files[0], files, new Set(["a"]), new Set(["c"])).map((f) => f.path)).toEqual(["a", "c"]);
  });
  it("aucun lot si le fichier n'est pas sélectionné, ou s'il est seul", () => {
    expect(batchOf(files[1], files, new Set(["a", "c"]))).toEqual([]);
    expect(batchOf(files[0], files, new Set(["a"]))).toEqual([]);
  });
  it("ignore les chemins qui ne sont plus dans la liste", () => {
    expect(batchOf(files[0], files, new Set(["a", "zzz"]))).toEqual([]);
  });
});

describe("revealTargets", () => {
  it("un seul fichier par dossier (casse et séparateurs ignorés)", () => {
    const r = revealTargets(["C:\\Out\\a.mkv", "c:/out/b.mkv", "C:\\Out\\Sub\\c.mkv"]);
    expect(r.targets).toEqual(["C:\\Out\\a.mkv", "C:\\Out\\Sub\\c.mkv"]);
    expect(r.skipped).toBe(0);
  });
  it("plafonne le nombre de fenêtres et compte les dossiers ignorés", () => {
    const paths = Array.from({ length: REVEAL_MAX_FOLDERS + 3 }, (_, i) => `D:\\d${i}\\f.mkv`);
    const r = revealTargets(paths);
    expect(r.targets).toHaveLength(REVEAL_MAX_FOLDERS);
    expect(r.skipped).toBe(3);
  });
  it("liste vide", () => {
    expect(revealTargets([])).toEqual({ targets: [], skipped: 0 });
  });
});

describe("raccourcis des actions d'état", () => {
  it("chaque action d'état à raccourci retrouve son action", () => {
    for (const [action, sc] of Object.entries(STATE_ACTION_SHORTCUT)) {
      expect(stateActionOfShortcut(sc!)).toBe(action);
    }
    expect(stateActionOfShortcut("file-info")).toBeNull();
  });
});
