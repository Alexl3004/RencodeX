import { describe, expect, it } from "vitest";
import { clock, gainLabel, gainPercent, sampleSummary, type SampleEncodeResult } from "../sampleEncode";

const MB = 1_048_576;
const base: SampleEncodeResult = {
  path: "C:\\Temp\\rencodex-samples\\a — extrait 30 s.mkv",
  startSecs: 2652,
  clipSecs: 30,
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
