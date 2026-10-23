import { describe, expect, it, vi } from "vitest";
import {
  SIZE_STORAGE_KEY, computeAutoSize, createSizeOverrides, heightCap, parseOverrides, placeWindow, resolveSize, widthCap,
  type KeyValueStorage, type Size,
} from "../windowSizing";
import { createAutoSizer } from "../autoSizer";

const LIM = { minWidth: 560, minHeight: 320 };
const VP = { width: 1920, height: 1080 };

const memStorage = (init: Record<string, string> = {}): KeyValueStorage & { data: Record<string, string> } => {
  const data = { ...init };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
};

describe("bornes (spec C)", () => {
  it("hauteur : max(320, min(85vh, 900))", () => {
    expect(heightCap(1080)).toBe(900);          // 918 → 900
    expect(heightCap(900)).toBeCloseTo(765);    // 85 %
    expect(heightCap(600)).toBeCloseTo(510);
    expect(heightCap(300)).toBe(320);           // plancher
  });
  it("largeur : min(85vw, 1100)", () => {
    expect(widthCap(1920)).toBe(1100);
    expect(widthCap(960)).toBeCloseTo(816);
  });
  it("second écran : les bornes suivent le viewport passé, pas un écran fixe", () => {
    expect(heightCap(1440)).toBe(900);
    expect(heightCap(768)).toBeCloseTo(652.8);
    expect(widthCap(1366)).toBeCloseTo(1161.1 > 1100 ? 1100 : 1161.1);
  });
});

describe("computeAutoSize", () => {
  it("contenu court → taille du contenu (≥ minimums)", () => {
    expect(computeAutoSize({ width: 700, height: 400 }, VP, LIM)).toEqual({ width: 700, height: 400 });
    expect(computeAutoSize({ width: 300, height: 100 }, VP, LIM)).toEqual({ width: 560, height: 320 });
  });
  it("contenu long → plafonné (hauteur 900 sur 1080 ; 85 % sur 960×600)", () => {
    expect(computeAutoSize({ width: 2000, height: 2000 }, VP, LIM)).toEqual({ width: 1100, height: 900 });
    const small = computeAutoSize({ width: 2000, height: 2000 }, { width: 960, height: 600 }, LIM);
    expect(small.height).toBe(510);
    expect(small.width).toBe(816);
  });
  it("mesure invalide → minimums, jamais une taille intermédiaire", () => {
    for (const bad of [null, { width: 0, height: 0 }, { width: NaN, height: 500 }, { width: 700, height: -1 }]) {
      expect(computeAutoSize(bad, VP, LIM)).toEqual({ width: 560, height: 320 });
    }
  });
  it("viewport plus petit que les minimums : les minimums sont recadrés au plafond", () => {
    expect(computeAutoSize(null, { width: 600, height: 300 }, LIM)).toEqual({ width: 510, height: 320 });
  });
});

describe("précédence override (spec A)", () => {
  const auto: Size = { width: 800, height: 500 };
  it("sans override → auto", () => expect(resolveSize(auto, null, VP, LIM)).toEqual(auto));
  it("l'override gagne, même plus petit ou plus grand que l'auto", () => {
    expect(resolveSize(auto, { width: 600, height: 340 }, VP, LIM)).toEqual({ width: 600, height: 340 });
    expect(resolveSize(auto, { width: 1000, height: 700 }, VP, LIM)).toEqual({ width: 1000, height: 700 });
  });
  it("jamais agrandi : un override < contenu reste tel quel", () => {
    expect(resolveSize({ width: 1100, height: 900 }, { width: 600, height: 340 }, VP, LIM).height).toBe(340);
  });
  it("recadré (jamais agrandi) si le viewport a rétréci (autre écran)", () => {
    expect(resolveSize(auto, { width: 1500, height: 1000 }, { width: 960, height: 600 }, LIM)).toEqual({ width: 936, height: 576 });
  });
});

