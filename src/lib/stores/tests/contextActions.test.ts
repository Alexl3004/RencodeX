import { describe, expect, it } from "vitest";
import { canEncodeOnly, fileStateActions } from "../../fileTable/contextActions";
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
