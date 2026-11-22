import { describe, expect, it } from "vitest";
import { clock, gainLabel, gainPercent, modeLabel, modeStarts, parseClock, sampleSummary, type SampleEncodeResult } from "../sampleEncode";

const MB = 1_048_576;
const base: SampleEncodeResult = {
  path: "C:\\Temp\\rencodex-samples\\a — extrait 30 s.mkv",
  startSecs: 2652,
  clipSecs: 30,
  passes: [{ startSecs: 2652, clipSecs: 30 }],
  sampleBytes: 96 * MB,
  sourceClipBytes: 412 * MB,
  sourceBytes: 8240 * MB,
  estimatedBytes: 1920 * MB,
  encodeMs: 7100,
  speed: 4.23,
};

describe("sampleEncode", () => {
  it("formate une position en heures ou minutes", () => {
    expect(clock(2652)).toBe("44:12");
    expect(clock(3725)).toBe("1:02:05");
    expect(clock(-3)).toBe("0:00");
  });

  it("calcule le gain et son libellé", () => {
    expect(gainPercent(100, 23)).toBe(-77);
    expect(gainPercent(0, 23)).toBeNull();
    expect(gainLabel(-77)).toBe("−77\u00a0%");
    expect(gainLabel(12)).toBe("+12\u00a0%");
    expect(gainLabel(null)).toBe("");
  });

  it("résume le résultat", () => {
    const s = sampleSummary(base);
    expect(s.window).toBe("Extrait de 44:12 à 44:42");
    expect(s.range).toBe("44:12 – 44:42");
    expect(s.clip).toBe("412,0\u00a0Mo → 96,0\u00a0Mo");
    expect(s.full).toBe("≈ 1,88\u00a0Go");
    expect(s.gain).toBe("−77\u00a0%");
    expect(s.bigger).toBe(false);
    expect(s.speed).toBe("×4,2 temps réel · 7\u00a0s");
    expect(s.speedShort).toBe("×4,2");
  });

  it("signale un fichier plus gros que la source", () => {
    expect(sampleSummary({ ...base, estimatedBytes: 9000 * MB }).bigger).toBe(true);
  });
});

describe("sampleEncode — passages", () => {
  it("résume un essai en plusieurs passages", () => {
    const s = sampleSummary({ ...base, startSecs: 355, passes: [{ startSecs: 355, clipSecs: 10 }, { startSecs: 711, clipSecs: 10 }, { startSecs: 1066, clipSecs: 10 }] });
    expect(s.where).toBe("3 passages : 5:55 · 11:51 · 17:46");
    expect(s.window).toBe("3 passages de 10 s : 5:55, 11:51 et 17:46");
  });

  it("garde « Extrait » pour un seul passage", () => {
    expect(sampleSummary(base).where).toBe("Extrait 44:12 – 44:42");
  });

  it("calcule les débuts selon le mode", () => {
    expect(modeStarts({ kind: "middle" }, 1422)).toBeNull();
    expect(modeStarts({ kind: "spread" }, 1422)).toEqual([350.5, 706, 1061.5]);
    expect(modeStarts({ kind: "custom", starts: [300, 750, 1200, 1300] }, 1422)).toEqual([300, 750, 1200]);
    expect(modeStarts({ kind: "custom", starts: [] }, 1422)).toBeNull();
  });

  it("libelle le mode", () => {
    expect(modeLabel({ kind: "middle" })).toBe("30 s");
    expect(modeLabel({ kind: "spread" })).toBe("3 × 10 s");
    expect(modeLabel({ kind: "custom", starts: [300] })).toBe("30 s à 5:00");
    expect(modeLabel({ kind: "custom", starts: [300, 900] })).toBe("2 × 10 s");
  });

  it("lit une position saisie", () => {
    expect(parseClock("5:00")).toBe(300);
    expect(parseClock("1:02:03")).toBe(3723);
    expect(parseClock(" 90 ")).toBe(90);
    expect(parseClock("5:75")).toBeNull();
    expect(parseClock("abc")).toBeNull();
  });
});
