import { describe, it, expect } from "vitest";
import {
  DEFAULT_APPEARANCE, cssVars, exportThemes, parseThemesFile, sanitizeAppearance,
  sanitizeFontName, uniqueLabel, type CustomTheme,
} from "../appearance/appearanceModel";

describe("sanitizeAppearance", () => {
  it("renvoie les valeurs par défaut pour du contenu absent ou corrompu", () => {
    for (const bad of [null, undefined, 42, "x", []]) {
      expect(sanitizeAppearance(bad)).toMatchObject({ uiScale: 100, density: "normal", radius: 6, sidebarWidth: 200, showNavDesc: true });
    }
  });
  it("borne les nombres et rejette les valeurs inconnues", () => {
    const s = sanitizeAppearance({ uiScale: 400, radius: -5, sidebarWidth: 9999, density: "huge", showNavDesc: false });
    expect(s).toMatchObject({ uiScale: 150, radius: 0, sidebarWidth: 320, density: "normal", showNavDesc: false });
  });
  it("taille du texte : valeur inconnue → normal", () => {
    expect(sanitizeAppearance({ fontScale: "gigantic" }).fontScale).toBe("normal");
    expect(sanitizeAppearance({ fontScale: "xlarge" }).fontScale).toBe("xlarge");
  });
  it("ne garde que des couleurs d'état hexadécimales valides", () => {
    const s = sanitizeAppearance({ status: { success: "#ABCDEF", danger: "red", warning: 3 } });
    expect(s.status).toEqual({ success: "#abcdef" });
  });
  it("écarte les thèmes invalides et les identifiants en double", () => {
    const ok = { id: "a", label: "A", dark: true, bg: "#111111", accent: "#222222" };
    const s = sanitizeAppearance({ customThemes: [ok, { ...ok, label: "B" }, { id: "c", label: "", bg: "#111", accent: "#222" }, { id: "d", label: "D", bg: "nope", accent: "#222" }, null] });
    expect(s.customThemes.map((t) => t.id)).toEqual(["a"]);
  });
});

describe("sanitizeFontName", () => {
  it("retire les caractères qui permettraient d'injecter du CSS", () => {
    expect(sanitizeFontName('Arial"; background:url(x)')).toBe("Arial background:url(x)");
    expect(sanitizeFontName("a{b}c\nd")).toBe("abcd");
    expect(sanitizeFontName(5)).toBe("");
  });
});

describe("cssVars", () => {
  it("valeurs par défaut : arrondi 6, barre 200, hauteurs standard, polices et états non surchargés", () => {
    const v = cssVars(DEFAULT_APPEARANCE);
    expect(v["--radius-sm"]).toBe("6px");
    expect(v["--sidebar-w"]).toBe("200px");
    expect(v["--nav-item-h"]).toBe("48px");
    expect(v["--row-h"]).toBe("44px");
    expect(v["--font-ui"]).toBeNull();
    expect(v["--color-danger"]).toBeNull();
  });
  it("densité compacte et confortable", () => {
    expect(cssVars({ ...DEFAULT_APPEARANCE, density: "compact" })["--row-h"]).toBe("37.4px");
    expect(cssVars({ ...DEFAULT_APPEARANCE, density: "comfortable" })["--nav-item-h"]).toBe("55.2px");
  });
  it("taille du texte : normal ne surcharge rien, grand met à l'échelle --fs-*", () => {
    const n = cssVars(DEFAULT_APPEARANCE);
    expect(n["--fs-xs"]).toBeNull();
    const l = cssVars({ ...DEFAULT_APPEARANCE, fontScale: "large" });
    expect(l["--fs-xs"]).toBe("12.1px");
    expect(l["--fs-sm"]).toBe("13.2px");
    expect(cssVars({ ...DEFAULT_APPEARANCE, fontScale: "small" })["--fs-2xs"]).toBe("9.2px");
  });
  it("police personnalisée avec repli sur la pile par défaut", () => {
    const v = cssVars({ ...DEFAULT_APPEARANCE, fontUi: "Inter" });
    expect(v["--font-ui"]).toMatch(/^"Inter", "Segoe UI Variable Text"/);
  });
});

describe("thèmes : export / import", () => {
  const themes: CustomTheme[] = [
    { id: "1", label: "Nuit", dark: true, bg: "#101010", accent: "#ff8800", status: { danger: "#ff0000" } },
    { id: "2", label: "Jour", dark: false, bg: "#fafafa", accent: "#0044ff" },
  ];
  it("aller-retour sans perte (hors identifiants)", () => {
    const { themes: back, skipped } = parseThemesFile(exportThemes(themes));
    expect(skipped).toBe(0);
    expect(back).toEqual([
      { label: "Nuit", dark: true, bg: "#101010", accent: "#ff8800", status: { danger: "#ff0000" } },
      { label: "Jour", dark: false, bg: "#fafafa", accent: "#0044ff" },
    ]);
  });
  it("accepte un thème isolé ou un tableau, compte les entrées ignorées", () => {
    expect(parseThemesFile(JSON.stringify(themes[0])).themes).toHaveLength(1);
    const r = parseThemesFile(JSON.stringify([themes[0], { label: "x" }]));
    expect(r.themes).toHaveLength(1);
    expect(r.skipped).toBe(1);
  });
  it("refuse un fichier invalide ou sans thème valide", () => {
    expect(() => parseThemesFile("pas du json")).toThrow(/JSON/);
    expect(() => parseThemesFile(JSON.stringify({ themes: [{}] }))).toThrow(/Aucun thème/);
  });
});

describe("uniqueLabel", () => {
  it("suffixe en cas de doublon, sans tenir compte de la casse", () => {
    expect(uniqueLabel("Nuit", [])).toBe("Nuit");
    expect(uniqueLabel("nuit", ["Nuit"])).toBe("nuit (2)");
    expect(uniqueLabel("Nuit", ["Nuit", "Nuit (2)"])).toBe("Nuit (3)");
    expect(uniqueLabel("  ", [])).toBe("Thème");
  });
});
describe("motion (animations de toute l'application)", () => {
  it("« system » par défaut, « always » accepté, le reste rejeté", () => {
    expect(sanitizeAppearance({}).motion.os).toBe("system");
    expect(sanitizeAppearance(null).motion.os).toBe("system");
    expect(sanitizeAppearance({ motion: { os: "always" } }).motion.os).toBe("always");
    expect(sanitizeAppearance({ motion: { os: "off" } }).motion.os).toBe("system");
  });

  it("migre l'ancien réglage stocké dans toast.motion", () => {
    expect(sanitizeAppearance({ toast: { motion: "always" } }).motion.os).toBe("always");
    expect(sanitizeAppearance({ toast: { motion: "system" } }).motion.os).toBe("system");
  });

  it("le réglage global prime sur l'ancien emplacement", () => {
    expect(sanitizeAppearance({ motion: { os: "system" }, toast: { motion: "always" } }).motion.os).toBe("system");
  });
});
