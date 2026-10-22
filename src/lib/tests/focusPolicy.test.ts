import { describe, expect, it } from "vitest";
import { canTakeFocus, isTextEditing } from "../focusPolicy";

describe("focusPolicy", () => {
  it("détecte la saisie de texte", () => {
    expect(isTextEditing({ tagName: "INPUT", type: "text" })).toBe(true);
    expect(isTextEditing({ tagName: "INPUT" })).toBe(true);
    expect(isTextEditing({ tagName: "INPUT", type: "search" })).toBe(true);
    expect(isTextEditing({ tagName: "TEXTAREA" })).toBe(true);
    expect(isTextEditing({ tagName: "SELECT" })).toBe(true);
    expect(isTextEditing({ tagName: "DIV", isContentEditable: true })).toBe(true);
  });

  it("ignore les éléments non textuels", () => {
    expect(isTextEditing(null)).toBe(false);
    expect(isTextEditing({ tagName: "BUTTON" })).toBe(false);
    expect(isTextEditing({ tagName: "INPUT", type: "checkbox" })).toBe(false);
    expect(isTextEditing({ tagName: "INPUT", type: "range" })).toBe(false);
    expect(isTextEditing({ tagName: "BODY" })).toBe(false);
  });

  it("canTakeFocus : jamais sans cible", () => {
    expect(canTakeFocus({ tagName: "BUTTON" }, null)).toBe(false);
  });

  it("canTakeFocus : libre depuis un bouton, le body ou rien", () => {
    const target = { tagName: "INPUT", type: "text" };
    expect(canTakeFocus(null, target)).toBe(true);
    expect(canTakeFocus({ tagName: "BODY" }, target)).toBe(true);
    expect(canTakeFocus({ tagName: "BUTTON" }, target)).toBe(true);
    expect(canTakeFocus(target, target)).toBe(true);
  });

  it("canTakeFocus : refusé si l'utilisateur tape ailleurs", () => {
    const target = { tagName: "INPUT", type: "text" };
    expect(canTakeFocus({ tagName: "INPUT", type: "text" }, target)).toBe(false);
    expect(canTakeFocus({ tagName: "TEXTAREA" }, target)).toBe(false);
  });
});
