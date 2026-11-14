import { describe, it, expect } from "vitest";
import {
  DEFAULT_QUALITY_METRIC,
  QUALITY_COST_WARNING,
  QUALITY_OPTIONS,
  formatQualityScore,
  formatQualityScoreExact,
  isQualityMetric,
  sanitizeQualityMetric,
  DEFAULT_QUALITY_THRESHOLD_MODE,
  QUALITY_THRESHOLD_OPTIONS,
  defaultQualityThreshold,
  isQualityThresholdMode,
  parseQualityThreshold,
  sanitizeQualityThreshold,
  sanitizeQualityThresholdMode,
  summarizeQuality,
} from "../encoding/qualityMetric";
import { QUALITY_METRICS } from "../types";

describe("qualityMetric", () => {
  it("qualityMetric", () => {
    // le défaut est « none » (aucun calcul = comportement historique)
    {
      expect(DEFAULT_QUALITY_METRIC).toBe("none");
      expect(QUALITY_METRICS).toEqual(["none", "vmaf", "ssim"]);
    }
    // le sélecteur propose exactement les métriques du contrat, « none » en premier
    {
      expect(QUALITY_OPTIONS.map((o) => o.id)).toEqual([...QUALITY_METRICS]);
      expect(QUALITY_OPTIONS[0].id).toBe("none");
    }
    // l'avertissement parle bien du coût en temps
    {
      expect(QUALITY_COST_WARNING).toMatch(/Coût élevé/);
      expect(QUALITY_COST_WARNING).toMatch(/temps/);
    }
    // sanitize : valeurs connues conservées, le reste retombe sur « none »
    {
      for (const v of QUALITY_METRICS) expect(sanitizeQualityMetric(v)).toBe(v);
      for (const v of [undefined, null, "", "psnr", "VMAF", 3, {}]) {
        expect(sanitizeQualityMetric(v)).toBe("none");
      }
      expect(isQualityMetric("ssim")).toBe(true);
      expect(isQualityMetric("psnr")).toBe(false);
    }
    // formatQualityScore : « VMAF: 94.2 » / « SSIM: 0.98 », vide sans score valide
    {
      expect(formatQualityScore("vmaf", 94.23)).toBe("VMAF: 94.2");
      expect(formatQualityScore("ssim", 0.98854)).toBe("SSIM: 0.99");
      expect(formatQualityScore("vmaf", null)).toBe("");
      expect(formatQualityScore("vmaf", Number.NaN)).toBe("");
      expect(formatQualityScore("none", 90)).toBe("");
      expect(formatQualityScore(undefined, 90)).toBe("");
    }
    // formatQualityScoreExact : précision complète pour les infobulles
    {
      expect(formatQualityScoreExact("vmaf", 94.2345)).toBe("VMAF: 94.23");
      expect(formatQualityScoreExact("ssim", 0.98854)).toBe("SSIM: 0.9885");
      expect(formatQualityScoreExact("vmaf", undefined)).toBe("");
    }
  });
});

describe("summarizeQuality", () => {
  it("summarizeQuality", () => {
    // null sans aucun score (calcul désactivé ou en échec)
    {
      expect(summarizeQuality([])).toBeNull();
      expect(summarizeQuality([{}, { quality_metric: "vmaf" }, { quality_score: 90 }])).toBeNull();
      expect(summarizeQuality([{ quality_metric: "vmaf", quality_score: Number.NaN }])).toBeNull();
    }
    // moyenne / min / max des fichiers notés, les autres sont ignorés
    {
      const q = summarizeQuality([
        { quality_metric: "vmaf", quality_score: 90 },
        {},
        { quality_metric: "vmaf", quality_score: 96 },
        { quality_metric: "vmaf", quality_score: 93 },
      ]);
      expect(q).toEqual({ metric: "vmaf", count: 3, mean: 93, min: 90, max: 96 });
    }
    // ne mélange jamais deux métriques : la première rencontrée l'emporte
    {
      const q = summarizeQuality([
        { quality_metric: "ssim", quality_score: 0.98 },
        { quality_metric: "vmaf", quality_score: 95 },
        { quality_metric: "ssim", quality_score: 0.96 },
      ]);
      expect(q?.metric).toBe("ssim");
      expect(q?.count).toBe(2);
      expect(q?.mean).toBeCloseTo(0.97, 10);
    }
    // métrique inconnue ignorée
    {
      expect(summarizeQuality([{ quality_metric: "psnr", quality_score: 40 }])).toBeNull();
    }
  });
});

describe("seuil de qualité", () => {
  it("seuil de qualité", () => {
    // le défaut est « off » : le score n'est qu'affiché
    {
      expect(DEFAULT_QUALITY_THRESHOLD_MODE).toBe("off");
      expect(sanitizeQualityThresholdMode(undefined)).toBe("off");
      expect(sanitizeQualityThresholdMode("abort")).toBe("off");
      expect(sanitizeQualityThresholdMode("warn")).toBe("warn");
      expect(sanitizeQualityThresholdMode("fail")).toBe("fail");
      expect(isQualityThresholdMode("FAIL")).toBe(false);
    }
    // propose un libellé distinct par mode
    {
      const ids = QUALITY_THRESHOLD_OPTIONS.map((o) => o.id);
      expect(ids).toEqual(["off", "warn", "fail"]);
      expect(new Set(QUALITY_THRESHOLD_OPTIONS.map((o) => o.label)).size).toBe(3);
    }
    // seuils par défaut : VMAF ≥ 93, SSIM ≥ 0,98 (miroir de quality::default_threshold)
    {
      expect(defaultQualityThreshold("vmaf")).toBe(93);
      expect(defaultQualityThreshold("ssim")).toBe(0.98);
      expect(defaultQualityThreshold("none")).toBeNull();
    }
    // sanitizeQualityThreshold : réel fini positif, sinon 0 (= défaut)
    {
      expect(sanitizeQualityThreshold(95)).toBe(95);
      expect(sanitizeQualityThreshold(0.97)).toBe(0.97);
      expect(sanitizeQualityThreshold(0)).toBe(0);
      expect(sanitizeQualityThreshold(-1)).toBe(0);
      expect(sanitizeQualityThreshold(Number.NaN)).toBe(0);
      expect(sanitizeQualityThreshold(Number.POSITIVE_INFINITY)).toBe(0);
      expect(sanitizeQualityThreshold("93")).toBe(0);
      expect(sanitizeQualityThreshold(undefined)).toBe(0);
    }
    // parseQualityThreshold : vide = défaut, hors plage de la métrique = ignoré
    {
      expect(parseQualityThreshold("", "vmaf")).toBe(0);
      expect(parseQualityThreshold("  ", "ssim")).toBe(0);
      expect(parseQualityThreshold("94.5", "vmaf")).toBe(94.5);
      expect(parseQualityThreshold("0,985", "ssim")).toBe(0.985); // virgule décimale française
      expect(parseQualityThreshold("93", "ssim")).toBeNull(); // « 93 » saisi pour du SSIM
      expect(parseQualityThreshold("101", "vmaf")).toBeNull();
      expect(parseQualityThreshold("-5", "vmaf")).toBeNull();
      expect(parseQualityThreshold("0", "vmaf")).toBeNull();
      expect(parseQualityThreshold("abc", "vmaf")).toBeNull();
    }
  });
});
