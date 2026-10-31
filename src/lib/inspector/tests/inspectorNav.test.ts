import { describe, expect, it } from "vitest";
import { INSPECTOR_TABS, inspectorNav, isAdvancedTab, navIdOf, visibleInspectorTabs } from "../inspectorModel";

describe("inspectorNav", () => {
  it("fond Chapitre, Commande et Configuration en une seule entrée « avance »", () => {
    expect(inspectorNav(INSPECTOR_TABS)).toEqual(["infos", "detection", "apercu", "verification", "pistes", "avance"]);
  });

  it("garde l'ordre et n'ajoute le groupe qu'une fois", () => {
    const visible = visibleInspectorTabs([{ status: "ready" }], 1);
    const nav = inspectorNav(visible);
    expect(nav.filter((n) => n === "avance")).toHaveLength(1);
    expect(nav.indexOf("pistes")).toBeLessThan(nav.indexOf("avance"));
  });

  it("n'affiche pas le groupe si aucun onglet avancé n'est visible", () => {
    expect(inspectorNav(["infos", "pistes"])).toEqual(["infos", "pistes"]);
  });

  it("rattache chaque onglet avancé au groupe", () => {
    for (const t of ["chapitre", "commande", "configuration"] as const) {
      expect(isAdvancedTab(t)).toBe(true);
      expect(navIdOf(t)).toBe("avance");
    }
    expect(navIdOf("pistes")).toBe("pistes");
  });
});
