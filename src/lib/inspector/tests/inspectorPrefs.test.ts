import { describe, expect, it } from "vitest";
import tauriConf from "../../../../src-tauri/tauri.conf.json";
import {
  INSPECTOR_DEFAULT_WIDTH, INSPECTOR_MAX_WIDTH, INSPECTOR_MIN_WIDTH, LIST_MIN_WIDTH,
  clampInspectorWidth, defaultInspectorWidth, inspectorWidthBounds, loadInspectorPrefs,
  resolveInspectorWidth, sanitizeInspectorPrefs,
} from "../inspectorPrefs";

describe("inspectorWidthBounds", () => {
  it("inspectorWidthBounds", () => {
    // 420 → 50 % de la fenêtre
    {
      expect(inspectorWidthBounds(1366)).toEqual({ min: 420, max: 683 });
      expect(inspectorWidthBounds(1100)).toEqual({ min: 420, max: 550 });
      expect(inspectorWidthBounds(1920)).toEqual({ min: 420, max: 960 });
    }
    // jamais sous le minimum, même sur une fenêtre minuscule
    {
      expect(inspectorWidthBounds(600)).toEqual({ min: 420, max: 420 });
    }
    // plafond absolu sur les très grandes fenêtres
    {
      expect(inspectorWidthBounds(5000).max).toBe(INSPECTOR_MAX_WIDTH);
    }
    // fenêtre invalide → 1366 supposé
    {
      for (const v of [NaN, 0, -5, Infinity]) expect(inspectorWidthBounds(v)).toEqual({ min: 420, max: 683 });
    }
  });
});

describe("défaut et bornage", () => {
  it("défaut et bornage", () => {
    // défaut 540, borné par la fenêtre
    {
      expect(defaultInspectorWidth(1366)).toBe(INSPECTOR_DEFAULT_WIDTH);
      expect(defaultInspectorWidth(1100)).toBe(540);
      expect(defaultInspectorWidth(1000)).toBe(500);
      expect(defaultInspectorWidth(700)).toBe(420);
    }
    // clamp : arrondi, bornes, non fini → défaut
    {
      expect(clampInspectorWidth(500.6, 1366)).toBe(501);
      expect(clampInspectorWidth(100, 1366)).toBe(420);
      expect(clampInspectorWidth(5000, 1366)).toBe(683);
      expect(clampInspectorWidth(NaN, 1366)).toBe(540);
      expect(clampInspectorWidth("x" as unknown as number, 1366)).toBe(540);
    }
    // resolve : null → défaut ; sinon réglage borné
    {
      expect(resolveInspectorWidth({ width: null, autoOpenInfos: true }, 1366)).toBe(540);
      expect(resolveInspectorWidth({ width: 720, autoOpenInfos: true }, 1920)).toBe(720);
      expect(resolveInspectorWidth({ width: 720, autoOpenInfos: true }, 1100)).toBe(550);
    }
  });
});

describe("persistance : valeurs d'une version précédente", () => {
  it("persistance : valeurs d'une version précédente", () => {
    // anciennes largeurs (320–900) chargées sans erreur et bornées
    {
      expect(sanitizeInspectorPrefs({ width: 320 }).width).toBe(INSPECTOR_MIN_WIDTH);
      expect(sanitizeInspectorPrefs({ width: 380 }).width).toBe(INSPECTOR_MIN_WIDTH);
      expect(sanitizeInspectorPrefs({ width: 460 }).width).toBe(460);
      expect(sanitizeInspectorPrefs({ width: 900 }).width).toBe(900);
      expect(sanitizeInspectorPrefs({ width: 99999 }).width).toBe(INSPECTOR_MAX_WIDTH);
    }
    // valeurs invalides → défaut
    {
      for (const o of [null, "x", 3, [], { width: "abc" }, { width: NaN }]) {
        expect(sanitizeInspectorPrefs(o).width).toBeNull();
      }
    }
    // stockage absent, illisible ou JSON invalide → défaut
    {
      expect(loadInspectorPrefs(null).width).toBeNull();
      expect(loadInspectorPrefs({ getItem: () => "{pas du json" }).width).toBeNull();
      expect(loadInspectorPrefs({ getItem: () => { throw new Error("denied"); } }).width).toBeNull();
      expect(loadInspectorPrefs({ getItem: () => '{"width":320}' }).width).toBe(420);
    }
  });
});

describe("fenêtre minimale", () => {
  it("inspecteur max + liste ≥ LIST_MIN_WIDTH à la taille minimale de fenêtre (tauri.conf.json)", () => {
    const minW: number = tauriConf.app.windows[0].minWidth;
    const { min, max } = inspectorWidthBounds(minW);
    expect(max).toBeGreaterThanOrEqual(min);
    expect(defaultInspectorWidth(minW)).toBeLessThanOrEqual(max);
    expect(minW - max).toBeGreaterThanOrEqual(LIST_MIN_WIDTH);
  });
});
