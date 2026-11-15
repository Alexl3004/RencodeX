import { describe, it, expect } from "vitest";
import { DARK_COMBOS, isRetiredCombo } from "../appearance/theme.svelte";
import { BUILTIN_THEMES, sanitizeAppearance } from "../appearance/appearanceModel";

describe("thèmes intégrés (audit design D5)", () => {
  it("thèmes intégrés (audit design D5)", () => {
    // thèmes tweakcn, Minimal Neutral en premier (cible de la réinitialisation)
    {
      expect(DARK_COMBOS.map((c) => c.id)).toEqual([
        "minimal-neutral", "portfolio", "vermillion", "light-green", "designbyte", "polaris", "vtron", "chalk", "whim", "cute-spring",
      ]);
      expect(BUILTIN_THEMES.every((t) => t.dark)).toBe(true);
    }
    // reconnaît le couple fond + accent d'un thème retiré, sans tenir compte de la casse
    {
      expect(isRetiredCombo("#1A1415", "#B05A5A")).toBe(true);
      expect(isRetiredCombo("#1d1d1d", "#b5524d")).toBe(true);
      // Default, Midnight et Forest (remplacés par les thèmes tweakcn), y compris les anciens accents
      expect(isRetiredCombo("#1f1f1f", "#a8b4c4")).toBe(true);
      expect(isRetiredCombo("#0f1319", "#668fba")).toBe(true);
      expect(isRetiredCombo("#0f1319", "#5b87b5")).toBe(true);
      expect(isRetiredCombo("#141915", "#6a9c7d")).toBe(true);
      // Japan Blues, LastChat et damon (remplacés par des thèmes de teintes plus distinctes)
      expect(isRetiredCombo("#20201e", "#b8e6fe")).toBe(true);
      expect(isRetiredCombo("#0a0a0a", "#5f8c8d")).toBe(true);
      expect(isRetiredCombo("#0a0a0d", "#c8d9f3")).toBe(true);
    }
    // ne touche ni aux thèmes conservés ni aux couleurs choisies à la main
    {
      for (const c of DARK_COMBOS) expect(isRetiredCombo(c.bg, c.accent)).toBe(false);
      expect(isRetiredCombo("#1a1415", "#a8b4c4")).toBe(false);
      expect(isRetiredCombo(null, "#b05a5a")).toBe(false);
    }
    // les surcharges et masquages d'un thème retiré sont ignorés à la lecture
    {
      const s = sanitizeAppearance({
        themeOverrides: { crimson: { accent: "#ff0000" }, midnight: { accent: "#ff0000" }, portfolio: { accent: "#112233" } },
        hiddenThemes: ["violet", "forest", "vermillion"],
      });
      expect(Object.keys(s.themeOverrides)).toEqual(["portfolio"]);
      expect(s.hiddenThemes).toEqual(["vermillion"]);
    }
  });
});
