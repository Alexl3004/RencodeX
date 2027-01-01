import { describe, expect, it } from "vitest";
import { queueHead, workSizes } from "../queueHead";
import { foldAllRows, foldedHeight, panelItems } from "../listItems";
import type { StatusCounts } from "../sortFilter";

const counts = (p: Partial<StatusCounts>): StatusCounts => ({ all: 0, ready: 0, queued: 0, encoding: 0, done: 0, check: 0, skipped: 0, cancelled: 0, error: 0, ...p });
const base = { analysing: 0, totalMb: 0, estimate: null, timeLabel: null };
const GB = 1024 ** 3;

describe("queueHead", () => {
  it("dit ce qui est prêt, le gain prévu et ce qui demande un regard", () => {
    const h = queueHead({ ...base, counts: counts({ all: 11, ready: 9, check: 1, error: 1 }), totalMb: 60000,
      estimate: { source_bytes: 50 * GB, expected_bytes: 30 * GB }, timeLabel: "≈ 2 h 40" });
    expect(h.title).toBe("9 fichiers prêts à encoder");
    expect(h.detail).toMatch(/→ ≈ .* à gagner · environ 2 h 40 · 1 fichier à vérifier, 1 échec$/);
  });
  it("file vide, analyse, tout terminé, rien de prêt", () => {
    expect(queueHead({ ...base, counts: counts({}) }).title).toBe("La file est vide");
    expect(queueHead({ ...base, analysing: 2, counts: counts({}) }).title).toBe("Analyse des fichiers…");
    expect(queueHead({ ...base, counts: counts({ all: 1, done: 1 }) }).title).toBe("1 fichier terminé");
    expect(queueHead({ ...base, counts: counts({ all: 1, error: 1 }) }).title).toBe("Aucun fichier prêt");
  });
  it("sans gain prévu, n'annonce pas de gain", () => {
    expect(queueHead({ ...base, counts: counts({ all: 1, ready: 1 }), estimate: { source_bytes: GB, expected_bytes: GB } }).detail).not.toContain("à gagner");
  });
});

describe("workSizes", () => {
  const f = (o: object) => ({ status: "ready", size_mb: 1000, duration_secs: 60, result: null, ...o }) as never;
  it("mélange résultats réels et estimations", () => {
    const s = workSizes([f({ status: "done", result: { original_mb: 1000, encoded_mb: 400 } }), f({})], (i) => (i === 1 ? ({ kind: "encode", expectedMb: 600 } as never) : null));
    expect(s).toMatchObject({ before: 2000, after: 1000, approx: true, gain: "−50 %", secs: 120 });
  });
  it("sans estimation : pas de taille prévue", () => {
    expect(workSizes([f({})], () => null)).toMatchObject({ before: 1000, after: null, gain: "" });
  });
});

describe("panelItems", () => {
  const g = (key: string, ...paths: string[]) => ({ key, files: paths.map((path) => ({ path })) }) as never;
  it("place les fichiers dans leur panneau ; un groupe sans en-tête ignore son repli", () => {
    const out = panelItems([g("a", "1", "2"), g("b", "3"), g("c", "4", "5")], new Set(["a", "c"]), ({ key: k }) => (k === "a" ? "panel" : k === "b" ? "headless" : "solo"));
    expect(out.map((i) => i.type === "group" ? i.key : [i.key, i.first, i.last, i.solo])).toEqual([
      "g:a", ["f:3", true, true, false], ["f:4", false, false, true], ["f:5", false, false, true],
    ]);
  });
});

describe("repli / dépli animé", () => {
  const g = (key: string, n: number) => ({ key, files: Array.from({ length: n }, (_, i) => ({ path: `${key}${i}` })) }) as never;
  it("ne garde que les lignes animées, même si le groupe est déjà replié", () => {
    const out = panelItems([g("a", 9), g("b", 2)], new Set(["a", "b"]), () => "panel", new Map([["a", { from: 4, count: 2 }]]));
    expect(out.map((i) => i.key)).toEqual(["g:a", "f:a4", "f:a5", "g:b"]);
    expect(out[0]).toMatchObject({ collapsed: true, folding: true });
    expect(out[2]).toMatchObject({ last: true, fold: { i: 1, n: 2 } });
  });
  it("le bloc glisse sous l'en-tête : la hauteur totale suit l'ouverture, le bas reste visible", () => {
    const hs = (open: number) => [0, 1, 2, 3].map((i) => foldedHeight({ i, n: 4 }, open, 50));
    expect(hs(1)).toEqual([50, 50, 50, 50]);
    expect(hs(0)).toEqual([0, 0, 0, 0]);
    expect(hs(0.375)).toEqual([0, 0, 25, 50]);
  });
  it("tout replier : seulement les lignes à l'écran", () => {
    const rows = foldAllRows([g("a", 2), g("b", 50), g("c", 3)], () => "panel", new Set(), 400, 50, 60);
    expect([...rows]).toEqual([["a", { from: 0, count: 2 }], ["b", { from: 0, count: 5 }]]);
  });
});
