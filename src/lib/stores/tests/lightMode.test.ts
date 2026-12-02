import { describe, expect, it } from "vitest";
import { contrastRatio, onAccentFor } from "../appearance/colorContrast";
import { DARK_COMBOS, LIGHT_TEXT, THEME_MODES, lightLayers, lightPairFor, readableOnLight } from "../appearance/theme.svelte";
import { DEFAULT_STATUS } from "../appearance/appearanceModel";

const minOn = (fg: string, layers: readonly string[]) => Math.min(...layers.map((l) => contrastRatio(fg, l)));

describe("mode clair", () => {
  it("propose Sombre, Clair et Système", () => {
    expect(THEME_MODES.map((m) => m.id)).toEqual(["dark", "light", "system"]);
  });

  it("chaque thème intégré a une version claire lisible (accent, texte posé dessus, textes)", () => {
    for (const c of DARK_COMBOS) {
      expect(c.light, c.id).toBeDefined();
      const layers = lightLayers(c.light!.bg);
      expect(minOn(c.light!.accent, layers), `${c.id} accent`).toBeGreaterThanOrEqual(4.5);
      // le texte posé sur l'accent (bouton principal…) se lit sur l'accent de SURFACE
      const fill = c.light!.fill ?? c.light!.accent;
      expect(contrastRatio(onAccentFor(fill), fill), `${c.id} sur l'accent`).toBeGreaterThanOrEqual(4.5);
      for (const t of Object.values(LIGHT_TEXT)) expect(minOn(t, layers), `${c.id} texte ${t}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("les couleurs d'état claires passent 4,5:1 sur toutes les couches claires", () => {
    for (const c of DARK_COMBOS) {
      const layers = lightLayers(c.light!.bg);
      for (const v of Object.values(DEFAULT_STATUS.light)) expect(minOn(v, layers), `${c.id} ${v}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("retrouve la version claire d'un thème intégré par son couple sombre, sans tenir compte de la casse", () => {
    // version claire tweakcn de Polaris (accent déjà lisible : pas d'accent de surface distinct)
    expect(lightPairFor("#020608", "#03A2BC")).toEqual({ bg: "#f5fafb", accent: "#02677f" });
  });

  it("dérive une version claire lisible pour un thème personnalisé", () => {
    const p = lightPairFor("#101820", "#7fb2ff");
    expect(p.bg).toBe("#f6f6f6");
    expect(p.fill).toBe("#7fb2ff"); // surface : la couleur choisie
    expect(minOn(p.accent, lightLayers(p.bg))).toBeGreaterThanOrEqual(4.5);
    // un accent déjà sombre est gardé tel quel
    expect(readableOnLight("#1d3a6b", "#f6f6f6")).toBe("#1d3a6b");
  });
});
