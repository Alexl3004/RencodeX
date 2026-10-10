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

  it("nomme les fichiers source illisibles", () => {
    const s = summarizeDiskReport(report({ unreadable_inputs: 1, unreadable_names: ["film.mkv"] }));
    const line = s.lines.find((l) => l.text.includes("illisible"))!;
    expect(line.text).toBe("1 fichier source illisible ignoré dans l'estimation : film.mkv");
  });

  it("limite la liste des noms et complète par « +N autres »", () => {
    const s = summarizeDiskReport(
      report({ unreadable_inputs: 5, unreadable_names: ["a.mkv", "b.mkv", "c.mkv", "d.mkv", "e.mkv"] }),
    );
    const line = s.lines.find((l) => l.text.includes("illisible"))!;
    expect(line.text).toContain(": a.mkv, b.mkv, c.mkv (+2 autres)");
    expect(line.text).not.toContain("d.mkv");
  });

  it("noms moins nombreux que le compteur : le reste est compté", () => {
    const s = summarizeDiskReport(report({ unreadable_inputs: 3, unreadable_names: ["a.mkv"] }));
    expect(s.lines.find((l) => l.text.includes("illisible"))!.text).toContain(": a.mkv (+2 autres)");
  });
});

// ─── preflightDiskSpace ───────────────────────────────────────────────────────

describe("preflightDiskSpace", () => {
  it("n'envoie au backend que les champs utiles", async () => {
    invokeMock.mockResolvedValue(report());
    await preflightDiskSpace(jobs, vi.fn(), vi.fn());
    expect(invokeMock).toHaveBeenCalledWith("check_disk_space", {
      jobs: [{ input_path: "C:\\in\\a.mkv", output_path: "C:\\out\\a.mkv", video_mode: "encode", crf: 28, preset: "p5", duration_secs: 3600 }],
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

// ─── Durée estimée ────────────────────────────────────────────────────────────

describe("formatApproxDuration", () => {
  it("formate en heures arrondies à 5 min", () => {
    expect(formatApproxDuration(3 * 3600 + 20 * 60 + 40)).toBe("3 h 20");
    expect(formatApproxDuration(3 * 3600 + 2 * 60)).toBe("3 h");
    expect(formatApproxDuration(2 * 3600 + 58 * 60)).toBe("3 h");
  });

  it("formate en minutes sous une heure", () => {
    expect(formatApproxDuration(45 * 60 + 10)).toBe("45 min");
  });

  it("moins d'une minute et valeurs invalides", () => {
    expect(formatApproxDuration(30)).toBe("moins d'une minute");
    expect(formatApproxDuration(NaN)).toBe("");
    expect(formatApproxDuration(-5)).toBe("");
  });
});

describe("summarizeDiskReport — durée", () => {
  const time = {
    expected_secs: 3 * 3600 + 20 * 60,
    pessimistic_secs: 4 * 3600,
    files_used: 8,
    exact_settings: true,
    jobs_counted: 5,
    jobs_skipped: 0,
  };

  it("affiche la durée estimée et son scénario prudent", () => {
    const s = summarizeDiskReport(report({ time }));
    const line = s.lines.find((l) => l.text.startsWith("Durée estimée"))!;
    expect(line.text).toContain("environ 3 h 20");
    expect(line.text).toContain("jusqu'à 4 h");
    expect(line.text).toContain("8 fichiers aux mêmes réglages");
  });

  it("indique les réglages variés et les fichiers non comptés", () => {
    const s = summarizeDiskReport(
      report({ time: { ...time, exact_settings: false, jobs_skipped: 2 } }),
    );
    const line = s.lines.find((l) => l.text.startsWith("Durée estimée"))!;
    expect(line.text).toContain("réglages variés");
    expect(line.text).toContain("2 fichiers non comptés");
  });

  it("explique l'absence d'estimation faute d'historique", () => {
    const s = summarizeDiskReport(report({ time: null }));
    expect(s.lines.some((l) => l.text.includes("pas assez d'historique"))).toBe(true);
  });
});


// ─── Aperçu du lot (panneau « Prêt ») ─────────────────────────────────────────

describe("describeBatchEstimate", () => {
  const batch = (over: Partial<BatchEstimate> = {}): BatchEstimate => ({
    source_bytes: 20 * GB,
    expected_bytes: 10 * GB,
    worst_bytes: 14 * GB,
    ratio: { expected: 0.5, pessimistic: 0.7, sessions_used: 0, files_used: 12, exact_settings: true },
    time: {
      expected_secs: 3 * 3600 + 20 * 60,
      pessimistic_secs: 4 * 3600,
      files_used: 8,
      exact_settings: true,
      jobs_counted: 5,
      jobs_skipped: 0,
    },
    ...over,
  });

  it("donne des libellés courts et des infobulles détaillées", () => {
    const v = describeBatchEstimate(batch());
    expect(v.timeLabel).toBe("≈ 3 h 20");
    expect(v.timeTitle).toContain("Jusqu'à 4 h dans le pire des cas");
    expect(v.timeTitle).toContain("8 fichiers aux mêmes réglages");
    expect(v.sizeLabel).toBe("≈ 10.00 GB");
    expect(v.sizeTitle).toContain("Jusqu'à 14.00 GB dans le pire des cas");
    expect(v.sizeTitle).toContain("12 fichiers aux mêmes réglages");
  });

  it("indique les réglages variés, les sessions et les fichiers non comptés", () => {
    const b = batch();
    b.time = { ...b.time!, exact_settings: false, jobs_skipped: 1 };
    b.ratio = { expected: 0.5, pessimistic: 0.7, sessions_used: 1, files_used: 4, exact_settings: false };
    const v = describeBatchEstimate(b);
    expect(v.timeTitle).toContain("réglages variés");
    expect(v.timeTitle).toContain("1 fichier non compté");
    expect(v.sizeTitle).toContain("d'après 1 session, réglages variés");
  });

  it("sans historique : pas de libellé, une infobulle qui explique pourquoi", () => {
    const v = describeBatchEstimate(batch({ expected_bytes: null, worst_bytes: null, ratio: null, time: null }));
    expect(v.timeLabel).toBeNull();
    expect(v.sizeLabel).toBeNull();
    expect(v.timeTitle).toContain("3 fichiers encodés");
    expect(v.sizeTitle).toContain("aucun historique");
  });
});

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