import { describe, expect, it } from "vitest";
import type { EncodeSummary, FileResult, VerifyReport } from "../../types";
import { summarizeBatch, fileDoneLog } from "../batchOutcome";
import { buildBatchSummary } from "../batchSummary";
import { estimateBatchGain, summarize } from "../progressView";
import { isSuspect, isTruncated, isUsable } from "../resultVerdict";
import { bilan, doneRatio } from "../../../encoding/renderModel";

const cut: VerifyReport = { status: "failed", checks: [{ id: "duration", status: "failed", message: "Sortie 4 s, source 24 min" }] } as VerifyReport;
const res = (path: string, over: Partial<FileResult> = {}): FileResult =>
  ({ job_id: path, path, name: path, status: "ok", original_mb: 100, encoded_mb: 50, duration_secs: 60, encode_secs: 6, ...over }) as FileResult;
const good = res("bon.mkv");
const bad = res("coupe.mkv", { encoded_mb: 1, verify: cut });

describe("sortie coupée (ALE-145)", () => {
  it("un seul verdict", () => {
    expect([isUsable(good), isSuspect(good)]).toEqual([true, false]);
    expect([isUsable(bad), isSuspect(bad), isTruncated(bad)]).toEqual([false, true, true]);
    expect(isUsable(res("x", { status: "error" }))).toBe(false);
    expect(isUsable(res("x", { verify: { status: "warning", checks: [] } as VerifyReport }))).toBe(true);
  });
  it("barre du bas, synthèse et journal disent la même chose", () => {
    const s = { files: [good, bad], total_original_mb: 100, total_encoded_mb: 50, total_secs: 12 } as EncodeSummary;
    const bar = summarize(s);
    const end = buildBatchSummary(s);
    const log = summarizeBatch(s, 2);
    expect([bar.okCount, bar.suspect.length, bar.allOk]).toEqual([1, 1, false]);
    expect([end.okCount, end.suspectCount, end.errorCount]).toEqual([1, 1, 0]);
    expect(end.rows[0]).toMatchObject({ kind: "suspect", detail: "La source est peut-être incomplète", savedMb: 0 });
    expect([log.ok, log.suspect, log.logLevel]).toEqual([1, 1, "warn"]);
    expect(log.logMsg).toContain("1/2 réussi, 1 à vérifier");
    expect(fileDoneLog(bad as never, false)).toMatchObject({ level: "warn" });
  });
  it("ne compte ni dans l'économie ni dans les moyennes", () => {
    const files = [good, bad].map((r) => ({ path: r.path, status: "done", size_mb: 100, result: r })) as never[];
    expect(doneRatio(files)).toBe(0.5);
    expect(bilan(files).savedMb).toBe(50);
    expect(estimateBatchGain(files)?.avgRatio).toBe(0.5);
  });
});
