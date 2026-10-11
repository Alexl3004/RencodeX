import { describe, it, expect } from "vitest";
import {
  DEFAULT_MOTION, MOTION_SPEED_FACTOR, HIT_DURATION_MS,
  MOTION_LEVELS, TAB_ANIMS, SURFACE_ANIMS, HIT_STYLES,
  sanitizeMotion, resolveMotion, motionAttrs, motionCssVars,
} from "../appearance/motionModel";
import { DEFAULT_APPEARANCE, sanitizeAppearance } from "../appearance/appearanceModel";

describe("sanitizeMotion", () => {
  it("renvoie les valeurs par défaut pour null / non-objet / vide", () => {
    expect(sanitizeMotion(null)).toEqual(DEFAULT_MOTION);
    expect(sanitizeMotion("x")).toEqual(DEFAULT_MOTION);
    expect(sanitizeMotion({})).toEqual(DEFAULT_MOTION);
  });

  it("rejette les valeurs hors liste et garde les valides", () => {
    const m = sanitizeMotion({ level: "turbo", speed: "slow", tab: "spin", modal: "zoom", menu: "fade", hit: "flash", hitDuration: "forever" });
    expect(m.level).toBe(DEFAULT_MOTION.level);
    expect(m.speed).toBe("slow");
    expect(m.tab).toBe(DEFAULT_MOTION.tab);
    expect(m.modal).toBe("zoom");
    expect(m.menu).toBe("fade");
    expect(m.hit).toBe("flash");
    expect(m.hitDuration).toBe(DEFAULT_MOTION.hitDuration);
  });

  it("n'accepte que de vrais booléens", () => {
    const m = sanitizeMotion({ smoothScroll: false, sidebar: "no", hover: 0, progress: false, pulse: null });
    expect(m.smoothScroll).toBe(false);
    expect(m.sidebar).toBe(true);
    expect(m.hover).toBe(true);
    expect(m.progress).toBe(false);
    expect(m.pulse).toBe(true);
  });

  it("toutes les valeurs listées sont acceptées telles quelles", () => {
    for (const level of MOTION_LEVELS) expect(sanitizeMotion({ level }).level).toBe(level);
    for (const tab of TAB_ANIMS) expect(sanitizeMotion({ tab }).tab).toBe(tab);
    for (const modal of SURFACE_ANIMS) expect(sanitizeMotion({ modal }).modal).toBe(modal);
    for (const menu of SURFACE_ANIMS) expect(sanitizeMotion({ menu }).menu).toBe(menu);
    for (const hit of HIT_STYLES) expect(sanitizeMotion({ hit }).hit).toBe(hit);
  });

  it("reprend l'ancienne vitesse / l'ancien « mouvement » des notifications si le nouveau réglage est absent", () => {
    const m = sanitizeMotion(undefined, { speed: "fast", motion: "always" });
    expect(m.speed).toBe("fast");
    expect(m.os).toBe("always");
    // un réglage déjà enregistré l'emporte sur l'héritage
    expect(sanitizeMotion({ speed: "slow" }, { speed: "fast" }).speed).toBe("slow");
    // héritage invalide ignoré
    expect(sanitizeMotion(null, { speed: "warp", motion: 3 })).toEqual(DEFAULT_MOTION);
  });
});

