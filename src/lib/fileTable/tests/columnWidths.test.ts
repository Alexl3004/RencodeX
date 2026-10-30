import { describe, it, expect } from "vitest";
import { COLUMNS, columnDef, type ColumnId } from "../columns";
import { defaultWidths, fitWidths } from "../columnWidths";

const VISIBLE: ColumnId[] = COLUMNS.filter((c) => c.defaultVisible).map((c) => c.id);
const sum = (w: Record<ColumnId, number>, ids: readonly ColumnId[]) => ids.reduce((n, id) => n + w[id], 0);

describe("fitWidths", () => {
  it("n'étire pas les colonnes quand la place dépasse leur largeur de référence", () => {
    const ref = defaultWidths();
    const out = fitWidths(ref, VISIBLE, 2000);
    for (const id of VISIBLE) expect(out[id]).toBe(ref[id]);
  });

  it("rétrécit au prorata quand la place manque, sans passer sous les minimums", () => {
    const ref = defaultWidths();
    const total = sum(ref, VISIBLE);
    const out = fitWidths(ref, VISIBLE, total - 100);
    expect(sum(out, VISIBLE)).toBeCloseTo(total - 100, 5);
    for (const id of VISIBLE) expect(out[id]).toBeGreaterThanOrEqual(columnDef(id).min);
  });

  it("renvoie les minimums quand même eux ne tiennent pas", () => {
    const out = fitWidths(defaultWidths(), VISIBLE, 10);
    for (const id of VISIBLE) expect(out[id]).toBe(columnDef(id).min);
  });

  it("la colonne Codec est masquée par défaut (déjà dans la sous-ligne du nom)", () => {
    expect(VISIBLE).not.toContain("codec");
  });
});
