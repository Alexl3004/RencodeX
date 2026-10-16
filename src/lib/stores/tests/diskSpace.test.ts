import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mocks Tauri ──────────────────────────────────────────────────────────────
const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

const { preflightDiskSpace, summarizeDiskReport, formatBytes, formatApproxDuration, describeBatchEstimate, estimateBatch } = await import("../encoding/diskSpace");
const { toasts } = await import("../app/toasts.svelte");

import type { BatchEstimate, DiskCheckReport, VolumeReport } from "../encoding/diskSpace";
import type { EncodeJob } from "../types";

const GB = 1024 ** 3;

function volume(overrides: Partial<VolumeReport> = {}): VolumeReport {
  return {
    volume: "C:",
    dir: "C:\\Videos",
    free_bytes: 100 * GB,
    jobs: 2,
    source_bytes: 40 * GB,
    expected_bytes: 20 * GB,
    worst_bytes: 28 * GB,
    level: "ok",
    ...overrides,
  };
}

function report(overrides: Partial<DiskCheckReport> = {}): DiskCheckReport {
  return {
    level: "ok",
    volumes: [volume()],
    ratio: { expected: 0.5, pessimistic: 0.7, sessions_used: 5, files_used: 20 },
    margin_bytes: 2 * GB,
    unreadable_inputs: 0,
    ...overrides,
  };
}

const jobs = [
  {
    job_id: "1",
    input_path: "C:\\in\\a.mkv",
    output_path: "C:\\out\\a.mkv",
    video_mode: "encode",
    crf: 28,
    preset: "p5",
    duration_secs: 3600,
    // champs volumineux qui ne doivent PAS transiter par l'IPC
    streams: [{ index: 0 }],
  },
] as unknown as EncodeJob[];

beforeEach(() => {
  invokeMock.mockReset();
  toasts.clear();
});

// ─── formatBytes ──────────────────────────────────────────────────────────────


// ─── summarizeDiskReport ──────────────────────────────────────────────────────


// ─── preflightDiskSpace ───────────────────────────────────────────────────────

describe("preflightDiskSpace", () => {
  it("ok : démarre sans dialogue ni toast", async () => {
    invokeMock.mockResolvedValue(report());
    const ask = vi.fn();
    const log = vi.fn();
    expect(await preflightDiskSpace(jobs, log, ask)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    expect(toasts.items).toHaveLength(0);
    expect(log).toHaveBeenCalled();
  });

  it("tight : avertit par toast mais démarre", async () => {
    invokeMock.mockResolvedValue(report({ level: "tight", volumes: [volume({ level: "tight" })] }));
    const ask = vi.fn();
    expect(await preflightDiskSpace(jobs, vi.fn(), ask)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    expect(toasts.items).toHaveLength(1);
    expect(toasts.items[0].type).toBe("warn");
  });

  it("insufficient : demande confirmation, renonce si refus", async () => {
    invokeMock.mockResolvedValue(
      report({ level: "insufficient", volumes: [volume({ level: "insufficient" })] }),
    );
    const ask = vi.fn().mockResolvedValue(false);
    const log = vi.fn();
    expect(await preflightDiskSpace(jobs, log, ask)).toBe(false);
    expect(ask).toHaveBeenCalledOnce();
    expect(ask.mock.calls[0][0]).toContain("insuffisant");
    expect(log).toHaveBeenCalledWith(expect.stringContaining("annulé"), "warn");
  });

  it("insufficient : démarre si l'utilisateur confirme", async () => {
    invokeMock.mockResolvedValue(
      report({ level: "insufficient", volumes: [volume({ level: "insufficient" })] }),
    );
    expect(await preflightDiskSpace(jobs, vi.fn(), vi.fn().mockResolvedValue(true))).toBe(true);
  });

  it("erreur backend : log un warn et laisse démarrer", async () => {
    invokeMock.mockRejectedValue("boom");
    const log = vi.fn();
    expect(await preflightDiskSpace(jobs, log, vi.fn())).toBe(true);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("boom"), "warn");
  });

  it("réponse inattendue (undefined) : laisse démarrer", async () => {
    invokeMock.mockResolvedValue(undefined);
    expect(await preflightDiskSpace(jobs, vi.fn(), vi.fn())).toBe(true);
  });
});

// ─── Durée estimée ────────────────────────────────────────────────────────────



// ─── Aperçu du lot (panneau « Prêt ») ─────────────────────────────────────────

describe("estimateBatch", () => {
  const input = [{ size_mb: 1000, video_mode: "encode", crf: 28, preset: "p5", duration_secs: 3600 }];

  it("n'appelle pas le backend pour un lot vide", async () => {
    invokeMock.mockReset();
    expect(await estimateBatch([])).toBeNull();
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("appelle estimate_batch avec les jobs", async () => {
    invokeMock.mockReset();
    const res = { source_bytes: 1, expected_bytes: null, worst_bytes: null, ratio: null, time: null };
    invokeMock.mockResolvedValue(res);
    expect(await estimateBatch(input)).toEqual(res);
    expect(invokeMock).toHaveBeenCalledWith("estimate_batch", { jobs: input });
  });

  it("renvoie null (sans lever) si le backend échoue ou répond n'importe quoi", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    invokeMock.mockReset();
    invokeMock.mockRejectedValue(new Error("boom"));
    expect(await estimateBatch(input)).toBeNull();
    invokeMock.mockResolvedValue({ nope: true });
    expect(await estimateBatch(input)).toBeNull();
    warn.mockRestore();
  });
});