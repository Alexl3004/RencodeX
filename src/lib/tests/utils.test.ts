import { describe, expect, it } from "vitest";
import { formatDateTimeFr, formatVariation, frNum, frPct } from "../utils";
import { formatSpeed } from "../stores/files/encodedFiles";

const NBSP = "\u00A0";

describe("frNum / frPct", () => {
  it("frNum / frPct", () => {
    // utilise la virgule décimale et le nombre de décimales demandé
    {
      expect(frNum(65.3, 1)).toBe("65,3");
      expect(frNum(9, 2)).toBe("9,00");
      expect(frNum(1234.5, 1)).toBe("1234,5");
    }
    // met une espace insécable avant %
    {
      expect(frPct(65.3)).toBe(`65,3${NBSP}%`);
    }
  });
});

describe("formatVariation (ratio_pct : positif = plus léger)", () => {
  it("formatVariation (ratio_pct : positif = plus léger)", () => {
    // réduction → signe moins
    {
      expect(formatVariation(57.5)).toBe(`−57,5${NBSP}%`);
    }
    // augmentation → signe plus
    {
      expect(formatVariation(-12)).toBe(`+12,0${NBSP}%`);
    }
    // copie à ±2 % près → « inchangé »
    {
      expect(formatVariation(0)).toBe("inchangé");
      expect(formatVariation(-0.1)).toBe("inchangé");
      expect(formatVariation(0.6)).toBe("inchangé");
      expect(formatVariation(2)).toBe("inchangé");
      expect(formatVariation(2.1)).toBe(`−2,1${NBSP}%`);
    }
    // valeur absente → tiret
    {
      expect(formatVariation(null)).toBe("—");
      expect(formatVariation(NaN)).toBe("—");
    }
  });
});

describe("formatSpeed (locale fr)", () => {
  it("virgule décimale, zéros finaux retirés", () => {
    expect(formatSpeed(9.46)).toBe("9,46×");
    expect(formatSpeed(2.4)).toBe("2,4×");
    expect(formatSpeed(2)).toBe("2×");
    expect(formatSpeed(420)).toBe("420×");
    expect(formatSpeed(null)).toBe("—");
  });
});

describe("formatDateTimeFr", () => {
  it("formatDateTimeFr", () => {
    // affiche l'année : jj/mm/aaaa hh:mm
    {
      expect(formatDateTimeFr(new Date(2026, 10, 6, 0, 15).toISOString())).toBe("06/11/2026 00:15");
    }
    // date illisible → « -- »
    {
      expect(formatDateTimeFr("pas une date")).toBe("--");
    }
  });
});
