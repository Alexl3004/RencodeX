import { describe, it, expect } from "vitest";
import { buildRadios, checkedLabel } from "../app/radioMenuModel";

const OPTS = [{ id: "compact", label: "Compact" }, { id: "normal", label: "Normal" }, { id: "comfortable", label: "Confortable" }] as const;

describe("radioMenuModel", () => {
  it("radioMenuModel", () => {
    // coche exactement l'option courante
    {
      const rows = buildRadios(OPTS, "normal");
      expect(rows.map((r) => r.checked)).toEqual([false, true, false]);
      expect(rows.map((r) => r.label)).toEqual(["Compact", "Normal", "Confortable"]);
    }
    // valeur hors options : aucune coche
    {
      expect(buildRadios(OPTS, "x" as "normal").some((r) => r.checked)).toBe(false);
    }
    // checkedLabel : libellé du radio coché, vide si aucun
    {
      const rows = buildRadios(OPTS, OPTS[0].id);
      expect(checkedLabel(rows)).toBe(OPTS[0].label);
      expect(checkedLabel(buildRadios(OPTS, ""))).toBe("");
    }
  });
});
