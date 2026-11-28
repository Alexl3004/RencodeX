import { describe, expect, it } from "vitest";
import { lensSource, parseLensPrefs, toPreciseTimestamp } from "../previewModel";

describe("lensSource", () => {
  it("centre la zone sous le pointeur, à l'échelle de l'image d'origine", () => {
    // 1920×1080 affiché en 480×270 (échelle 0,25) : loupe de 120 px ×3 → 160 px d'origine.
    const r = lensSource({ w: 480, h: 270 }, { w: 1920, h: 1080 }, { x: 240, y: 135 }, 120, 3);
    expect(r).toEqual({ sx: 880, sy: 460, sw: 160, sh: 160 });
  });
  it("tient compte des bandes noires (object-fit: contain)", () => {
    // 4:3 dans un cadre 16:9 : bandes de 60 px à gauche et à droite.
    const r = lensSource({ w: 480, h: 270 }, { w: 1440, h: 1080 }, { x: 60, y: 0 }, 90, 3);
    expect(r?.sx).toBeCloseTo(-60);
    expect(lensSource({ w: 480, h: 270 }, { w: 1440, h: 1080 }, { x: 30, y: 100 }, 90, 3)).toBeNull();
  });
  it("renvoie null si une taille est inconnue", () => {
    expect(lensSource({ w: 480, h: 270 }, { w: 0, h: 0 }, { x: 10, y: 10 }, 90, 3)).toBeNull();
  });
});

describe("toPreciseTimestamp", () => {
  it("garde les millisecondes", () => {
    expect(toPreciseTimestamp(3320)).toBe("00:00:03.320");
    expect(toPreciseTimestamp(3_725_007)).toBe("01:02:05.007");
    expect(toPreciseTimestamp(-5)).toBe("00:00:00.000");
  });
});

describe("parseLensPrefs", () => {
  it("relit les réglages valides et retombe sur le défaut sinon", () => {
    expect(parseLensPrefs('{"zoom":3,"size":2}', 5, 3)).toEqual({ zoom: 3, size: 2 });
    expect(parseLensPrefs(null, 5, 3)).toEqual({ zoom: 1, size: 1 });
    expect(parseLensPrefs("pas du json", 5, 3)).toEqual({ zoom: 1, size: 1 });
    expect(parseLensPrefs('{"zoom":9,"size":-1}', 5, 3)).toEqual({ zoom: 1, size: 1 });
    expect(parseLensPrefs('{"zoom":2.5,"size":"2"}', 5, 3)).toEqual({ zoom: 1, size: 1 });
  });
});
