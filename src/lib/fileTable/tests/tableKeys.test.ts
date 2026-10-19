import { describe, it, expect } from "vitest";
import { jumpFocusIndex, nextFocusIndex, tableKeyBlocked, type NavTarget } from "$lib/fileTable/selection";

/** Faux élément : `closest` répond vrai si l'un des sélecteurs demandés mentionne un des tokens fournis. */
const el = (...tokens: string[]): NavTarget => ({
  closest: (sel: string) => (tokens.some((t) => sel.includes(t)) ? {} : null),
});

describe("nextFocusIndex", () => {
  it("part du bord sans focus, borne aux extrémités", () => {
    expect(nextFocusIndex(-1, 5, 1)).toBe(0);
    expect(nextFocusIndex(-1, 5, -1)).toBe(4);
    expect(nextFocusIndex(4, 5, 1)).toBe(4);
    expect(nextFocusIndex(0, 5, -1)).toBe(0);
    expect(nextFocusIndex(0, 0, 1)).toBe(-1);
  });
});

describe("jumpFocusIndex", () => {
  it("Début / Fin", () => {
    expect(jumpFocusIndex(3, 10, "Home", 5)).toBe(0);
    expect(jumpFocusIndex(3, 10, "End", 5)).toBe(9);
    expect(jumpFocusIndex(-1, 10, "End", 5)).toBe(9);
  });
  it("Page suivante / précédente, bornées", () => {
    expect(jumpFocusIndex(2, 20, "PageDown", 5)).toBe(7);
    expect(jumpFocusIndex(18, 20, "PageDown", 5)).toBe(19);
    expect(jumpFocusIndex(7, 20, "PageUp", 5)).toBe(2);
    expect(jumpFocusIndex(1, 20, "PageUp", 5)).toBe(0);
  });
  it("sans focus : Page suivante part du début, Page précédente de la fin", () => {
    expect(jumpFocusIndex(-1, 20, "PageDown", 5)).toBe(4);
    expect(jumpFocusIndex(-1, 20, "PageUp", 5)).toBe(15);
  });
  it("taille de page minimale 1, liste vide", () => {
    expect(jumpFocusIndex(2, 10, "PageDown", 0)).toBe(3);
    expect(jumpFocusIndex(0, 0, "Home", 5)).toBe(-1);
  });
});

describe("tableKeyBlocked", () => {
  it("bloque tout si une fenêtre ou un menu est ouvert", () => {
    expect(tableKeyBlocked(el(), "ArrowDown", true)).toBe(true);
  });
  it("laisse passer quand le focus est sur le corps de la page", () => {
    expect(tableKeyBlocked(el(), "ArrowDown", false)).toBe(false);
    expect(tableKeyBlocked(null, " ", false)).toBe(false);
  });
  it("bloque dans un champ, un menu, un groupe radio, une liste d'onglets", () => {
    for (const t of ["input", 'role="menu"', 'role="radiogroup"', 'role="tablist"', "select"])
      expect(tableKeyBlocked(el(t), "ArrowDown", false)).toBe(true);
  });
  it("Espace sur un bouton : le bouton garde la touche, mais pas les flèches", () => {
    expect(tableKeyBlocked(el("button"), " ", false)).toBe(true);
    expect(tableKeyBlocked(el("button"), "ArrowDown", false)).toBe(false);
  });
});
