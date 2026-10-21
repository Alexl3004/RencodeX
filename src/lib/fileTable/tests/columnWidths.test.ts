import { describe, it, expect } from "vitest";
import { COLUMNS, COLUMN_IDS, type ColumnId } from "$lib/fileTable/columns";
import {
  clampWidths, computeWidths, defaultWidths, resizeColumn, NAME_MIN, type ColumnWidths,
} from "$lib/fileTable/columnWidths";

const FIXED_DEFAULTS = 90 + 70 + 90 + 80 + 50 + 50; // 430

describe("defaultWidths", () => {
  it("reprend les défauts de COLUMNS (Nom = 0, toujours calculée)", () => {
    const w = defaultWidths();
    expect(w).toMatchObject({ name: 0, status: 90, size: 70, mediaKind: 90, codec: 80, audio: 50, subs: 50 });
    expect(Object.keys(w).sort()).toEqual([...COLUMN_IDS].sort());
  });
});

describe("computeWidths", () => {
  it("1. 960 px sans override : Nom = 960 − 430 = 530 (aucune bordure)", () => {
    const w = computeWidths(960);
    expect(w.name).toBe(960 - FIXED_DEFAULTS);
    expect(w.name).toBe(530);
    expect(w.status).toBe(90);
  });

  it("1b. les bordures sont retirées de la place de Nom (par colonne visible)", () => {
    const w = computeWidths(960, {}, { borderPx: 1 });
    expect(w.name).toBe(960 - FIXED_DEFAULTS - 7);
  });

  it("2. override Statut 120 : Nom absorbe −30", () => {
    const base = computeWidths(960);
    const w = computeWidths(960, { status: 120 });
    expect(w.status).toBe(120);
    expect(w.name).toBe(base.name - 30);
  });

  it("3. 500 px : Nom clampé à 180, débordement autorisé", () => {
    const w = computeWidths(500);
    expect(w.name).toBe(NAME_MIN);
    const sum = COLUMN_IDS.reduce((a, id) => a + w[id], 0);
    expect(sum).toBe(180 + FIXED_DEFAULTS);
    expect(sum).toBeGreaterThan(500);
  });

  it("borne les overrides à leur minimum", () => {
    const w = computeWidths(960, { status: 10, codec: -5 });
    expect(w.status).toBe(70);
    expect(w.codec).toBe(60);
  });

  it("ignore un override sur Nom et les valeurs non finies", () => {
    const w = computeWidths(960, { name: 999, size: Number.NaN } as Partial<Record<ColumnId, number>>);
    expect(w.name).toBe(530);
    expect(w.size).toBe(70);
  });

  it("une colonne masquée ne prend pas de place : Nom récupère sa largeur", () => {
    const visible = COLUMN_IDS.filter((id) => id !== "mediaKind");
    const w = computeWidths(960, {}, { visible });
    expect(w.name).toBe(530 + 90);
    expect(w.mediaKind).toBe(90); // largeur mémorisée, pour sa réapparition
  });

  it("conteneur non mesuré (0 / NaN) : Nom au minimum", () => {
    expect(computeWidths(0).name).toBe(NAME_MIN);
    expect(computeWidths(Number.NaN).name).toBe(NAME_MIN);
  });
});

describe("resizeColumn", () => {
  const current = (): ColumnWidths => computeWidths(960);

  it("4. +30 sur Statut : Statut +30, Nom −30", () => {
    const c = current();
    const r = resizeColumn("status", 30, c);
    expect(r.status).toBe(c.status + 30);
    expect(r.name).toBe(c.name - 30);
    expect(r.size).toBe(c.size);
  });

  it("4b. −20 sur Statut : Statut −20, Nom +20", () => {
    const c = current();
    const r = resizeColumn("status", -20, c);
    expect(r.status).toBe(c.status - 20);
    expect(r.name).toBe(c.name + 20);
  });

  it("5. +1000 sur Statut : borné pour préserver Nom = 180", () => {
    const c = current();
    const r = resizeColumn("status", 1000, c);
    expect(r.name).toBe(NAME_MIN);
    expect(r.status).toBe(c.status + (c.name - NAME_MIN));
    // La largeur totale ne change pas.
    const sum = (w: ColumnWidths) => COLUMN_IDS.reduce((a, id) => a + w[id], 0);
    expect(sum(r)).toBe(sum(c));
  });

  it("5b. −1000 : borné au minimum de la colonne", () => {
    const c = current();
    const r = resizeColumn("status", -1000, c);
    expect(r.status).toBe(70);
    expect(r.name).toBe(c.name + (c.status - 70));
  });

  it("6. Nom : renvoie `current` inchangé (même référence)", () => {
    const c = current();
    expect(resizeColumn("name", 30, c)).toBe(c);
  });

  it("n'agrandit pas une colonne quand Nom est déjà au minimum (débordement)", () => {
    const c = computeWidths(500);
    const r = resizeColumn("size", 40, c);
    expect(r.size).toBe(c.size);
    expect(r.name).toBe(NAME_MIN);
  });

  it("delta non fini : `current` inchangé", () => {
    const c = current();
    expect(resizeColumn("status", Number.NaN, c)).toBe(c);
  });

  it("ne mute pas `current`", () => {
    const c = current();
    const copy = { ...c };
    resizeColumn("codec", 25, c);
    expect(c).toEqual(copy);
  });
});

describe("clampWidths", () => {
  it("7. valeurs sous le minimum remontées aux minimums", () => {
    const low = { name: 10, status: 1, size: 1, mediaKind: 1, codec: 1, audio: 1, subs: 1 } as ColumnWidths;
    const r = clampWidths(low);
    for (const c of COLUMNS) expect(r[c.id]).toBe(c.min);
    expect(r.name).toBe(180);
  });

  it("laisse intactes les valeurs au-dessus du minimum", () => {
    const w = computeWidths(1200, { status: 150 });
    expect(clampWidths(w)).toEqual(w);
  });

  it("valeur non finie : retombe sur le défaut (Nom : son minimum)", () => {
    const w = { ...defaultWidths(), status: Number.NaN, name: Number.NaN } as ColumnWidths;
    const r = clampWidths(w);
    expect(r.status).toBe(90);
    expect(r.name).toBe(180);
  });
});