describe("persistance des overrides", () => {
  it("set / get / has / clear par WindowId, indépendants", () => {
    const st = memStorage();
    const o = createSizeOverrides(st);
    o.set("encoding-audio", { width: 700.4, height: 410.6 });
    expect(o.get("encoding-audio")).toEqual({ width: 700, height: 411 });
    expect(o.has("encoding-presets")).toBe(false);
    o.clear("encoding-audio");
    expect(o.has("encoding-audio")).toBe(false);
  });
  it("survit au redémarrage (nouvelle instance, même stockage)", () => {
    const st = memStorage();
    createSizeOverrides(st).set("settings-ffmpeg", { width: 640, height: 480 });
    expect(createSizeOverrides(st).get("settings-ffmpeg")).toEqual({ width: 640, height: 480 });
    expect(st.data[SIZE_STORAGE_KEY]).toContain("settings-ffmpeg");
  });
  it("JSON corrompu / entrées invalides / stockage absent : pas d'exception", () => {
    expect(parseOverrides("{pas du json")).toEqual({});
    expect(parseOverrides('[1,2]')).toEqual({});
    expect(parseOverrides(JSON.stringify({ a: { width: 1, height: 2 }, b: { width: "x" }, c: null }))).toEqual({ a: { width: 1, height: 2 } });
    const o = createSizeOverrides(null);
    o.set("x", { width: 5, height: 6 });
    expect(o.get("x")).toEqual({ width: 5, height: 6 });
  });
  it("ignore une taille invalide", () => {
    const o = createSizeOverrides(memStorage());
    o.set("x", { width: 0, height: 10 });
    expect(o.has("x")).toBe(false);
  });
});

function rig(opts: { override?: Size; natural?: Size | null } = {}) {
  const log: string[] = [];
  const overrides = createSizeOverrides(memStorage());
  if (opts.override) overrides.set("w", opts.override);
  let natural = opts.natural === undefined ? { width: 700, height: 450 } : opts.natural;
  const applied: Size[] = [];
  const sizer = createAutoSizer({
    id: "w", limits: LIM, overrides, viewport: () => VP,
    beginMeasure: () => log.push("begin"), endMeasure: () => log.push("end"),
    measure: () => { log.push("measure"); return natural; },
    apply: (s) => { log.push("apply"); applied.push(s); },
    reveal: () => log.push("reveal"),
  });
  return { sizer, log, applied, overrides, setNatural: (n: Size | null) => { natural = n; } };
}

describe("pas de flash : ordre mesure → affichage (spec B)", () => {
  it("mesure, puis taille, puis affichage — dans cet ordre, une seule fois", () => {
    const r = rig();
    r.sizer.start();
    expect(r.log).toEqual(["begin", "measure", "end", "apply", "reveal"]);
    r.sizer.refresh();
    expect(r.log.filter((x) => x === "reveal")).toHaveLength(1);
  });
  it("rien n'est affiché avant start()", () => {
    const r = rig();
    expect(r.sizer.revealed).toBe(false);
    r.sizer.refresh(); // sans effet avant la première mesure
    expect(r.log).toEqual([]);
  });
  it("mesure impossible : affichage à la taille minimale, jamais plus grande", () => {
    const r = rig({ natural: null });
    r.sizer.start();
    expect(r.applied).toEqual([{ width: 560, height: 320 }]);
    expect(r.log.at(-1)).toBe("reveal");
  });
  it("avec override : la première apparition est directement à la taille mémorisée", () => {
    const r = rig({ override: { width: 620, height: 360 } });
    r.sizer.start();
    expect(r.applied).toEqual([{ width: 620, height: 360 }]);
    expect(r.log.indexOf("apply")).toBeLessThan(r.log.indexOf("reveal"));
  });
});

describe("override vs contenu, reset", () => {
  it("le contenu qui grandit ne touche pas l'override", () => {
    const r = rig({ override: { width: 620, height: 360 } });
    r.sizer.start();
    r.setNatural({ width: 900, height: 880 });
    r.sizer.refresh();
    expect(r.applied).toHaveLength(1);
    expect(r.overrides.get("w")).toEqual({ width: 620, height: 360 });
  });
  it("sans override, le contenu qui change recalcule l'auto-size", () => {
    const r = rig();
    r.sizer.start();
    r.setNatural({ width: 700, height: 600 });
    r.sizer.refresh();
    expect(r.applied.at(-1)).toEqual({ width: 700, height: 600 });
  });
  it("redimensionnement manuel → override mémorisé, puis gèle l'auto-size", () => {
    const r = rig();
    r.sizer.start();
    r.sizer.userResized({ width: 650, height: 380 });
    expect(r.overrides.get("w")).toEqual({ width: 650, height: 380 });
    r.setNatural({ width: 700, height: 800 });
    r.sizer.refresh();
    expect(r.applied).toHaveLength(1);
  });
  it("reset : supprime l'override, ré-applique l'auto, la main revient à l'auto-size", () => {
    const r = rig({ override: { width: 620, height: 360 } });
    r.sizer.start();
    r.sizer.reset();
    expect(r.overrides.has("w")).toBe(false);
    expect(r.applied.at(-1)).toEqual({ width: 700, height: 450 });
    r.setNatural({ width: 700, height: 500 });
    r.sizer.refresh();
    expect(r.applied.at(-1)).toEqual({ width: 700, height: 500 });
  });
  it("reset ne ré-affiche pas (pas de second reveal)", () => {
    const r = rig({ override: { width: 620, height: 360 } });
    const spy = vi.fn();
    r.sizer.start();
    r.sizer.reset();
    spy(r.log.filter((x) => x === "reveal").length);
    expect(spy).toHaveBeenCalledWith(1);
  });
});

