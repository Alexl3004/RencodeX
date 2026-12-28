import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mocks Tauri ──────────────────────────────────────────────────────────────
const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

const { preflightDiskSpace, summarizeDiskReport, formatBytes, formatApproxDuration, describeBatchEstimate, estimateBatch, diskJobsPayload } = await import("../encoding/diskSpace");

import type { DiskCheckReport, VolumeReport } from "../encoding/diskSpace";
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
});

// ─── formatBytes ──────────────────────────────────────────────────────────────


// ─── summarizeDiskReport ──────────────────────────────────────────────────────


// ─── preflightDiskSpace ───────────────────────────────────────────────────────

describe("preflightDiskSpace", () => {
  it("preflightDiskSpace", async () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
    };
    // ok : démarre sans dialogue
    {
      resetBeforeTest();
      invokeMock.mockResolvedValue(report());
      const ask = vi.fn();
      const log = vi.fn();
      expect(await preflightDiskSpace(jobs, log, ask)).toBe(true);
      expect(ask).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalled();
    }
    // tight : avertit dans le journal mais démarre, sans dialogue
    {
      resetBeforeTest();
      invokeMock.mockResolvedValue(report({ level: "tight", volumes: [volume({ level: "tight" })] }));
      const ask = vi.fn();
      const log = vi.fn();
      expect(await preflightDiskSpace(jobs, log, ask)).toBe(true);
      expect(ask).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith(expect.any(String), "warn");
    }
    // insufficient : demande confirmation, renonce si refus
    {
      resetBeforeTest();
      invokeMock.mockResolvedValue(
        report({ level: "insufficient", volumes: [volume({ level: "insufficient" })] }),
      );
      const ask = vi.fn().mockResolvedValue(false);
      const log = vi.fn();
      expect(await preflightDiskSpace(jobs, log, ask)).toBe(false);
      expect(ask).toHaveBeenCalledOnce();
      expect(ask.mock.calls[0][0]).toContain("insuffisant");
      expect(log).toHaveBeenCalledWith(expect.stringContaining("annulé"), "warn");
    }
    // insufficient : démarre si l'utilisateur confirme
    {
      resetBeforeTest();
      invokeMock.mockResolvedValue(
        report({ level: "insufficient", volumes: [volume({ level: "insufficient" })] }),
      );
      expect(await preflightDiskSpace(jobs, vi.fn(), vi.fn().mockResolvedValue(true))).toBe(true);
    }
    // erreur backend : log un warn et laisse démarrer
    {
      resetBeforeTest();
      invokeMock.mockRejectedValue("boom");
      const log = vi.fn();
      expect(await preflightDiskSpace(jobs, log, vi.fn())).toBe(true);
      expect(log).toHaveBeenCalledWith(expect.stringContaining("boom"), "warn");
    }
    // réponse inattendue (undefined) : laisse démarrer
    {
      resetBeforeTest();
      invokeMock.mockResolvedValue(undefined);
      expect(await preflightDiskSpace(jobs, vi.fn(), vi.fn())).toBe(true);
    }
  });
});

// ─── Durée estimée ────────────────────────────────────────────────────────────



// ─── Aperçu du lot (panneau « Prêt ») ─────────────────────────────────────────

