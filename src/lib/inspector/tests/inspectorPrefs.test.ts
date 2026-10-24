import { describe, it, expect } from "vitest";
import {
  INSPECTOR_PREFS_KEY, INSPECTOR_MIN_WIDTH, INSPECTOR_MAX_WIDTH, INSPECTOR_NARROW_MIN_WIDTH, INSPECTOR_NARROW_MAX_WIDTH,
  defaultInspectorPrefs, defaultInspectorWidth, inspectorWidthBounds, clampInspectorWidth,
  resolveInspectorWidth, sanitizeInspectorPrefs, loadInspectorPrefs, saveInspectorPrefs,
} from "#lib/inspector/inspectorPrefs";

const memory = (initial?: string) => {
  let v = initial ?? null;
  return { getItem: () => v, setItem: (_k: string, s: string) => { v = s; }, get value() { return v; } };
};

describe("seuils 360 / 460", () => {
  it("défaut : 460 dès 1200 px, 360 en dessous", () => {
    expect(defaultInspectorWidth(1366)).toBe(460);
    expect(defaultInspectorWidth(1200)).toBe(460);
    expect(defaultInspectorWidth(1199)).toBe(360);
    expect(defaultInspectorWidth(1100)).toBe(360);
  });
  it("fenêtre invalide → défaut large", () => {
    expect(defaultInspectorWidth(NaN)).toBe(460);
  });
  it("bornes : 360–640 dès 1200 px, 320–480 en dessous", () => {
    expect(inspectorWidthBounds(1366)).toEqual({ min: INSPECTOR_MIN_WIDTH, max: INSPECTOR_MAX_WIDTH });
    expect(inspectorWidthBounds(1100)).toEqual({ min: INSPECTOR_NARROW_MIN_WIDTH, max: INSPECTOR_NARROW_MAX_WIDTH });
    expect([INSPECTOR_MIN_WIDTH, INSPECTOR_MAX_WIDTH, INSPECTOR_NARROW_MIN_WIDTH, INSPECTOR_NARROW_MAX_WIDTH]).toEqual([360, 640, 320, 480]);
  });
});

describe("clampInspectorWidth", () => {
  it("borne et arrondit", () => {
    expect(clampInspectorWidth(100, 1366)).toBe(360);
    expect(clampInspectorWidth(999, 1366)).toBe(640);
    expect(clampInspectorWidth(100, 1100)).toBe(320);
    expect(clampInspectorWidth(999, 1100)).toBe(480);
    expect(clampInspectorWidth(400.6, 1366)).toBe(401);
  });
  it("non fini → défaut de la fenêtre", () => {
    expect(clampInspectorWidth(NaN, 1366)).toBe(460);
    expect(clampInspectorWidth(Infinity, 1100)).toBe(360);
  });
});

describe("resolveInspectorWidth", () => {
  it("sans réglage : défaut selon la fenêtre", () => {
    expect(resolveInspectorWidth({ width: null, autoOpenInfos: true }, 1366)).toBe(460);
    expect(resolveInspectorWidth({ width: null, autoOpenInfos: true }, 1150)).toBe(360);
  });
  it("réglage 600 : respecté en grand, borné en petit (sans être perdu)", () => {
    const p = { width: 600, autoOpenInfos: true };
    expect(resolveInspectorWidth(p, 1366)).toBe(600);
    expect(resolveInspectorWidth(p, 1100)).toBe(480);
    expect(resolveInspectorWidth(p, 1366)).toBe(600);
  });
});

describe("sanitizeInspectorPrefs", () => {
  it("valeurs invalides → défaut", () => {
    for (const bad of [null, undefined, 42, "x", [], {}, { width: "400" }, { width: NaN }, { width: Infinity }, { width: null }]) {
      expect(sanitizeInspectorPrefs(bad)).toEqual(defaultInspectorPrefs());
    }
  });
  it("valide, borne aux limites absolues et arrondit", () => {
    expect(sanitizeInspectorPrefs({ width: 400 })).toEqual({ width: 400, autoOpenInfos: true });
    expect(sanitizeInspectorPrefs({ width: 10 })).toEqual({ width: 320, autoOpenInfos: true });
    expect(sanitizeInspectorPrefs({ width: 5000 })).toEqual({ width: 640, autoOpenInfos: true });
    expect(sanitizeInspectorPrefs({ width: 399.5 })).toEqual({ width: 400, autoOpenInfos: true });
  });
});

describe("load / save", () => {
  it("aller-retour", () => {
    const s = memory();
    saveInspectorPrefs({ width: 420, autoOpenInfos: true }, s);
    expect(JSON.parse(s.value!)).toEqual({ width: 420, autoOpenInfos: true });
    expect(loadInspectorPrefs(s)).toEqual({ width: 420, autoOpenInfos: true });
  });
  it("stockage vide, null, JSON corrompu ou qui jette → défaut", () => {
    expect(loadInspectorPrefs(memory())).toEqual({ width: null, autoOpenInfos: true });
    expect(loadInspectorPrefs(null)).toEqual({ width: null, autoOpenInfos: true });
    expect(loadInspectorPrefs(memory("{pas du json"))).toEqual({ width: null, autoOpenInfos: true });
    expect(loadInspectorPrefs({ getItem: () => { throw new Error("boom"); } })).toEqual({ width: null, autoOpenInfos: true });
  });
  it("écriture impossible : ne jette pas", () => {
    expect(() => saveInspectorPrefs({ width: 400, autoOpenInfos: true }, { setItem: () => { throw new Error("quota"); } })).not.toThrow();
    expect(() => saveInspectorPrefs({ width: 400, autoOpenInfos: true }, null)).not.toThrow();
  });
  it("clé versionnée, distincte de celle du tableau", () => {
    expect(INSPECTOR_PREFS_KEY).toBe("rencodex.inspector.v1");
  });
});
