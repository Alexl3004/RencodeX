// Visite guidée et conseils : textes fidèles aux réglages, éléments visés existants, placement de la bulle.
import { describe, expect, it } from "vitest";
import { centered, computePlacement, spotlightRect, tourSteps, type TourContext } from "../app/tourModel";
import { parseTips, pickTip, tipFor, TIP_IDS, type TipContext } from "../app/tipsModel";

const sources = import.meta.glob("/src/**/*.{ts,svelte}", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const BASE: TourContext = { files: 0, inspector: true, encoding: false, recap: true, source: "keep" };
const CONTEXTS: TourContext[] = [0, 4].flatMap((files) => [true, false].flatMap((inspector) => [true, false].flatMap((encoding) =>
  [true, false].flatMap((recap) => (["keep", "move", "trash"] as const).map((source) => ({ files, inspector, encoding, recap, source }))))));
const step = (c: Partial<TourContext>, i: number) => tourSteps({ ...BASE, ...c })[i];

describe("visite guidée", () => {
  it("chaque étape désigne un élément qui existe dans l'interface", () => {
    const markup = Object.entries(sources).filter(([p]) => !p.includes("/tests/")).map(([, s]) => s).join("\n");
    const targets = new Set(CONTEXTS.flatMap((c) => tourSteps(c).flatMap((s) => s.targets)));
    expect(targets.size).toBeGreaterThan(5);
    for (const t of targets) expect(markup.includes(`data-tour="${t}"`) || markup.includes(`dataTour: "${t}"`), t).toBe(true);
  });

  it("les espaces présentés portent le nom affiché dans le rail", () => {
    const rail = sources["/src/ui/AppRail.svelte"];
    for (const [name] of tourSteps(BASE)[3].places ?? []) expect(rail, name).toContain(`label: "${name}"`);
  });

  it("quatre étapes, quel que soit l'état de l'app", () => {
    for (const c of CONTEXTS) expect(tourSteps(c).map((s) => s.id)).toEqual(["add", "settings", "launch", "rest"]);
  });

  it("ne promet ni la revue ni des originaux conservés quand les réglages disent le contraire", () => {
    expect(step({}, 0).text).toContain("conservés");
    expect(step({ source: "trash" }, 0).text).toContain("Corbeille");
    expect(step({ source: "move" }, 0).text).toContain("déplacé");
    expect(step({}, 2).text).toContain("revue : rien ne démarre");
    expect(step({ recap: false }, 2).text).toContain("aussitôt");
    expect(step({ encoding: true, files: 2 }, 2).title).toContain("en cours");
  });

  it("montre la fiche de la vraie vidéo quand la file n'est pas vide", () => {
    expect(step({}, 1).targets).toEqual(["next-files"]);
    expect(step({ files: 3 }, 1).targets).toEqual(["inspector"]);
    expect(step({ files: 3, inspector: false }, 1).targets).toEqual(["queue"]);
  });

  it("pose la bulle du côté préféré, sinon là où elle tient, toujours dans la fenêtre", () => {
    const view = { w: 1600, h: 900 }, bubble = { w: 360, h: 200 };
    const drop = { top: 192, left: 653, width: 560, height: 267 };
    expect(computePlacement(drop, bubble, view, ["right", "bottom"]).side).toBe("right");
    expect(computePlacement(drop, bubble, { w: 1250, h: 900 }, ["right", "bottom"]).side).toBe("bottom");
    const p = computePlacement({ top: 853, left: 61, width: 95, height: 40 }, bubble, view, ["top"]);
    expect(p.side).toBe("top");
    expect(p.left).toBeGreaterThanOrEqual(12);
    expect(centered(bubble, view)).toEqual({ top: 350, left: 620 });
  });

  it("garde le contour visible sur un élément collé au bord", () => {
    expect(spotlightRect({ top: 40, left: 0, width: 48, height: 860 }, { w: 1600, h: 900 })).toEqual({ top: 36, left: 2, width: 50, height: 862 });
  });
});

describe("conseils", () => {
  const ctx = (c: Partial<TipContext> = {}): TipContext => ({ view: "queue", ready: 1, inspector: true, encoding: false, finished: null, ...c });
  const done = { files: 1, originals: "kept" as const };

  it("un conseil par écran, une seule fois", () => {
    expect(pickTip(ctx(), [])).toBe("file");
    expect(pickTip(ctx({ view: "review" }), [])).toBe("review");
    expect(pickTip(ctx({ view: "run", encoding: true }), [])).toBe("run");
    expect(pickTip(ctx({ view: "end", finished: done }), [])).toBe("end");
    expect(pickTip(ctx({ view: "queue", ready: 0, finished: done }), [])).toBe("end");
    expect(pickTip(ctx(), ["file"])).toBeNull();
  });

  it("se tait sans rien à montrer", () => {
    expect(pickTip(ctx({ ready: 0 }), [])).toBeNull();
    expect(pickTip(ctx({ inspector: false }), [])).toBeNull();
    expect(pickTip(ctx({ view: "other", encoding: true, finished: done }), [])).toBeNull();
    expect(pickTip(ctx({ view: "end" }), [])).toBeNull(); // lot interrompu, en erreur, ou d'une session passée
  });

  it("fin de lot : accord, sort des originaux, et dossier proposé quand la synthèse n'est pas là", () => {
    const one = tipFor("end", ctx({ finished: done }));
    expect(one.title).toBe("Votre vidéo est prête");
    expect(one.openFolder).toBe(true);
    const many = tipFor("end", ctx({ view: "end", finished: { files: 3, originals: "trashed" } }));
    expect(many.title).toBe("Vos vidéos sont prêtes");
    expect(many.text).toContain("Corbeille");
    expect(many.openFolder).toBe(false);
  });

  it("éteints par défaut ; état enregistré relu sans risque", () => {
    expect(parseTips(null)).toEqual({ on: false, seen: [] });
    expect(parseTips("{abîmé")).toEqual({ on: false, seen: [] });
    expect(parseTips('{"on":true,"seen":["run","inconnu"]}')).toEqual({ on: true, seen: ["run"] });
    expect(parseTips(JSON.stringify({ on: true, seen: TIP_IDS })).seen).toHaveLength(4);
  });
});