describe("position : centrée, jamais clippée", () => {
  it("centre horizontalement, sous la barre de titre", () => {
    expect(placeWindow({ width: 800, height: 500 }, VP, 48)).toEqual({ x: 560, y: 48 });
  });
  it("recadrée aux bords (petit écran)", () => {
    const p = placeWindow({ width: 936, height: 576 }, { width: 960, height: 600 }, 48);
    expect(p.x).toBeGreaterThanOrEqual(12);
    expect(p.x + 936).toBeLessThanOrEqual(960 - 12);
    expect(p.y + 576).toBeLessThanOrEqual(600 - 12);
  });
});

describe("largeur de lecture (WINDOW_META.width)", () => {
  it("la largeur naturelle est plafonnée à maxWidth, pas à 1100", () => {
    const lim = { ...LIM, maxWidth: 860 };
    expect(computeAutoSize({ width: 2000, height: 400 }, VP, lim).width).toBe(860);
    expect(computeAutoSize({ width: 700, height: 400 }, VP, lim).width).toBe(700);
  });
  it("85vw reste prioritaire sur petit écran ; maxWidth < minWidth ne passe pas sous minWidth", () => {
    expect(computeAutoSize({ width: 2000, height: 400 }, { width: 960, height: 600 }, { ...LIM, maxWidth: 860 }).width).toBe(816);
    expect(computeAutoSize({ width: 2000, height: 400 }, VP, { ...LIM, maxWidth: 300 }).width).toBe(560);
  });
});

describe("suivi du contenu : croissance seulement, figé pendant l'interaction", () => {
  it("grandit si le contenu dépasse, ne rétrécit jamais", () => {
    const r = rig();
    r.sizer.start();
    r.setNatural({ width: 700, height: 700 }); r.sizer.refresh();
    expect(r.applied.at(-1)).toEqual({ width: 700, height: 700 });
    r.setNatural({ width: 700, height: 400 }); r.sizer.refresh();
    expect(r.applied).toHaveLength(2); // pas de nouvelle application : pas de rétrécissement
  });
  it("viewport (force) peut rétrécir", () => {
    const r = rig();
    r.sizer.start();
    r.setNatural({ width: 700, height: 700 }); r.sizer.refresh();
    r.setNatural({ width: 700, height: 400 }); r.sizer.refresh({ force: true });
    expect(r.applied.at(-1)).toEqual({ width: 700, height: 400 });
  });
  it("figé : rien ne bouge pendant l'interaction, la croissance est appliquée au dégel", () => {
    const r = rig();
    r.sizer.start();
    r.sizer.freeze();
    r.setNatural({ width: 700, height: 800 }); r.sizer.refresh();
    expect(r.applied).toHaveLength(1);
    r.sizer.thaw();
    expect(r.applied.at(-1)).toEqual({ width: 700, height: 800 });
  });
  it("sous-vues (Discord) : après stopFollowing, un changement de vue ne redimensionne pas", () => {
    const r = rig();
    r.sizer.start();
    r.setNatural({ width: 700, height: 520 }); r.sizer.refresh(); // chargement asynchrone
    r.sizer.stopFollowing();
    r.setNatural({ width: 700, height: 800 }); r.sizer.refresh(); // autre sous-vue, plus grande
    expect(r.applied.at(-1)).toEqual({ width: 700, height: 520 });
  });
  it("override : l'auto-size est suspendu (même après dégel) jusqu'au reset", () => {
    const r = rig();
    r.sizer.start();
    r.sizer.userResized({ width: 650, height: 380 });
    r.sizer.freeze(); r.setNatural({ width: 700, height: 900 }); r.sizer.thaw();
    expect(r.applied).toHaveLength(1);
    r.sizer.reset();
    expect(r.applied.at(-1)).toEqual({ width: 700, height: 900 });
  });
});
