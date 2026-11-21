import { describe, expect, it } from "vitest";
import {
  distinctEstimateJobs, estimateBasis, estimateKey, estimateSizeLabel, estimateTitle, fileEstimate, formatGain,
  type EstimateSettings,
} from "../outputEstimate";
import type { RatioEstimate } from "#lib/stores/encoding/diskSpace";

const hevc28: EstimateSettings = { videoMode: "encode", crf: 28, preset: "p5", videoCodec: "hevc" };
const hevc24: EstimateSettings = { videoMode: "encode", crf: 24, preset: "p5", videoCodec: "hevc" };
const copy: EstimateSettings = { videoMode: "copy", crf: 28, preset: "p5", videoCodec: "hevc" };
const ratio = (expected: number, extra: Partial<RatioEstimate> = {}): RatioEstimate => ({
  expected, pessimistic: expected, sessions_used: 1, files_used: 12, exact_settings: true, ...extra,
});

describe("estimateKey / distinctEstimateJobs", () => {
  it("regroupe par codec, CQ, preset et mode ; la copie ignore le reste", () => {
    expect(estimateKey(hevc28)).toBe("encode|hevc|28|p5");
    expect(estimateKey({ ...copy, crf: 18 })).toBe("copy");
    expect(estimateKey({ ...hevc28, preset: null })).toBe("encode|hevc|28|p5");
  });
  it("un job par jeu de réglages distinct, sans la copie", () => {
    const jobs = distinctEstimateJobs([hevc28, hevc28, hevc24, copy]);
    expect([...jobs.keys()]).toEqual(["encode|hevc|28|p5", "encode|hevc|24|p5"]);
    expect(jobs.get("encode|hevc|24|p5")).toMatchObject({ crf: 24, preset: "p5", video_mode: "encode", video_codec: "hevc" });
  });
});

describe("fileEstimate", () => {
  it("applique le ratio du groupe à la taille source", () => {
    const e = fileEstimate(1000, hevc28, ratio(0.48));
    expect(e).toMatchObject({ kind: "encode", sourceMb: 1000, expectedMb: 480 });
    expect(e && e.kind === "encode" && Math.round(e.gainPct)).toBe(-52);
  });
  it("copie : pas de ratio nécessaire", () => {
    expect(fileEstimate(500, copy, undefined)).toEqual({ kind: "copy", sourceMb: 500 });
  });
  it("null si taille inconnue ou ratio absent", () => {
    expect(fileEstimate(0, hevc28, ratio(0.5))).toBeNull();
    expect(fileEstimate(800, hevc28, undefined)).toBeNull();
    expect(fileEstimate(800, hevc28, ratio(0))).toBeNull();
  });
});

describe("libellés", () => {
  it("gain arrondi, signe typographique", () => {
    expect(formatGain(-51.6)).toBe("−52 %");
    expect(formatGain(3.2)).toBe("+3 %");
    expect(formatGain(0.2)).toBe("0 %");
  });
  it("base de calcul selon l'historique", () => {
    expect(estimateBasis(ratio(0.5))).toBe("moyenne de 12 fichiers encodés avec les mêmes réglages");
    expect(estimateBasis(ratio(0.5, { exact_settings: false, files_used: 1 }))).toBe("moyenne de 1 fichier encodé avec ce codec (réglages différents)");
    expect(estimateBasis(ratio(0.5, { from_defaults: true }))).toMatch(/^valeur indicative/);
  });
  it("taille courte et infobulle", () => {
    const e = fileEstimate(2048, hevc28, ratio(0.5))!;
    expect(estimateSizeLabel(e)).toBe("≈ 1,00 Go");
    expect(estimateSizeLabel({ kind: "copy", sourceMb: 10 })).toBe("copie");
    expect(estimateTitle(e)).toContain("sortie estimée : 1,00 Go (−50 %)");
  });
});
