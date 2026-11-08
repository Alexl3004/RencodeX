import { describe, expect, it } from "vitest";
import { INSPECTOR_TABS, inspectorNav, isAdvancedTab, navIdOf, visibleInspectorTabs } from "../inspectorModel";

describe("inspectorNav", () => {
  it("fond Chapitre, Commande et Configuration en une seule entrée « avance »", () => {
    expect(inspectorNav(INSPECTOR_TABS)).toEqual(["pistes", "apercu", "infos", "detection", "soustitres", "verification", "avance"]);
  });

  it("garde les onglets conditionnels après les onglets stables", () => {
    const nav = inspectorNav(INSPECTOR_TABS);
    expect(nav.indexOf("pistes")).toBe(0);
    expect(nav.indexOf("detection")).toBeGreaterThan(nav.indexOf("infos"));
    expect(nav.indexOf("verification")).toBeGreaterThan(nav.indexOf("detection"));
    expect(nav[nav.length - 1]).toBe("avance");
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
