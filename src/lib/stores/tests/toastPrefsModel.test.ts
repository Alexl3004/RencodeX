import { describe, it, expect } from "vitest";
import {
  DEFAULT_TOAST_PREFS, TOAST_POSITIONS, TOAST_ENTER_ANIMS, TOAST_EXIT_ANIMS,
  sanitizeToastPrefs, positionInfo, calmToastAnim,
} from "../appearance/toastPrefsModel";
import { DEFAULT_APPEARANCE, sanitizeAppearance } from "../appearance/appearanceModel";

describe("sanitizeToastPrefs", () => {
  it("renvoie les valeurs par défaut pour null / non-objet / vide", () => {
    expect(sanitizeToastPrefs(null)).toEqual(DEFAULT_TOAST_PREFS);
    expect(sanitizeToastPrefs("x")).toEqual(DEFAULT_TOAST_PREFS);
    expect(sanitizeToastPrefs({})).toEqual(DEFAULT_TOAST_PREFS);
  });

  it("rejette les valeurs hors liste et garde les valides", () => {
    const p = sanitizeToastPrefs({ position: "middle", enter: "pop", exit: "explode", max: 7, width: "large" });
    expect(p.position).toBe(DEFAULT_TOAST_PREFS.position);
    expect(p.enter).toBe("pop");
    expect(p.exit).toBe(DEFAULT_TOAST_PREFS.exit);
    expect(p.max).toBe(5);
    expect(p.width).toBe("large");
  });

  it("accepte 3 et 8 comme plafond, rien d'autre", () => {
    expect(sanitizeToastPrefs({ max: 3 }).max).toBe(3);
    expect(sanitizeToastPrefs({ max: 8 }).max).toBe(8);
    expect(sanitizeToastPrefs({ max: "8" }).max).toBe(5);
  });

  it("n'accepte que de vrais booléens", () => {
    const p = sanitizeToastPrefs({ showProgress: false, pauseOnHover: "no", accentBar: 0 });
    expect(p.showProgress).toBe(false);
    expect(p.pauseOnHover).toBe(true);
    expect(p.accentBar).toBe(true);
  });

  it("la vitesse et « Suivre Windows » ne sont plus des réglages de notification (voir motionModel)", () => {
    const p = sanitizeToastPrefs({ speed: "fast", motion: "always" }) as Record<string, unknown>;
    expect(p.speed).toBeUndefined();
    expect(p.motion).toBeUndefined();
  });

  it("toutes les valeurs listées sont acceptées telles quelles", () => {
    for (const position of TOAST_POSITIONS) expect(sanitizeToastPrefs({ position }).position).toBe(position);
    for (const enter of TOAST_ENTER_ANIMS) expect(sanitizeToastPrefs({ enter }).enter).toBe(enter);
    for (const exit of TOAST_EXIT_ANIMS) expect(sanitizeToastPrefs({ exit }).exit).toBe(exit);
  });
});

describe("positionInfo", () => {
  it("déduit le bord d'arrivée de la position", () => {
    expect(positionInfo("bottom-right")).toMatchObject({ top: false, hx: 1, vy: 1 });
    expect(positionInfo("top-left")).toMatchObject({ top: true, hx: -1, vy: -1 });
    expect(positionInfo("top-center")).toMatchObject({ top: true, hx: 0, vy: -1 });
  });
});

describe("intégration à l'apparence", () => {
  it("DEFAULT_APPEARANCE et sanitizeAppearance(null) portent les réglages par défaut", () => {
    expect(DEFAULT_APPEARANCE.toast).toEqual(DEFAULT_TOAST_PREFS);
    expect(sanitizeAppearance(null).toast).toEqual(DEFAULT_TOAST_PREFS);
  });

  it("un ancien stockage sans `toast` reste valide", () => {
    expect(sanitizeAppearance({ radius: 8 }).toast).toEqual(DEFAULT_TOAST_PREFS);
  });

  it("un `toast` partiel est complété et assaini", () => {
    expect(sanitizeAppearance({ toast: { position: "top-center", enter: "nope" } }).toast)
      .toEqual({ ...DEFAULT_TOAST_PREFS, position: "top-center" });
  });
});

describe("calmToastAnim (niveau « Réduit »)", () => {
  it("remplace tout mouvement par un fondu, garde « Aucune »", () => {
    for (const k of ["slide", "rise", "scale", "pop", "blur", "swipe", "fade"]) expect(calmToastAnim(k)).toBe("fade");
    expect(calmToastAnim("none")).toBe("none");
  });
});
