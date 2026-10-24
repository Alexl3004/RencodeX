import { describe, it, expect } from "vitest";
import { COLUMNS, COLUMN_IDS } from "#lib/fileTable/columns";
import {
  clampWidths, computeWidths, defaultWidths, resizeColumn, totalWidth, NAME_MIN, type ColumnWidths,
} from "#lib/fileTable/columnWidths";

describe("defaultWidths", () => {
  it("reprend les défauts de COLUMNS (Nom comprise)", () => {
    const w = defaultWidths();
    expect(w).toMatchObject({ name: 300, status: 90, size: 70, mediaKind: 90, codec: 80, audio: 100, subs: 100 });
    expect(Object.keys(w).sort()).toEqual([...COLUMN_IDS].sort());
  });
});

describe("computeWidths", () => {
  it("sans override : les défauts", () => {
    expect(computeWidths()).toEqual(defaultWidths());
  });

  it("override Nom et Statut pris en compte, les autres colonnes inchangées", () => {
    const w = computeWidths({ name: 420, status: 120 });
    expect(w.name).toBe(420);
    expect(w.status).toBe(120);
    expect(w.size).toBe(70);
  });

  it("borne les overrides à leur minimum, ignore les valeurs non finies", () => {
    const w = computeWidths({ status: 10, codec: -5, name: 1, size: Number.NaN });
    expect(w.status).toBe(70);
    expect(w.codec).toBe(60);
    expect(w.name).toBe(NAME_MIN);
    expect(w.size).toBe(70);
  });
});

describe("totalWidth", () => {
  it("somme des colonnes affichées seulement", () => {
    const w = computeWidths();
    expect(totalWidth(w)).toBe(300 + 90 + 70 + 90 + 80 + 100 + 100);
    expect(totalWidth(w, COLUMN_IDS.filter((id) => id !== "mediaKind"))).toBe(totalWidth(w) - 90);
  });
});

describe("resizeColumn", () => {
  const current = (): ColumnWidths => computeWidths();

  it("+30 sur Statut : seule Statut change (la table s'allonge)", () => {
    const c = current();
    const r = resizeColumn("status", 30, c);
    expect(r.status).toBe(c.status + 30);
    expect(r.name).toBe(c.name);
    expect(totalWidth(r)).toBe(totalWidth(c) + 30);
  });

  it("−20 : la colonne rétrécit", () => {
    const c = current();
    expect(resizeColumn("codec", -20, c).codec).toBe(c.codec - 20);
  });

  it("Nom est redimensionnable", () => {
    const c = current();
    expect(resizeColumn("name", 50, c).name).toBe(350);
  });

  it("−1000 : borné au minimum de la colonne", () => {
    const c = current();
    expect(resizeColumn("status", -1000, c).status).toBe(70);
    expect(resizeColumn("name", -1000, c).name).toBe(NAME_MIN);
  });

  it("delta non fini ou sans effet : `current` renvoyé tel quel", () => {
    const c = current();
    expect(resizeColumn("status", Number.NaN, c)).toBe(c);
    expect(resizeColumn("status", 0, c)).toBe(c);
  });

  it("ne mute pas `current`", () => {
    const c = current();
    const copy = { ...c };
    resizeColumn("codec", 25, c);
    expect(c).toEqual(copy);
  });
});

describe("clampWidths", () => {
  it("valeurs sous le minimum remontées aux minimums", () => {
    const low = { name: 10, status: 1, size: 1, mediaKind: 1, codec: 1, audio: 1, subs: 1 } as ColumnWidths;
    const r = clampWidths(low);
    for (const c of COLUMNS) expect(r[c.id]).toBe(c.min);
  });

  it("laisse intactes les valeurs au-dessus du minimum", () => {
    const w = computeWidths({ status: 150 });
    expect(clampWidths(w)).toEqual(w);
  });

  it("valeur non finie : retombe sur le défaut", () => {
    const w = { ...defaultWidths(), status: Number.NaN, name: Number.NaN } as ColumnWidths;
    const r = clampWidths(w);
    expect(r.status).toBe(90);
    expect(r.name).toBe(300);
  });
});
