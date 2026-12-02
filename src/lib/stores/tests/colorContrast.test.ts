import { describe, it, expect } from "vitest";
import { contrastRatio, onAccentFor, ON_ACCENT_DARK, ON_ACCENT_LIGHT } from "../appearance/colorContrast";
import {
  CONTROL_STROKE_MIX, DARK_COMBOS, FILL_EDGE_MIX, LIGHT_TEXT, SUBTEXT2, darkLayers, lightLayers, lightPairFor, shiftHex, migrateBuiltinAccent,
} from "../appearance/theme.svelte";
import { DEFAULT_STATUS } from "../appearance/appearanceModel";

describe("contraste WCAG", () => {
  it("contraste WCAG", () => {
    // noir sur blanc = 21:1, couleur identique = 1:1
    {
      expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
      expect(contrastRatio("#777777", "#777")).toBeCloseTo(1, 5);
    }
    // choisit le texte au meilleur contraste (et non un seuil de luminosité)
    {
      expect(onAccentFor("#a8b4c4")).toBe(ON_ACCENT_DARK);   // ancien Default : accent clair
      expect(onAccentFor("#668fba")).toBe(ON_ACCENT_DARK);   // ancien Midnight : le blanc donnait 3,8:1
      expect(onAccentFor("#6a9c7d")).toBe(ON_ACCENT_DARK);   // ancien Forest : le blanc donnait 3,5:1
      expect(onAccentFor("#e46b55")).toBe(ON_ACCENT_DARK);   // Vermillion : le blanc donnait 3,2:1
      expect(onAccentFor("#1d3a6b")).toBe(ON_ACCENT_LIGHT);  // accent foncé choisi à la main
    }
  });
});

describe("thèmes intégrés : contrastes (audit design §3.7)", () => {
  // Mêmes décalages que applyBackground() (theme.svelte.ts).
  const layers = (bg: string) => [-0.025, 0.012, 0.04, 0.067].map((d) => shiftHex(bg, d));

  it("thèmes intégrés : contrastes (audit design §3.7)", () => {
    for (const c of DARK_COMBOS) {
      {
        for (const l of layers(c.bg)) expect(contrastRatio(c.accent, l)).toBeGreaterThanOrEqual(4.5);
      }
  
      {
        expect(contrastRatio(onAccentFor(c.accent), c.accent)).toBeGreaterThanOrEqual(4.5);
      }
  
      {
        for (const l of layers(c.bg)) expect(contrastRatio(SUBTEXT2, l)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("migration des accents de Midnight et Forest", () => {
  it("migration des accents de Midnight et Forest", () => {
    // remplace l'ancien accent d'un thème intégré, sans tenir compte de la casse
    {
      expect(migrateBuiltinAccent("#0F1319", "#5B87B5")).toBe("#668fba");
      expect(migrateBuiltinAccent("#141915", "#5f9573")).toBe("#6a9c7d");
    }
    // laisse intactes les couleurs choisies à la main et les valeurs absentes
    {
      expect(migrateBuiltinAccent("#1f1f1f", "#5b87b5")).toBe("#5b87b5"); // autre fond : choix personnel
      expect(migrateBuiltinAccent("#0f1319", "#abcdef")).toBe("#abcdef");
      expect(migrateBuiltinAccent(null, "#5b87b5")).toBe("#5b87b5");
      expect(migrateBuiltinAccent("#0f1319", null)).toBeNull();
    }
  });
});

describe("contrôles et textes secondaires : champ compris, deux modes", () => {
  // Mêmes dérivations que applyLayers() (theme.svelte.ts) et que `color-mix(in srgb, …)` d'app.css.
  const mix = (a: string, b: string, p: number) => {
    const rgb = (x: string) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
    const [A, B] = [rgb(a), rgb(b)];
    return "#" + A.map((v, i) => Math.round(v * p + B[i] * (1 - p)).toString(16).padStart(2, "0")).join("");
  };
  const minOn = (fg: string, bgs: string[]) => Math.min(...bgs.map((b) => contrastRatio(fg, b)));
  const modes = DARK_COMBOS.flatMap((c) => {
    const lp = lightPairFor(c.bg, c.accent);
    return [
      { id: `${c.id} sombre`, field: shiftHex(c.bg, 0.07), layers: [...darkLayers(c.bg)], text: "#ebebeb", light: false },
      { id: `${c.id} clair`, field: shiftHex(lp.bg, 0.03), layers: [...lightLayers(lp.bg)], text: LIGHT_TEXT.text, light: true },
    ];
  });

  it("le contour de contrôle (case, interrupteur éteint) passe 3:1 sur le champ et les 4 couches", () => {
    for (const m of modes) {
      const stroke = mix(m.text, m.field, m.light ? CONTROL_STROKE_MIX.light : CONTROL_STROKE_MIX.dark);
      expect(minOn(stroke, [m.field, ...m.layers]), m.id).toBeGreaterThanOrEqual(3);
    }
  });

  it("en clair, le liseré des barres d'accent passe 3:1 sur les couches et la piste (accent de surface pâle compris)", () => {
    for (const c of DARK_COMBOS) {
      const lp = lightPairFor(c.bg, c.accent);
      const edge = mix(LIGHT_TEXT.text, lp.fill ?? lp.accent, FILL_EDGE_MIX);
      expect(minOn(edge, [...lightLayers(lp.bg), shiftHex(lp.bg, -0.085)]), c.id).toBeGreaterThanOrEqual(3);
    }
  });

  it("subtext2 et les couleurs d'état sombres passent 4,5:1 sur le champ et les couches", () => {
    for (const m of modes.filter((x) => !x.light)) {
      expect(minOn(SUBTEXT2, [m.field, ...m.layers]), `${m.id} subtext2`).toBeGreaterThanOrEqual(4.5);
      for (const v of Object.values(DEFAULT_STATUS.dark)) expect(minOn(v, [m.field, ...m.layers]), `${m.id} ${v}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
