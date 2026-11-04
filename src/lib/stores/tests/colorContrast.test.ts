import { describe, it, expect } from "vitest";
import { contrastRatio, onAccentFor, ON_ACCENT_DARK, ON_ACCENT_LIGHT } from "../appearance/colorContrast";
import { DARK_COMBOS, SUBTEXT2, shiftHex, migrateBuiltinAccent } from "../appearance/theme.svelte";

describe("contraste WCAG", () => {
  it("noir sur blanc = 21:1, couleur identique = 1:1", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#777")).toBeCloseTo(1, 5);
  });

  it("choisit le texte au meilleur contraste (et non un seuil de luminosité)", () => {
    expect(onAccentFor("#a8b4c4")).toBe(ON_ACCENT_DARK);   // Default : accent clair
    expect(onAccentFor("#668fba")).toBe(ON_ACCENT_DARK);   // Midnight : le blanc donnait 3,8:1
    expect(onAccentFor("#6a9c7d")).toBe(ON_ACCENT_DARK);   // Forest : le blanc donnait 3,5:1
    expect(onAccentFor("#1d3a6b")).toBe(ON_ACCENT_LIGHT);  // accent foncé choisi à la main
  });
});

describe("thèmes intégrés : contrastes (audit design §3.7)", () => {
  // Mêmes décalages que applyBackground() (theme.svelte.ts).
  const layers = (bg: string) => [-0.025, 0.012, 0.04, 0.067].map((d) => shiftHex(bg, d));

  for (const c of DARK_COMBOS) {
    it(`${c.label} : accent en texte ≥ 4,5:1 sur les 4 couches`, () => {
      for (const l of layers(c.bg)) expect(contrastRatio(c.accent, l)).toBeGreaterThanOrEqual(4.5);
    });

    it(`${c.label} : texte du bouton primaire ≥ 4,5:1 sur l'accent`, () => {
      expect(contrastRatio(onAccentFor(c.accent), c.accent)).toBeGreaterThanOrEqual(4.5);
    });

    it(`${c.label} : texte secondaire (subtext2) ≥ 4,5:1 sur les 4 couches (menus et modales compris)`, () => {
      for (const l of layers(c.bg)) expect(contrastRatio(SUBTEXT2, l)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe("migration des accents de Midnight et Forest", () => {
  it("remplace l'ancien accent d'un thème intégré, sans tenir compte de la casse", () => {
    expect(migrateBuiltinAccent("#0F1319", "#5B87B5")).toBe("#668fba");
    expect(migrateBuiltinAccent("#141915", "#5f9573")).toBe("#6a9c7d");
  });

  it("laisse intactes les couleurs choisies à la main et les valeurs absentes", () => {
    expect(migrateBuiltinAccent("#1f1f1f", "#5b87b5")).toBe("#5b87b5"); // autre fond : choix personnel
    expect(migrateBuiltinAccent("#0f1319", "#abcdef")).toBe("#abcdef");
    expect(migrateBuiltinAccent(null, "#5b87b5")).toBe("#5b87b5");
    expect(migrateBuiltinAccent("#0f1319", null)).toBeNull();
  });
});
