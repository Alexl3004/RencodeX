import { describe, it, expect } from "vitest";
import { buildRadios, radioValue } from "../app/radioMenuModel";

const OPTS = [{ id: "7d", label: "7 jours" }, { id: "30d", label: "30 jours" }, { id: "all", label: "Tout" }] as const;

describe("radioMenuModel", () => {
  it("coche exactement l'option courante", () => {
    const rows = buildRadios(OPTS, "30d");
    expect(rows.map((r) => r.checked)).toEqual([false, true, false]);
    expect(rows.map((r) => r.label)).toEqual(["7 jours", "30 jours", "Tout"]);
  });

  it("valeur courante : libellé de l'option cochée", () => {
    expect(radioValue(OPTS, "all")).toBe("Tout");
  });

  it("valeur hors options : aucune coche, pas de valeur", () => {
    expect(buildRadios(OPTS, "x" as "all").some((r) => r.checked)).toBe(false);
    expect(radioValue(OPTS, "x" as "all")).toBeUndefined();
  });
});
