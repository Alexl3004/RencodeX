import { describe, it, expect } from "vitest";
import {
  DRIFT_TOLERANCE_SEC, audioRankOf, clampDelayMs, describeDelay, parseDelayInput, planPreviewSync, previewAudioTime,
} from "../audioSyncModel";
import type { StreamInfo } from "#lib/stores/types";

const st = (index: number, codec_type: string): StreamInfo => ({ index, codec_type, codec_name: "x", language: "fre" });

describe("audioRankOf", () => {
  const streams = [st(0, "video"), st(1, "audio"), st(2, "subtitle"), st(3, "audio")];
  it("audioRankOf", () => {
    // renvoie le rang parmi les pistes audio
    {
      expect(audioRankOf(streams, 1)).toBe(0);
      expect(audioRankOf(streams, 3)).toBe(1);
    }
    // null pour une piste non audio ou inconnue
    {
      expect(audioRankOf(streams, 2)).toBeNull();
      expect(audioRankOf(streams, 99)).toBeNull();
    }
  });
});

describe("parseDelayInput", () => {
  it("parseDelayInput", () => {
    for (const [raw, ms] of [
      ["250", 250], ["-1,5 s", -1500], ["+0.25s", 250], ["120ms", 120], [" 2 s ", 2000], ["0", 0],
    ] as const) { expect(parseDelayInput(raw)).toBe(ms); }
    for (const raw of ["", "abc", "1.2.3", "--5", "5 min"]) { expect(parseDelayInput(raw)).toBeNull(); }
  });
});

describe("describeDelay", () => {
  it("formate signe et unité", () => {
    expect(describeDelay(0)).toBe("Aucun décalage");
    expect(describeDelay(250)).toBe("+250 ms");
    expect(describeDelay(-250)).toBe("−250 ms");
    expect(describeDelay(1500)).toBe("+1,5 s");
    expect(describeDelay(-2000)).toBe("−2 s");
  });
});

describe("clampDelayMs", () => {
  it("borne à ±10 minutes", () => {
    expect(clampDelayMs(10_000_000)).toBe(600_000);
    expect(clampDelayMs(-10_000_000)).toBe(-600_000);
    expect(clampDelayMs(Number.NaN)).toBe(0);
  });
});

describe("aperçu : position audio = vidéo − décalage", () => {
  it("aperçu : position audio = vidéo − décalage", () => {
    // décalage positif : l'audio est en retard sur l'image
    {
      expect(previewAudioTime(10, 500)).toBeCloseTo(9.5);
    }
    // décalage négatif : l'audio est en avance
    {
      expect(previewAudioTime(10, -500)).toBeCloseTo(10.5);
    }
    // silence tant que l'audio retardé n'a pas commencé
    {
      expect(planPreviewSync(1, 3000, 0, 100)).toEqual({ kind: "silent" });
    }
    // silence quand l'audio est fini
    {
      expect(planPreviewSync(99, -5000, 0, 100)).toEqual({ kind: "silent" });
    }
    // recale si la dérive dépasse la tolérance
    {
      expect(planPreviewSync(10, 0, 10 + DRIFT_TOLERANCE_SEC + 0.05, 100)).toEqual({ kind: "seek", sec: 10 });
    }
    // ne touche à rien si l'audio est en phase
    {
      expect(planPreviewSync(10, 500, 9.52, 100)).toEqual({ kind: "keep" });
    }
  });
});
