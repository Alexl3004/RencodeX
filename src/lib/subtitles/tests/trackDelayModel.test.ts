import { describe, it, expect } from "vitest";
import { MAX_SUB_DELAY_MS, clampDelayMs, explainSubtitleDelay, subtitleRankOf } from "../trackDelayModel";
import { setTrackDelay, trackDelayMs, EMPTY_TRACK_EDITS } from "#lib/stores/encoding/trackEdits";
import type { StreamInfo } from "#lib/stores/types";

const st = (index: number, codec_type: string): StreamInfo => ({ index, codec_type, codec_name: "x", language: "fre" });

describe("subtitleRankOf", () => {
  const streams = [st(0, "video"), st(1, "audio"), st(2, "subtitle"), st(3, "audio"), st(4, "subtitle")];
  it("subtitleRankOf", () => {
    // renvoie le rang parmi les sous-titres
    {
      expect(subtitleRankOf(streams, 2)).toBe(0);
      expect(subtitleRankOf(streams, 4)).toBe(1);
    }
    // null pour une piste non sous-titre ou inconnue
    {
      expect(subtitleRankOf(streams, 1)).toBeNull();
      expect(subtitleRankOf(streams, 99)).toBeNull();
    }
  });
});

describe("explainSubtitleDelay", () => {
  it("distingue retard, avance et absence de décalage", () => {
    expect(explainSubtitleDelay(0)).toContain("origine");
    expect(explainSubtitleDelay(500)).toContain("retardés");
    expect(explainSubtitleDelay(-500)).toContain("avancés");
  });
});

describe("décalage de sous-titre stocké dans les corrections", () => {
  it("décalage de sous-titre stocké dans les corrections", () => {
    // écrit sub_delay_ms (pas audio_delay_ms) et se lit par trackDelayMs
    {
      const t = setTrackDelay(EMPTY_TRACK_EDITS, 2, "subtitle", 1500);
      expect(t.edits["2"]).toEqual({ sub_delay_ms: 1500 });
      expect(trackDelayMs(t.edits["2"], "subtitle")).toBe(1500);
    }
    // 0 retire la correction
    {
      const t = setTrackDelay(setTrackDelay(EMPTY_TRACK_EDITS, 2, "subtitle", 1500), 2, "subtitle", 0);
      expect(t.edits["2"]).toBeUndefined();
    }
    // borne à ±10 minutes
    {
      expect(clampDelayMs(10_000_000)).toBe(MAX_SUB_DELAY_MS);
      expect(setTrackDelay(EMPTY_TRACK_EDITS, 2, "subtitle", -10_000_000).edits["2"]).toEqual({ sub_delay_ms: -MAX_SUB_DELAY_MS });
    }
  });
});
