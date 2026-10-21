import { describe, it, expect } from "vitest";
import { clampSplit, splitterKeyValue, splitterDragValue, SPLITTER_STEP, SPLITTER_STEP_FINE } from "$lib/ui/splitterModel";

describe("clampSplit", () => {
  it("borne et arrondit", () => {
    expect(clampSplit(100, 320, 480)).toBe(320);
    expect(clampSplit(900, 320, 480)).toBe(480);
    expect(clampSplit(400.4, 320, 480)).toBe(400);
  });
  it("non fini → min ; max < min → min l'emporte", () => {
    expect(clampSplit(NaN, 320, 480)).toBe(320);
    expect(clampSplit(500, 320, 300)).toBe(320);
  });
});

describe("splitterKeyValue", () => {
  it("pas : 10 px, 1 px avec Maj", () => {
    expect(SPLITTER_STEP).toBe(10);
    expect(SPLITTER_STEP_FINE).toBe(1);
    expect(splitterKeyValue(400, "ArrowRight", false, 300, 500, false)).toBe(410);
    expect(splitterKeyValue(400, "ArrowLeft", false, 300, 500, false)).toBe(390);
    expect(splitterKeyValue(400, "ArrowRight", true, 300, 500, false)).toBe(401);
    expect(splitterKeyValue(400, "ArrowLeft", true, 300, 500, false)).toBe(399);
  });
  it("invert (zone à droite) : ← agrandit, → réduit", () => {
    expect(splitterKeyValue(400, "ArrowLeft", false, 300, 500, true)).toBe(410);
    expect(splitterKeyValue(400, "ArrowRight", false, 300, 500, true)).toBe(390);
    expect(splitterKeyValue(400, "ArrowLeft", true, 300, 500, true)).toBe(401);
  });
  it("reste dans les bornes", () => {
    expect(splitterKeyValue(495, "ArrowRight", false, 300, 500, false)).toBe(500);
    expect(splitterKeyValue(305, "ArrowLeft", false, 300, 500, false)).toBe(300);
  });
  it("Home / End : bornes", () => {
    expect(splitterKeyValue(400, "Home", false, 320, 480, true)).toBe(320);
    expect(splitterKeyValue(400, "End", false, 320, 480, true)).toBe(480);
  });
  it("touche non gérée → null", () => {
    expect(splitterKeyValue(400, "ArrowUp", false, 300, 500, false)).toBeNull();
    expect(splitterKeyValue(400, "a", false, 300, 500, false)).toBeNull();
  });
});

describe("splitterDragValue", () => {
  it("zone à gauche : suit le pointeur", () => {
    expect(splitterDragValue(400, 100, 130, 300, 500, false)).toBe(430);
    expect(splitterDragValue(400, 100, 60, 300, 500, false)).toBe(360);
  });
  it("invert : tirer vers la gauche agrandit", () => {
    expect(splitterDragValue(400, 900, 870, 300, 500, true)).toBe(430);
    expect(splitterDragValue(400, 900, 950, 300, 500, true)).toBe(350);
  });
  it("borné", () => {
    expect(splitterDragValue(400, 900, 0, 320, 480, true)).toBe(480);
    expect(splitterDragValue(400, 900, 5000, 320, 480, true)).toBe(320);
  });
});
