import { describe, expect, it } from "vitest";
import { formatQualityShort, qualityVerdict } from "../encoding/qualityMetric";

describe("formatQualityShort", () => {
  it("donne un libellé compact, vide sans score", () => {
    expect(formatQualityShort("vmaf", 94.84)).toBe("VMAF 94.8");
    expect(formatQualityShort("ssim", 0.9812)).toBe("SSIM 0.98");
    expect(formatQualityShort("vmaf", null)).toBe("");
    expect(formatQualityShort("psnr", 40)).toBe("");
  });
});

describe("qualityVerdict", () => {
  it("lit un score VMAF par paliers", () => {
    expect(qualityVerdict("vmaf", 97)).toBe("différence imperceptible");
    expect(qualityVerdict("vmaf", 95)).toBe("différence imperceptible");
    expect(qualityVerdict("vmaf", 92)).toBe("très proche");
    expect(qualityVerdict("vmaf", 85)).toBe("différences visibles de près");
    expect(qualityVerdict("vmaf", 66)).toBe("différences visibles");
  });
  it("lit un score SSIM par paliers, rien sans métrique connue", () => {
    expect(qualityVerdict("ssim", 0.995)).toBe("différence imperceptible");
    expect(qualityVerdict("ssim", 0.985)).toBe("très proche");
    expect(qualityVerdict("ssim", 0.96)).toBe("différences visibles de près");
    expect(qualityVerdict("ssim", 0.9)).toBe("différences visibles");
    expect(qualityVerdict("none", 99)).toBe("");
    expect(qualityVerdict("vmaf", Number.NaN)).toBe("");
  });
});
