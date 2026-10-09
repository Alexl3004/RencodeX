import { describe, it, expect } from "vitest";
import {
  darkenHex,
  shiftHex,
  isValidHex,
  isLight,
  DARK_COMBOS,
  LIGHT_COMBOS,
} from "../appearance/theme.svelte";

// Ces tests couvrent uniquement la logique de couleur pure (aucun accès à
// `document` ou `localStorage`, absents en environnement de test "node").
// Le reste du store (toggle/setAccent/init, qui touchent le DOM) nécessite
// un environnement jsdom non configuré dans ce projet — hors scope ici.

describe("isValidHex", () => {
  it("accepte les formats 3 et 6 chiffres, avec ou sans casse", () => {
    expect(isValidHex("#fff")).toBe(true);
    expect(isValidHex("#FFFFFF")).toBe(true);
    expect(isValidHex("#7c6af7")).toBe(true);
    expect(isValidHex("#AbC")).toBe(true);
  });

  it("rejette les formats invalides", () => {
    expect(isValidHex("fff")).toBe(false); // pas de #
    expect(isValidHex("#ff")).toBe(false); // longueur incorrecte
    expect(isValidHex("#gggggg")).toBe(false); // caractères non-hex
    expect(isValidHex("")).toBe(false);
    expect(isValidHex("rgb(0,0,0)")).toBe(false);
  });
});

describe("isLight", () => {
  it("blanc est clair, noir est sombre", () => {
    expect(isLight("#ffffff")).toBe(true);
    expect(isLight("#000000")).toBe(false);
  });

  it("respecte le seuil de luminosité perceptuelle (formule pondérée RGB)", () => {
    // Vert pur (#00ff00) a un poids de luminosité élevé (0.587) → clair,
    // même si ce n'est ni blanc ni évidemment "clair" au premier regard.
    expect(isLight("#00ff00")).toBe(true);
    // Bleu pur (#0000ff) a le plus faible poids (0.114) → sombre.
    expect(isLight("#0000ff")).toBe(false);
  });

  it("accepte le format hex 3 chiffres", () => {
    expect(isLight("#fff")).toBe(true);
    expect(isLight("#000")).toBe(false);
  });

  it("les couleurs par défaut de chaque combo respectent leur flag dark/light", () => {
    // Non-régression : si un combo est marqué dark mais que sa couleur de
    // fond est en fait claire (ou l'inverse), le contraste texte calculé
    // par applyBackground() sera faux (texte clair sur fond clair, etc.).
    for (const combo of DARK_COMBOS) {
      expect(isLight(combo.bg)).toBe(false);
    }
    for (const combo of LIGHT_COMBOS) {
      expect(isLight(combo.bg)).toBe(true);
    }
  });
});

describe("darkenHex", () => {
  it("réduit chaque canal RGB proportionnellement à `amount`", () => {
    expect(darkenHex("#ffffff", 0.5)).toBe("#808080");
  });

  it("amount=0 laisse la couleur inchangée", () => {
    expect(darkenHex("#7c6af7", 0)).toBe("#7c6af7");
  });

  it("ne descend jamais sous 0x00 par canal", () => {
    expect(darkenHex("#000000", 0.9)).toBe("#000000");
  });

  it("valeur par défaut de amount (0.12) assombrit légèrement", () => {
    const result = darkenHex("#ffffff");
    expect(result).not.toBe("#ffffff");
    // ~0.12 de réduction : 255 * 0.88 ≈ 224 = 0xe0
    expect(result).toBe("#e0e0e0");
  });

  it("retourne l'entrée telle quelle si le hex est invalide (parseInt échoue)", () => {
    expect(darkenHex("#zzzzzz", 0.5)).toBe("#zzzzzz");
  });
});

describe("shiftHex", () => {
  it("amount positif éclaircit chaque canal", () => {
    const result = shiftHex("#101010", 0.1);
    // shift = round(255 * 0.1) = 26 ; 0x10 = 16 → 16+26=42=0x2a
    expect(result).toBe("#2a2a2a");
  });

  it("amount négatif assombrit chaque canal", () => {
    const result = shiftHex("#101010", -0.1);
    // 16 - 26 = -10 → clampé à 0
    expect(result).toBe("#000000");
  });

  it("amount=0 ne change rien (shift nul)", () => {
    expect(shiftHex("#5b4bd6", 0)).toBe("#5b4bd6");
  });

  it("clampe chaque canal dans [0, 255]", () => {
    expect(shiftHex("#ffffff", 1)).toBe("#ffffff"); // déjà au max
    expect(shiftHex("#000000", -1)).toBe("#000000"); // déjà au min
  });

  it("utilise la valeur absolue de amount pour calculer l'ampleur du décalage", () => {
    // Même |amount| → même magnitude de décalage, seule la direction change.
    const lighter = shiftHex("#808080", 0.2);
    const darker = shiftHex("#808080", -0.2);
    const mid = 0x80;
    const midToLighter = parseInt(lighter.slice(1, 3), 16) - mid;
    const midToDarker = mid - parseInt(darker.slice(1, 3), 16);
    expect(midToLighter).toBe(midToDarker);
  });

  it("retourne l'entrée telle quelle si le hex est invalide", () => {
    expect(shiftHex("#nothex", 0.2)).toBe("#nothex");
  });
});

describe("DARK_COMBOS / LIGHT_COMBOS", () => {
  it("chaque combo a une couleur d'accent et de fond hex valides", () => {
    for (const combo of [...DARK_COMBOS, ...LIGHT_COMBOS]) {
      expect(isValidHex(combo.bg)).toBe(true);
      expect(isValidHex(combo.accent)).toBe(true);
    }
  });

  it("les ids sont uniques à travers les deux listes", () => {
    const ids = [...DARK_COMBOS, ...LIGHT_COMBOS].map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("le flag `dark` correspond bien à la liste d'appartenance", () => {
    expect(DARK_COMBOS.every((c) => c.dark === true)).toBe(true);
    expect(LIGHT_COMBOS.every((c) => c.dark === false)).toBe(true);
  });
});