describe("estimateBatch", () => {
  const input = [{ size_mb: 1000, video_mode: "encode", crf: 28, preset: "p5", video_codec: "h264" as const, duration_secs: 3600 , source_compact: false}];

  it("estimateBatch", async () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
    };
    // transmet le codec de chaque job au backend (estimation filtrée par codec)
    {
      resetBeforeTest();
      invokeMock.mockReset();
      invokeMock.mockResolvedValue({ source_bytes: 1, expected_bytes: null, worst_bytes: null, ratio: null, time: null });
      await estimateBatch(input);
      const sent = invokeMock.mock.calls[0][1].jobs;
      expect(sent[0].video_codec).toBe("h264");
    }
    // le contrôle d'espace disque envoie aussi le codec du job
    {
      resetBeforeTest();
      const payload = diskJobsPayload([
        { input_path: "a.mkv", output_path: "b.mkv", video_mode: "encode", video_codec: "h264", crf: 22, preset: "p5", duration_secs: 60 },
      ] as never);
      expect(payload[0].video_codec).toBe("h264");
    }
    // … et le rangement en bibliothèque : Rust contrôle le volume réellement écrit
    {
      resetBeforeTest();
      const library_sort = { file_mode: "custom", custom_dir: "E:\\Films" };
      const payload = diskJobsPayload([
        { input_path: "a.mkv", output_path: "b.mkv", video_mode: "encode", video_codec: "hevc", crf: 22, preset: "p5", duration_secs: 60, library_sort },
      ] as never);
      expect(payload[0].library_sort).toEqual(library_sort);
    }
    // n'appelle pas le backend pour un lot vide
    {
      resetBeforeTest();
      invokeMock.mockReset();
      expect(await estimateBatch([])).toBeNull();
      expect(invokeMock).not.toHaveBeenCalled();
    }
    // appelle estimate_batch avec les jobs
    {
      resetBeforeTest();
      invokeMock.mockReset();
      const res = { source_bytes: 1, expected_bytes: null, worst_bytes: null, ratio: null, time: null };
      invokeMock.mockResolvedValue(res);
      expect(await estimateBatch(input)).toEqual(res);
      expect(invokeMock).toHaveBeenCalledWith("estimate_batch", { jobs: input });
    }
    // renvoie null (sans lever) si le backend échoue ou répond n'importe quoi
    {
      resetBeforeTest();
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      invokeMock.mockReset();
      invokeMock.mockRejectedValue(new Error("boom"));
      expect(await estimateBatch(input)).toBeNull();
      invokeMock.mockResolvedValue({ nope: true });
      expect(await estimateBatch(input)).toBeNull();
      warn.mockRestore();
    }
  });
});

// ─── Estimation indicative (aucun historique) ─────────────────────────────────

describe("estimation indicative (valeurs par défaut)", () => {
  const defaults = { expected: 0.4, pessimistic: 0.64, sessions_used: 0, files_used: 0, exact_settings: false, from_defaults: true };

  it("estimation indicative (valeurs par défaut)", () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
    };
    // aperçu du lot : l'infobulle dit que l'estimation est indicative, sans parler de fichiers ni de sessions
    {
      resetBeforeTest();
      const v = describeBatchEstimate({
        source_bytes: 10 * GB, expected_bytes: 4 * GB, worst_bytes: 6.4 * GB, ratio: defaults, time: null,
      });
      expect(v.sizeLabel).toMatch(/^≈\s4[.,]00\s(GB|Go)$/);
      expect(v.sizeTitle).toContain("indicative");
      expect(v.sizeTitle).toContain("codec et le CQ");
      expect(v.sizeTitle).not.toMatch(/session|fichier encodé/);
    }
    // une estimation mesurée garde son libellé d'origine
    {
      resetBeforeTest();
      const v = describeBatchEstimate({
        source_bytes: 10 * GB, expected_bytes: 5 * GB, worst_bytes: 7 * GB,
        ratio: { expected: 0.5, pessimistic: 0.7, sessions_used: 0, files_used: 4, exact_settings: true }, time: null,
      });
      expect(v.sizeTitle).toContain("4 fichiers aux mêmes réglages");
      expect(v.sizeTitle).not.toContain("indicative");
    }
    // copie / remux : la taille estimée égale à la source est signalée « inchangée »
    {
      resetBeforeTest();
      const same = describeBatchEstimate({
        source_bytes: 10 * GB, expected_bytes: 10 * GB, worst_bytes: 10 * GB, ratio: defaults, time: null,
      });
      expect(same.sizeUnchanged).toBe(true);
      const smaller = describeBatchEstimate({
        source_bytes: 10 * GB, expected_bytes: 4 * GB, worst_bytes: 6.4 * GB, ratio: defaults, time: null,
      });
      expect(smaller.sizeUnchanged).toBe(false);
      const unknown = describeBatchEstimate({ source_bytes: 10 * GB, expected_bytes: null, worst_bytes: null, ratio: null, time: null });
      expect(unknown.sizeUnchanged).toBe(false);
    }
    // sans ratio ni taille : toujours « non estimée »
    {
      resetBeforeTest();
      const v = describeBatchEstimate({ source_bytes: 10 * GB, expected_bytes: null, worst_bytes: null, ratio: null, time: null });
      expect(v.sizeLabel).toBeNull();
      expect(v.sizeTitle).toContain("non estimée");
    }
    // journal au lancement : ligne « indicative » avec le pourcentage attendu et le pire cas
    {
      resetBeforeTest();
      const text = summarizeDiskReport(report({ ratio: defaults })).lines.map((l) => l.text).join("\n");
      expect(text).toContain("Estimation indicative");
      expect(text).toContain("40 %");
      expect(text).toContain("64 %");
      expect(text).not.toMatch(/session/);
    }
  });
});
