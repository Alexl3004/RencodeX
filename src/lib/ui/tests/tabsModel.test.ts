import { describe, it, expect } from "vitest";
import { nextEnabledTab, tabStopId, tabDomId, panelDomId, isTabNavKey } from "#lib/ui/tabsModel";

const T = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];

describe("identifiants ARIA", () => {
  it("onglet et panneau : préfixe + id, distincts", () => {
    expect(tabDomId("insp", "pistes")).toBe("insp-tab-pistes");
    expect(panelDomId("insp", "pistes")).toBe("insp-panel-pistes");
  });
});

describe("nextEnabledTab", () => {
  it("→ / ← : suivant / précédent", () => {
    expect(nextEnabledTab(T, "b", "ArrowRight")).toBe("c");
    expect(nextEnabledTab(T, "b", "ArrowLeft")).toBe("a");
  });
  it("retour à l'autre extrémité", () => {
    expect(nextEnabledTab(T, "d", "ArrowRight")).toBe("a");
    expect(nextEnabledTab(T, "a", "ArrowLeft")).toBe("d");
  });
  it("Home / End", () => {
    expect(nextEnabledTab(T, "c", "Home")).toBe("a");
    expect(nextEnabledTab(T, "b", "End")).toBe("d");
  });
  it("saute les onglets désactivés (flèches, Home, End)", () => {
    const t = [{ id: "a", disabled: true }, { id: "b" }, { id: "c", disabled: true }, { id: "d" }];
    expect(nextEnabledTab(t, "b", "ArrowRight")).toBe("d");
    expect(nextEnabledTab(t, "d", "ArrowRight")).toBe("b");
    expect(nextEnabledTab(t, "b", "ArrowLeft")).toBe("d");
    expect(nextEnabledTab(t, "d", "Home")).toBe("b");
    expect(nextEnabledTab(t, "b", "End")).toBe("d");
  });
  it("tout désactivé → null", () => {
    const t = [{ id: "a", disabled: true }, { id: "b", disabled: true }];
    for (const k of ["ArrowLeft", "ArrowRight", "Home", "End"]) expect(nextEnabledTab(t, "a", k)).toBeNull();
  });
  it("un seul onglet activable : reste dessus", () => {
    const t = [{ id: "a", disabled: true }, { id: "b" }];
    expect(nextEnabledTab(t, "b", "ArrowRight")).toBe("b");
  });
  it("touche non gérée → null", () => {
    expect(nextEnabledTab(T, "a", "Enter")).toBeNull();
    expect(nextEnabledTab(T, "a", "ArrowDown")).toBeNull();
    expect(isTabNavKey("Home")).toBe(true);
    expect(isTabNavKey("Tab")).toBe(false);
  });
  it("onglet courant inconnu : part du bord", () => {
    expect(nextEnabledTab(T, "zz", "ArrowRight")).toBe("a");
    expect(nextEnabledTab(T, "zz", "ArrowLeft")).toBe("d");
  });
});

describe("tabStopId (tabindex 0)", () => {
  it("l'onglet actif", () => {
    expect(tabStopId(T, "c")).toBe("c");
  });
  it("actif désactivé ou inconnu → premier activable", () => {
    const t = [{ id: "a", disabled: true }, { id: "b" }, { id: "c" }];
    expect(tabStopId(t, "a")).toBe("b");
    expect(tabStopId(t, "zz")).toBe("b");
  });
  it("tout désactivé → null (aucun arrêt Tab)", () => {
    expect(tabStopId([{ id: "a", disabled: true }], "a")).toBeNull();
  });
});
