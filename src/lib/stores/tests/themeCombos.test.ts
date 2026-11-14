import { describe, it, expect } from "vitest";
import { DARK_COMBOS, isRetiredCombo } from "../appearance/theme.svelte";
import { BUILTIN_THEMES, sanitizeAppearance } from "../appearance/appearanceModel";

describe("thèmes intégrés (audit design D5)", () => {
  it("thèmes intégrés (audit design D5)", () => {
    // seuls Default, Midnight et Forest subsistent, Default en premier (cible de la réinitialisation)
    {
      expect(DARK_COMBOS.map((c) => c.id)).toEqual(["default", "midnight", "forest"]);
      expect(BUILTIN_THEMES.every((t) => t.dark)).toBe(true);
    }
    // reconnaît le couple fond + accent d'un thème retiré, sans tenir compte de la casse
    {
      expect(isRetiredCombo("#1A1415", "#B05A5A")).toBe(true);
      expect(isRetiredCombo("#1d1d1d", "#b5524d")).toBe(true);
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
        themeOverrides: { crimson: { accent: "#ff0000" }, midnight: { accent: "#112233" } },
        hiddenThemes: ["violet", "forest"],
      });
      expect(Object.keys(s.themeOverrides)).toEqual(["midnight"]);
      expect(s.hiddenThemes).toEqual(["forest"]);
    }
  });
});
