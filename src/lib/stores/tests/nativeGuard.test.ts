import { describe, it, expect } from "vitest";
import { isNativeShortcut, type KeyLike } from "../../nativeGuard";

const k = (key: string, mods: Partial<KeyLike> = {}): KeyLike => ({
  key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods,
});

describe("isNativeShortcut — à bloquer", () => {
  it("rechargement, impression, source, enregistrement", () => {
    expect(isNativeShortcut(k("F5"))).toBe(true);
    expect(isNativeShortcut(k("r", { ctrlKey: true }))).toBe(true);
    expect(isNativeShortcut(k("p", { ctrlKey: true }))).toBe(true);
    expect(isNativeShortcut(k("P", { ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isNativeShortcut(k("u", { ctrlKey: true }))).toBe(true);
    expect(isNativeShortcut(k("s", { ctrlKey: true }))).toBe(true);
  });
  it("outils de développement et touches de fonction", () => {
    expect(isNativeShortcut(k("F12"))).toBe(true);
    expect(isNativeShortcut(k("I", { ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isNativeShortcut(k("F3"))).toBe(true);
    expect(isNativeShortcut(k("F11"))).toBe(true);
  });
  it("navigation historique et zoom natif", () => {
    expect(isNativeShortcut(k("ArrowLeft", { altKey: true }))).toBe(true);
    expect(isNativeShortcut(k("ArrowRight", { altKey: true }))).toBe(true);
    expect(isNativeShortcut(k("+", { ctrlKey: true }))).toBe(true);
    expect(isNativeShortcut(k("-", { ctrlKey: true }))).toBe(true);
    expect(isNativeShortcut(k("0", { ctrlKey: true }))).toBe(true);
  });
  it("Cmd (metaKey) compte comme Ctrl", () => {
    expect(isNativeShortcut(k("p", { metaKey: true }))).toBe(true);
  });
});

describe("isNativeShortcut — mode dev", () => {
  it("F12 reste libre (console), le reste est bloqué", () => {
    expect(isNativeShortcut(k("F12"), true)).toBe(false);
    expect(isNativeShortcut(k("F5"), true)).toBe(true);
    expect(isNativeShortcut(k("p", { ctrlKey: true }), true)).toBe(true);
    expect(isNativeShortcut(k("I", { ctrlKey: true, shiftKey: true }), true)).toBe(true);
  });
});

describe("isNativeShortcut — à laisser passer", () => {
  it("édition de texte", () => {
    for (const key of ["a", "c", "v", "x", "z", "y"]) expect(isNativeShortcut(k(key, { ctrlKey: true }))).toBe(false);
    expect(isNativeShortcut(k("z", { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isNativeShortcut(k("v", { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isNativeShortcut(k("ArrowLeft", { ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isNativeShortcut(k("Backspace", { ctrlKey: true }))).toBe(false);
  });
  it("touches simples et raccourcis propres à l'app", () => {
    expect(isNativeShortcut(k("a"))).toBe(false);
    expect(isNativeShortcut(k("F2"))).toBe(false);
    expect(isNativeShortcut(k("Enter", { ctrlKey: true }))).toBe(false);
    expect(isNativeShortcut(k("ArrowLeft"))).toBe(false);
    expect(isNativeShortcut(k("1", { ctrlKey: true }))).toBe(false);
    expect(isNativeShortcut(k(",", { ctrlKey: true }))).toBe(false);
    expect(isNativeShortcut(k("Delete", { ctrlKey: true }))).toBe(false);
  });
  it("AltGr (Ctrl+Alt) ne déclenche rien", () => {
    expect(isNativeShortcut(k("r", { ctrlKey: true, altKey: true }))).toBe(false);
  });
});
