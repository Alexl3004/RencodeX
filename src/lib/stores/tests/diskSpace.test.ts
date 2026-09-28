import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mocks Tauri ──────────────────────────────────────────────────────────────
const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

const { preflightDiskSpace, summarizeDiskReport, formatBytes } = await import("../diskSpace");
const { toasts } = await import("../toasts.svelte");

import type { DiskCheckReport, VolumeReport } from "../diskSpace";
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
    // champs volumineux qui ne doivent PAS transiter par l'IPC
    streams: [{ index: 0 }],
  },
] as unknown as EncodeJob[];

beforeEach(() => {
  invokeMock.mockReset();
  toasts.clear();
});

// ─── formatBytes ──────────────────────────────────────────────────────────────

describe("formatBytes", () => {
  it("formate en MB puis GB", () => {
    expect(formatBytes(500 * 1024 * 1024)).toBe("500 MB");
    expect(formatBytes(3 * GB)).toBe("3.00 GB");
  });
});

// ─── summarizeDiskReport ──────────────────────────────────────────────────────

describe("summarizeDiskReport", () => {
  it("décrit l'estimation et chaque volume", () => {
    const s = summarizeDiskReport(report());
    expect(s.level).toBe("ok");
    expect(s.lines[0].text).toContain("5 sessions");
    expect(s.lines[0].text).toContain("50 %");
    expect(s.lines[0].text).toContain("70 %");
    expect(s.details[0]).toContain("C:");
    expect(s.details[0]).toContain("100.00 GB libres");
    expect(s.details[0]).toContain("jusqu'à 28.00 GB");
  });

  it("signale l'absence d'historique", () => {
    const s = summarizeDiskReport(report({ ratio: null }));
    expect(s.lines[0].text).toContain("Aucun historique");
  });

  it("gère un espace libre illisible", () => {
    const s = summarizeDiskReport(
      report({ level: "unknown", volumes: [volume({ free_bytes: null, level: "unknown" })] }),
    );
    expect(s.details[0]).toContain("illisible");
  });

  it("logge en error un volume insuffisant et en warn un volume juste", () => {
    const s = summarizeDiskReport(
      report({
        level: "insufficient",
        volumes: [volume({ level: "tight" }), volume({ volume: "D:", dir: "D:\\o", level: "insufficient" })],
      }),
    );
    const levels = s.lines.filter((l) => l.text.startsWith("Espace disque")).map((l) => l.level);
    expect(levels).toEqual(["warn", "error"]);
  });

  it("indique quand l'estimation vient de fichiers à réglages identiques", () => {
    const s = summarizeDiskReport(
      report({ ratio: { expected: 0.4, pessimistic: 0.5, sessions_used: 0, files_used: 12, exact_settings: true } }),
    );
    expect(s.lines[0].text).toContain("12 fichiers encodés avec les mêmes réglages");
  });

  it("mentionne les fichiers source illisibles", () => {
    const s = summarizeDiskReport(report({ unreadable_inputs: 2 }));
    expect(s.lines.some((l) => l.text.includes("2 fichiers source illisibles"))).toBe(true);
  });
});

// ─── preflightDiskSpace ───────────────────────────────────────────────────────

describe("preflightDiskSpace", () => {
  it("n'envoie au backend que les champs utiles", async () => {
    invokeMock.mockResolvedValue(report());
    await preflightDiskSpace(jobs, vi.fn(), vi.fn());
    expect(invokeMock).toHaveBeenCalledWith("check_disk_space", {
      jobs: [{ input_path: "C:\\in\\a.mkv", output_path: "C:\\out\\a.mkv", video_mode: "encode", crf: 28, preset: "p5" }],
    });
  });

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

  it("insufficient : ne bloque pas si le dialogue est indisponible", async () => {
    invokeMock.mockResolvedValue(
      report({ level: "insufficient", volumes: [volume({ level: "insufficient" })] }),
    );
    const ask = vi.fn().mockRejectedValue(new Error("dialog off"));
    const log = vi.fn();
    expect(await preflightDiskSpace(jobs, log, ask)).toBe(true);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("dialog off"), "warn");
  });

  it("unknown : n'interrompt jamais", async () => {
    invokeMock.mockResolvedValue(
      report({ level: "unknown", ratio: null, volumes: [volume({ level: "unknown" })] }),
    );
    const ask = vi.fn();
    expect(await preflightDiskSpace(jobs, vi.fn(), ask)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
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