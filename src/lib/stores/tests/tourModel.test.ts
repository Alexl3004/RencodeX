import { describe, it, expect } from "vitest";
import {
  TOUR_STEPS, TOUR_STEP_COUNT, TOUR_DONE_KEY, clampTourIndex, tourSelector,
  computePlacement, spotlightRect, type Rect,
} from "../app/tourModel";

const VIEW = { w: 1000, h: 800 };
const BUBBLE = { w: 320, h: 160 };
const rect = (top: number, left: number, width = 100, height = 40): Rect => ({ top, left, width, height });

describe("étapes", () => {
  it("8 étapes : fichiers, dossier, encodage, 4 onglets centraux, paramètres", () => {
    expect(TOUR_STEP_COUNT).toBe(8);
    expect(TOUR_STEPS.map((s) => s.id)).toEqual([
      "add-files", "output-dir", "encode",
      "tab-encoding", "tab-renaming", "tab-stats", "tab-logs",
      "settings",
    ]);
  });

  it("identifiants et cibles uniques, textes renseignés", () => {
    expect(new Set(TOUR_STEPS.map((s) => s.id)).size).toBe(TOUR_STEP_COUNT);
    expect(new Set(TOUR_STEPS.map((s) => s.target)).size).toBe(TOUR_STEP_COUNT);
    for (const s of TOUR_STEPS) expect(s.title.trim() && s.text.trim()).toBeTruthy();
  });

  it("pas de jargon technique dans les textes", () => {
    for (const s of TOUR_STEPS) expect(`${s.title} ${s.text}`).not.toMatch(/NVENC|\bCQ\b|\bSHA|ffprobe/i);
  });

  it("sélecteur et clé de stockage", () => {
    expect(tourSelector(TOUR_STEPS[0])).toBe('[data-tour="add-files"]');
    expect(TOUR_DONE_KEY).toBe("rencodeX:tourDone");
  });

  it("clampTourIndex borne et tolère les valeurs invalides", () => {
    expect(clampTourIndex(-1)).toBe(0);
    expect(clampTourIndex(99)).toBe(TOUR_STEP_COUNT - 1);
    expect(clampTourIndex(1.8)).toBe(1);
    expect(clampTourIndex(NaN)).toBe(0);
  });
});

describe("computePlacement", () => {
  it("préfère le dessous quand il y a de la place", () => {
    const p = computePlacement(rect(100, 400), BUBBLE, VIEW);
    expect(p.side).toBe("bottom");
    expect(p.top).toBe(100 + 40 + 14);
    expect(p.left).toBe(450 - 160); // centrée sur l'élément
  });

  it("passe au-dessus si le dessous est trop juste", () => {
    const p = computePlacement(rect(700, 400), BUBBLE, VIEW);
    expect(p.side).toBe("top");
    expect(p.top).toBe(700 - 14 - 160);
  });

  it("passe sur le côté quand ni dessus ni dessous ne conviennent", () => {
    const tall = rect(50, 20, 100, 700); // occupe presque toute la hauteur
    const p = computePlacement(tall, BUBBLE, VIEW);
    expect(p.side).toBe("right");
    expect(p.left).toBe(20 + 100 + 14);
  });

  it("à gauche si la droite est aussi trop étroite", () => {
    const tall = rect(50, 880, 100, 700);
    expect(computePlacement(tall, BUBBLE, VIEW).side).toBe("left");
  });

  it("reste toujours dans la fenêtre", () => {
    for (const r of [rect(0, 0), rect(0, 950), rect(760, 0), rect(760, 950), rect(400, 500, 900, 700)]) {
      const p = computePlacement(r, BUBBLE, VIEW);
      expect(p.left).toBeGreaterThanOrEqual(12);
      expect(p.top).toBeGreaterThanOrEqual(12);
      expect(p.left + BUBBLE.w).toBeLessThanOrEqual(VIEW.w - 12);
      expect(p.top + BUBBLE.h).toBeLessThanOrEqual(VIEW.h - 12);
    }
  });

  it("la flèche suit l'élément et reste dans la bulle", () => {
    const edge = computePlacement(rect(100, 960, 30, 40), BUBBLE, VIEW);
    expect(edge.arrow).toBeGreaterThanOrEqual(16);
    expect(edge.arrow).toBeLessThanOrEqual(BUBBLE.w - 16);
    const mid = computePlacement(rect(100, 400), BUBBLE, VIEW);
    expect(mid.arrow).toBe(160); // centre de la bulle
  });

  it("fenêtre minuscule : ne plante pas et renvoie des nombres finis", () => {
    const p = computePlacement(rect(10, 10), BUBBLE, { w: 200, h: 100 });
    expect(Number.isFinite(p.top) && Number.isFinite(p.left) && Number.isFinite(p.arrow)).toBe(true);
  });
});

describe("spotlightRect", () => {
  it("agrandit de 6 px de chaque côté par défaut", () => {
    expect(spotlightRect(rect(100, 200, 50, 30))).toEqual({ top: 94, left: 194, width: 62, height: 42 });
  });
  it("marge personnalisée", () => {
    expect(spotlightRect(rect(10, 10, 10, 10), 0)).toEqual(rect(10, 10, 10, 10));
  });
});
