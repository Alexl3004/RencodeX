import { describe, it, expect } from "vitest";
import { failureRaw, failureTail, resultSummaryKind, sizeSummary } from "../encoding/resultSummary";
import type { AppFile, FileResult } from "../types";

const result = (o: Partial<FileResult> = {}): FileResult => ({
  job_id: "j", path: "/a.mkv", name: "a.mkv", status: "ok",
  original_mb: 1000, encoded_mb: 650, duration_secs: 60, encode_secs: 30, ...o,
});

describe("resultSummaryKind", () => {
  it("only done and error files get a summary", () => {
    expect(resultSummaryKind({ status: "done" })).toBe("done");
    expect(resultSummaryKind({ status: "error" })).toBe("error");
    for (const s of ["pending", "ready", "queued", "encoding", "skipped", "cancelled"] as const) {
      expect(resultSummaryKind({ status: s })).toBeNull();
    }
  });
});

describe("sizeSummary", () => {
  it("sizeSummary", () => {
    // reports before/after and the saved percentage
    {
      const s = sizeSummary({ size_mb: 1000, result: result() });
      expect(s).toMatchObject({ before: "0,98 Go", after: "650,0 Mo", delta: "−35,0 %", gain: "35.0%", heavier: false });
    }
    // flags an output heavier than the source
    {
      const s = sizeSummary({ size_mb: 1000, result: result({ encoded_mb: 1100 }) });
      expect(s.heavier).toBe(true);
      expect(s.delta).toBe("+10,0 %");
    }
    // falls back to the file size when there is no result
    {
      const s = sizeSummary({ size_mb: 500 } as Pick<AppFile, "size_mb" | "result">);
      expect(s.before).toBe("500,0 Mo");
      expect(s.after).toBe("");
      expect(s.delta).toBe("—");
    }
  });
});

describe("failureTail", () => {
  it("failureTail", () => {
    // keeps the last lines and turns carriage returns into line breaks
    {
      const raw = "frame=1\rframe=2\r\nline3\n\nline4\n";
      expect(failureTail(raw)).toEqual(["frame=1", "frame=2", "line3", "line4"]);
    }
    // caps the number of lines
    {
      const raw = Array.from({ length: 30 }, (_, i) => `l${i}`).join("\n");
      const out = failureTail(raw, 5);
      expect(out).toEqual(["l25", "l26", "l27", "l28", "l29"]);
    }
    // handles empty input
    {
      expect(failureTail(undefined)).toEqual([]);
      expect(failureTail("  \n ")).toEqual([]);
    }
  });
});

describe("failureRaw", () => {
  it("prefers the file error_msg, then the result error_msg", () => {
    expect(failureRaw({ error_msg: "a", result: result({ error_msg: "b" }) })).toBe("a");
    expect(failureRaw({ result: result({ error_msg: "b" }) })).toBe("b");
    expect(failureRaw({})).toBe("");
  });
});

import { avgBitrate, bitrateSummary, encodeStats, failureHint, sourceSummary } from "../encoding/resultSummary";

describe("sizeSummary saved", () => {
  it("states the space saved or added", () => {
    expect(sizeSummary({ size_mb: 1000, result: result() }).saved).toBe("350,0 Mo économisés");
    expect(sizeSummary({ size_mb: 1000, result: result({ encoded_mb: 1100 }) }).saved).toBe("100,0 Mo de plus");
    expect(sizeSummary({ size_mb: 1000 } as Pick<AppFile, "size_mb" | "result">).saved).toBe("");
  });
});

describe("encodeStats", () => {
  it("encodeStats", () => {
    // computes encode time and realtime speed
    {
      const s = encodeStats({ duration_secs: 0, result: result({ duration_secs: 3600, encode_secs: 1800 }) });
      expect(s.encodeTime).toBe("30 min 00 s");
      expect(s.mediaDuration).toBe("1 h 00 min 00 s");
      expect(s.speed).toBe("2,0× temps réel");
    }
    // drops decimals for fast encodes and tolerates missing data
    {
      expect(encodeStats({ duration_secs: 0, result: result({ duration_secs: 3000, encode_secs: 100 }) }).speed).toBe("30× temps réel");
      const none = encodeStats({ duration_secs: 0 });
      expect(none.speed).toBe("");
      expect(none.encodeTime).toBe("--:--");
    }
  });
});

describe("bitrates", () => {
  it("bitrates", () => {
    // averages size over duration in Mb/s
    {
      expect(avgBitrate(450, 3600)).toBe("1,0 Mb/s");
      expect(avgBitrate(349.4, 240)).toMatch(/^12,2/);   // 366 392 164 octets en 4 min : 12,21 Mb/s selon ffprobe
      expect(avgBitrate(0, 3600)).toBe("—");
      expect(avgBitrate(450, 0)).toBe("—");
    }
    // gives before/after and an empty after without output size
    {
      const b = bitrateSummary({ size_mb: 900, duration_secs: 3600, result: result({ original_mb: 900, encoded_mb: 450, duration_secs: 3600 }) });
      expect(b).toEqual({ before: "2,1 Mb/s", after: "1,0 Mb/s" });
      expect(bitrateSummary({ size_mb: 900, duration_secs: 3600 }).after).toBe("");
    }
  });
});

describe("sourceSummary", () => {
  it("is null without an action and labels the outcome otherwise", () => {
    expect(sourceSummary(result())).toBeNull();
    const s = sourceSummary(result({ source_action: { action: "move", outcome: "moved", target: "D:\\_originals\\a.mkv", message: "Source déplacée" } }));
    expect(s).toMatchObject({ label: "Déplacée", target: "D:\\_originals\\a.mkv", failed: false });
    expect(sourceSummary(result({ source_action: { action: "trash", outcome: "failed", message: "x" } }))?.failed).toBe(true);
  });
});

describe("failureHint", () => {
  it("suggests an action for a known cause and nothing otherwise", () => {
    expect(failureHint("frame=1\rNo space left on device")).toMatch(/Libérez/);
    expect(failureHint("something odd happened")).toBeUndefined();
    expect(failureHint("")).toBeUndefined();
  });
});
