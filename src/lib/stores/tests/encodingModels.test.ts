import { describe, it, expect } from "vitest";
import { buildEncodeJob, newJobId, resolveAudioRules, resolveSubtitleRules } from "../encoding/jobBuilder";
import { gainPercent, fileDoneLog, summarizeBatch } from "../encoding/batchOutcome";
import {
  applyProgress, applyFileDone, applyOutputCollision, applyOutputRenamed, settlePending, markQueued,
  isRetryable, resetToReady, restoreRetryState, prepareReencode,
} from "../encoding/fileEvents";
import { sourceDir, trimDir, subtitleBaseName, uniqueSubtitlePath } from "../encoding/subExtractModel";
import type { AppFile } from "../types";

const file = (o: Partial<AppFile> = {}): AppFile => ({
  path: "C:\\v\\a.mkv", filename: "a.mkv", size_mb: 1, duration_secs: 60, fps: 24,
  audio_langs: [], sub_langs: [], streams: [], status: "ready", output_name: "a", output_ext: ".mkv",
  sub_extract_status: "none", external_subs: [], ...o,
});
const st = (index: number, codec_type: string, codec_name: string) => ({ index, codec_type, codec_name, language: "fre" }) as any;

describe("jobBuilder", () => {
  it("jobBuilder", () => {
    // newJobId : format UUID v4 et unicité
    {
      expect(newJobId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
      expect(newJobId()).not.toBe(newJobId());
    }
    // règles audio / sous-titres : codec, puis __default__, puis repli
    {
      const streams = [st(1, "audio", "AAC"), st(2, "audio", "dts"), st(3, "subtitle", "ass"), st(4, "video", "h264")];
      const a = resolveAudioRules(streams, { aac: { action: "copy", targetCodec: "aac" }, __default__: { action: "reencode", targetCodec: "opus" } } as any);
      expect(a["1"]).toEqual({ action: "copy", targetCodec: "aac" });
      expect(a["2"]).toEqual({ action: "reencode", targetCodec: "opus" });
      expect(a["4"]).toBeUndefined();
      expect(resolveAudioRules(streams, {} as any)["2"]).toEqual({ action: "reencode", targetCodec: "aac" });
      expect(resolveSubtitleRules(streams, {} as any)["3"]).toEqual({ action: "copy", targetCodec: "srt" });
    }
    // buildEncodeJob : sortie, CQ propre au fichier, conteneur
    {
      const eff: any = { crf: 20, container: "mp4", audioCodecRules: {}, defaultAudioRules: { movie: [], series: [], anime: [] } };
      const job = buildEncodeJob({
        file: file({ crf_override: 18 }), jobId: "j1", outputDir: "D:\\out\\", eff,
        subtitleCodecRules: {} as any,
        selections: { audioLangs: ["fre"], subLangs: [], audioOverrides: {}, subOverrides: {}, trackEdits: undefined },
        global: {} as any,
      });
      expect(job).toMatchObject({ job_id: "j1", output_path: "D:\\out\\a.mp4", crf: 18, audio_langs: ["fre"], fps: 24 });
      expect(job.track_edits).toEqual({});
    }
  });
});

describe("batchOutcome", () => {
  it("batchOutcome", () => {
    // gainPercent
    {
      expect(gainPercent(100, 60)).toBe("40.0");
      expect(gainPercent(0, 10)).toBeNull();
    }
    // fileDoneLog : copie vidéo sans gain trompeur
    {
      const base: any = { job_id: "j", status: "ok", name: "A", original_mb: 100, encoded_mb: 100, duration_secs: 0 };
      expect(fileDoneLog(base, true).msg).toContain("copie vidéo, pas de réencodage");
      expect(fileDoneLog(base, true).msg).not.toContain("gain");
      expect(fileDoneLog({ ...base, encoded_mb: 50 }, false).msg).toContain("gain 50,0 %");
      expect(fileDoneLog({ ...base, status: "skipped" }, false)).toMatchObject({ level: "warn" });
      expect(fileDoneLog({ ...base, status: "error", error_msg: "boom" }, false).level).toBe("error");
      // Annulation (ex. depuis Discord) : une ligne « annulé », pas un échec.
      expect(fileDoneLog({ ...base, status: "cancelled" }, false)).toMatchObject({ level: "warn", msg: expect.stringContaining("annulé") });
    }
    // summarizeBatch : niveau du journal selon le résultat
    {
      const mk = (statuses: string[]): any => ({
        files: statuses.map((status) => ({ status })), total_original_mb: 200, total_encoded_mb: 100, total_secs: 0,
      });
      expect(summarizeBatch(mk(["error", "error"]), 2).logLevel).toBe("error");
      const good = summarizeBatch(mk(["ok", "ok"]), 2);
      expect(good.logLevel).toBe("success");
      expect(good.logMsg).toContain("2/2 réussis");
      expect(good.gain).toBe("50.0");
      expect(summarizeBatch(mk(["skipped"]), 1).logLevel).toBe("warn");
      expect(summarizeBatch(mk(["cancelled"]), 1)).toMatchObject({ logLevel: "info", logMsg: expect.stringContaining("Encodage annulé") });
    }
  });
});

describe("fileEvents", () => {
  it("fileEvents", () => {
    // applyProgress : un seul fichier « en cours »
    {
      const l = [file({ path: "1", status: "queued" }), file({ path: "2", status: "queued" }), file({ path: "3" })];
      expect(applyProgress(l, "2").map((f) => f.status)).toEqual(["queued", "encoding", "ready"]);
    }
    // applyFileDone : réussite, échec rejouable, copie vidéo
    {
      const l = [file({ path: "1", status: "encoding" }), file({ path: "2" })];
      const ok = applyFileDone(l, "1", { job_id: "j", status: "ok", name: "n", original_mb: 1, encoded_mb: 1, duration_secs: 1 }, true);
      expect(ok[0]).toMatchObject({ status: "done", video_copy: true });
      expect(ok[1]).toBe(l[1]);
      const ko = applyFileDone(l, "1", { job_id: "j", status: "error", name: "n", original_mb: 1, encoded_mb: 1, duration_secs: 1 }, false);
      expect(ko[0].error_msg).toBe("");
      expect(isRetryable(ko[0])).toBe(true);
      expect(isRetryable(file({ status: "error" }))).toBe(false);
      const cancelled = applyFileDone(l, "1", { job_id: "j", status: "cancelled", name: "n", original_mb: 1, encoded_mb: 0, duration_secs: 1 }, false);
      expect(cancelled[0]).toMatchObject({ status: "cancelled", error_msg: undefined });
    }
    // collision / renommage
    {
      const l = [file({ path: "1" })];
      expect(applyOutputCollision(l, "1", true, "m")[0]).toMatchObject({ status: "skipped", skip_reason: "Sortie déjà existante" });
      expect(applyOutputCollision(l, "1", false, "m")[0]).toMatchObject({ status: "error", error_msg: "m" });
      expect(applyOutputRenamed(l, "1", "x (2).mkv")[0].output_name).toBe("x (2)");
    }
    // settlePending / markQueued / resetToReady / restoreRetryState
    {
      const l = [file({ path: "1", status: "queued" }), file({ path: "2", status: "encoding" }), file({ path: "3", status: "done" })];
      expect(settlePending(l, "cancelled").map((f) => f.status)).toEqual(["cancelled", "cancelled", "done"]);
      expect(markQueued([file({ path: "1" }), file({ path: "2", status: "done" })], new Set(["1", "2"])).map((f) => f.status)).toEqual(["queued", "done"]);
      const failed = [file({ path: "1", status: "error", error_msg: "x" })];
      const saved = new Map([["1", { status: "error" as const, error_msg: "x", skip_reason: undefined }]]);
      const reset = resetToReady(failed, new Set(["1"]));
      expect(reset[0]).toMatchObject({ status: "ready", error_msg: undefined });
      expect(restoreRetryState(reset, saved)[0]).toMatchObject({ status: "error", error_msg: "x" });
    }
    // prepareReencode
    {
      const f = file({ status: "done", result: {} as any, preset_id: "a", preset_auto: true, error_msg: "e" });
      const r = prepareReencode(f, { crf: 19, presetId: null });
      expect(r).toMatchObject({ status: "ready", crf_override: 19 });
      expect("result" in r).toBe(false);
      expect("preset_id" in r).toBe(false);
      expect("preset_auto" in r).toBe(false);
      expect(prepareReencode(f, {}).preset_id).toBe("a");
    }
  });

  it("un ré-encodage annulé garde l'ancienne copie à remplacer, jusqu'à la réussite", () => {
    const done = file({ status: "done", result: { output_path: "D:\\out\\a.mkv" } as any });
    const again = settlePending([{ ...prepareReencode(done, {}), status: "encoding" }], "cancelled");
    expect(again[0]).toMatchObject({ status: "cancelled", replaces_output: "D:\\out\\a.mkv" });
    expect(resetToReady(again, new Set([done.path]))[0].replaces_output).toBe("D:\\out\\a.mkv");
    const ok = applyFileDone(again, done.path, { status: "ok", output_path: "D:\\out\\a.mkv" } as any, false);
    expect("replaces_output" in ok[0]).toBe(false);
  });
});

describe("subExtractModel", () => {
  it("subExtractModel", () => {
    // dossiers
    {
      expect(sourceDir("C:\\v\\a.mkv")).toBe("C:\\v");
      expect(trimDir("C:\\out\\\\")).toBe("C:\\out");
    }
    // nom de base
    {
      expect(subtitleBaseName(file(), "source")).toBe("a");
      const cleaned: any = { title: "Mon Film", season_episode: "", source: "BluRay" };
      expect(subtitleBaseName(file({ cleaned }), "cleaned")).toBe("Mon Film BluRay");
      expect(subtitleBaseName(file(), "cleaned")).toBe("a");
    }
    // chemins uniques, insensibles à la casse
    {
      const used = new Set<string>();
      expect(uniqueSubtitlePath(used, "D", "N", "fre", "srt")).toBe("D\\N.fre.srt");
      expect(uniqueSubtitlePath(used, "D", "n", "fre", "srt")).toBe("D\\n.fre.2.srt");
      expect(uniqueSubtitlePath(used, "D", "N", "fre", "srt")).toBe("D\\N.fre.3.srt");
    }
  });
});