describe("resolveMotion", () => {
  it("Complet : les réglages tels quels, échelle = vitesse", () => {
    const r = resolveMotion({ ...DEFAULT_MOTION, tab: "slide", modal: "zoom", menu: "zoom", speed: "fast" });
    expect(r).toMatchObject({ level: "full", scale: MOTION_SPEED_FACTOR.fast, tab: "slide", modal: "zoom", menu: "zoom", smoothScroll: true, pulse: true, sidebar: true });
  });

  it("Réduit : plus de glissement, de zoom, de pulsation ni de défilement animé", () => {
    const r = resolveMotion({ ...DEFAULT_MOTION, level: "reduced", tab: "slide", modal: "zoom", menu: "zoom", hit: "flash" });
    expect(r.tab).toBe("fade");
    expect(r.modal).toBe("fade");
    expect(r.menu).toBe("fade");
    expect(r.hit).toBe("fade");
    expect(r.pulse).toBe(false);
    expect(r.smoothScroll).toBe(false);
    expect(r.sidebar).toBe(false);
    // les retours d'état restent
    expect(r.hover).toBe(true);
    expect(r.progress).toBe(true);
    expect(r.scale).toBe(1);
  });

  it("Réduit : un choix « Aucune » reste « Aucune »", () => {
    const r = resolveMotion({ ...DEFAULT_MOTION, level: "reduced", tab: "none", modal: "none", menu: "none" });
    expect([r.tab, r.modal, r.menu]).toEqual(["none", "none", "none"]);
  });

  it("Aucun : tout est coupé et l'échelle vaut 0", () => {
    const r = resolveMotion({ ...DEFAULT_MOTION, level: "none" });
    expect(r).toMatchObject({
      level: "none", scale: 0, smoothScroll: false, tab: "none", sidebar: false,
      modal: "none", menu: "none", hover: false, progress: false, pulse: false, hit: "none",
    });
  });

  it("la durée du surlignage suit le réglage, quel que soit le niveau", () => {
    expect(resolveMotion({ ...DEFAULT_MOTION, hitDuration: "long" }).hitMs).toBe(HIT_DURATION_MS.long);
    expect(resolveMotion({ ...DEFAULT_MOTION, level: "none", hitDuration: "short" }).hitMs).toBe(HIT_DURATION_MS.short);
  });
});

describe("variables CSS et attributs", () => {
  it("--motion-scale reflète la vitesse, 0 au niveau Aucun", () => {
    expect(motionCssVars(resolveMotion(DEFAULT_MOTION))["--motion-scale"]).toBe("1");
    expect(motionCssVars(resolveMotion({ ...DEFAULT_MOTION, speed: "slow" }))["--motion-scale"]).toBe("1.6");
    expect(motionCssVars(resolveMotion({ ...DEFAULT_MOTION, level: "none" }))["--motion-scale"]).toBe("0");
    expect(motionCssVars(resolveMotion({ ...DEFAULT_MOTION, hitDuration: "short" }))["--hit-duration"]).toBe("1200ms");
  });

  it("attributs data-* lus par app.css", () => {
    const a = motionAttrs(resolveMotion(DEFAULT_MOTION));
    expect(a).toMatchObject({
      "data-motion": "full", "data-m-tab": "slide", "data-m-sidebar": "animated", "data-m-modal": "fade",
      "data-m-menu": "zoom", "data-m-hover": "animated", "data-m-progress": "smooth", "data-m-pulse": "on",
      "data-m-hit": "fade", "data-smooth-scroll": "on", "data-hit-ms": "1800",
    });
    const off = motionAttrs(resolveMotion({ ...DEFAULT_MOTION, level: "none" }));
    expect(off).toMatchObject({
      "data-motion": "none", "data-m-tab": "none", "data-m-sidebar": "instant", "data-m-hover": "instant",
      "data-m-progress": "instant", "data-m-pulse": "off", "data-smooth-scroll": "off",
    });
  });
});

describe("intégration à l'apparence", () => {
  it("DEFAULT_APPEARANCE et sanitizeAppearance(null) portent les réglages par défaut", () => {
    expect(DEFAULT_APPEARANCE.motion).toEqual(DEFAULT_MOTION);
    expect(sanitizeAppearance(null).motion).toEqual(DEFAULT_MOTION);
  });

  it("un ancien stockage sans `motion` reste valide", () => {
    expect(sanitizeAppearance({ radius: 8 }).motion).toEqual(DEFAULT_MOTION);
  });

  it("migre toast.speed / toast.motion vers les réglages globaux", () => {
    const a = sanitizeAppearance({ toast: { speed: "slow", motion: "always", position: "top-left" } });
    expect(a.motion.speed).toBe("slow");
    expect(a.motion.os).toBe("always");
    expect(a.toast.position).toBe("top-left");
    expect((a.toast as Record<string, unknown>).speed).toBeUndefined();
  });

  it("un `motion` partiel est complété et assaini", () => {
    expect(sanitizeAppearance({ motion: { level: "reduced", tab: "zzz" } }).motion)
      .toEqual({ ...DEFAULT_MOTION, level: "reduced" });
  });
});
