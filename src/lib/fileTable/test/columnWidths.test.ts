import { describe, it, expect } from "vitest";
import {
  COL_ORDER, DEFAULT_COL_WIDTHS, MIN_COL_WIDTHS, defaultColWidths, effectiveWidths,
  isDefaultWidths, resizeColumn, sanitizeColWidths, widthsFromLegacyName, type ColKey,
} from "../columnWidths";

const sum = (o: Partial<Record<ColKey, number>>) => Object.values(o).reduce((a, b) => a + (b ?? 0), 0);
const ALL = COL_ORDER;
const NO_AUDIO_SUBS = COL_ORDER.filter((k) => k !== "audio" && k !== "subs");

describe("largeurs d'usine", () => {
  it("totalisent 100 % et respectent les minimums", () => {
    expect(sum(DEFAULT_COL_WIDTHS)).toBeCloseTo(100);
    for (const k of COL_ORDER) expect(DEFAULT_COL_WIDTHS[k]).toBeGreaterThanOrEqual(MIN_COL_WIDTHS[k]);
  });
});

describe("effectiveWidths", () => {
  it("renormalise sur les colonnes visibles (somme = 100, proportions conservées)", () => {
    const eff = effectiveWidths(defaultColWidths(), NO_AUDIO_SUBS);
    expect(Object.keys(eff)).toEqual(NO_AUDIO_SUBS);
    expect(sum(eff)).toBeCloseTo(100);
    expect(eff.name! / eff.status!).toBeCloseTo(DEFAULT_COL_WIDTHS.name / DEFAULT_COL_WIDTHS.status);
  });
});

describe("resizeColumn", () => {
  it("transfère la largeur à la colonne suivante, total inchangé", () => {
    const out = resizeColumn(defaultColWidths(), ALL, "size", 3);
    expect(out.size).toBeCloseTo(11);
    expect(out.audio).toBeCloseTo(8);
    expect(sum(out)).toBeCloseTo(100);
    expect(out.name).toBe(DEFAULT_COL_WIDTHS.name);
  });
  it("saute les colonnes masquées : la voisine est la prochaine colonne visible", () => {
    const before = effectiveWidths(defaultColWidths(), NO_AUDIO_SUBS);
    const out = resizeColumn(defaultColWidths(), NO_AUDIO_SUBS, "size", 2);
    const after = effectiveWidths(out, NO_AUDIO_SUBS);
    expect(after.size).toBeCloseTo(before.size! + 2);
    expect(after.time).toBeCloseTo(before.time! - 2);
    expect(sum(after)).toBeCloseTo(100);
  });
  it("ne descend pas sous le minimum de la colonne réduite", () => {
    const out = resizeColumn(defaultColWidths(), ALL, "name", -100);
    expect(out.name).toBeCloseTo(MIN_COL_WIDTHS.name);
    expect(sum(out)).toBeCloseTo(100);
  });
  it("ne réduit pas la colonne suivante sous son minimum", () => {
    const out = resizeColumn(defaultColWidths(), ALL, "preset", 100);
    expect(out.status).toBeCloseTo(MIN_COL_WIDTHS.status);
    expect(sum(out)).toBeCloseTo(100);
  });
  it("la dernière colonne visible n'a pas de poignée", () => {
    const w = defaultColWidths();
    expect(resizeColumn(w, ALL, "status", 5)).toBe(w);
    expect(resizeColumn(w, NO_AUDIO_SUBS, "audio", 5)).toBe(w); // masquée
  });
  it("ignore un delta non fini", () => {
    const w = defaultColWidths();
    expect(resizeColumn(w, ALL, "name", NaN)).toBe(w);
  });
  it("part toujours de l'état de début de glissement (pas d'accumulation)", () => {
    const start = defaultColWidths();
    const a = resizeColumn(start, ALL, "name", 5);
    const b = resizeColumn(start, ALL, "name", 5);
    expect(b).toEqual(a);
  });
  it("conserve la largeur mémorisée des colonnes masquées", () => {
    const start = { ...defaultColWidths(), audio: 15 };
    const out = resizeColumn(start, NO_AUDIO_SUBS, "name", 4);
    expect(out.audio).toBe(15);
  });
});

describe("isDefaultWidths", () => {
  it("vrai à l'usine, y compris avec des colonnes masquées", () => {
    expect(isDefaultWidths(defaultColWidths(), ALL)).toBe(true);
    expect(isDefaultWidths(defaultColWidths(), NO_AUDIO_SUBS)).toBe(true);
  });
  it("faux après un redimensionnement", () => {
    expect(isDefaultWidths(resizeColumn(defaultColWidths(), ALL, "size", 2), ALL)).toBe(false);
  });
});

describe("sanitizeColWidths", () => {
  it("garde les valeurs valides, borne, et remplace le reste par les défauts", () => {
    const out = sanitizeColWidths({ name: 45, size: "x", audio: NaN, subs: 0, time: 500 });
    expect(out.name).toBe(45);
    expect(out.size).toBe(DEFAULT_COL_WIDTHS.size);
    expect(out.audio).toBe(DEFAULT_COL_WIDTHS.audio);
    expect(out.subs).toBe(MIN_COL_WIDTHS.subs);
    expect(out.time).toBe(100);
    expect(out.status).toBe(DEFAULT_COL_WIDTHS.status);
  });
  it("tolère n'importe quoi", () => {
    expect(sanitizeColWidths(null)).toEqual(defaultColWidths());
    expect(sanitizeColWidths("x")).toEqual(defaultColWidths());
  });
});

describe("widthsFromLegacyName", () => {
  it("garde la largeur du nom et répartit le reste comme avant (somme = 100)", () => {
    const w = widthsFromLegacyName(50);
    expect(w.name).toBe(50);
    expect(sum(w)).toBeCloseTo(100);
    expect(w.status / w.size).toBeCloseTo(DEFAULT_COL_WIDTHS.status / DEFAULT_COL_WIDTHS.size);
  });
  it("à 37 % : retombe sur les largeurs d'usine", () => {
    const w = widthsFromLegacyName(37);
    for (const k of COL_ORDER) expect(w[k]).toBeCloseTo(DEFAULT_COL_WIDTHS[k]);
  });
  it("borne la valeur", () => {
    expect(widthsFromLegacyName(5).name).toBe(MIN_COL_WIDTHS.name);
    expect(widthsFromLegacyName(99).name).toBe(70);
  });
});
