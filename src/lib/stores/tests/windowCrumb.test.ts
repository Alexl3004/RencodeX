import { describe, it, expect } from "vitest";
import { MENUS, WINDOW_META, menuOf, splitCrumb, type WindowId } from "../app/windowsModel";
import { menuRequest } from "../app/menuRequest.svelte";

describe("fil d'Ariane des fenêtres (audit UI QW-9)", () => {
  it("fil d'Ariane des fenêtres (audit UI QW-9)", () => {
    // sépare le premier segment du reste
    {
      expect(splitCrumb("Paramètres › Détection")).toEqual({ head: "Paramètres", rest: "Détection" });
      expect(splitCrumb("A › B › C")).toEqual({ head: "A", rest: "B › C" });
    }
    // renvoie null sans séparateur
    {
      expect(splitCrumb("Logs")).toBeNull();
      expect(splitCrumb(" › seul")).toBeNull();
    }
    // le premier segment de chaque fenêtre rattachée à un menu est le libellé de ce menu
    {
      for (const id of Object.keys(WINDOW_META) as WindowId[]) {
        const menu = menuOf(id);
        const parts = splitCrumb(WINDOW_META[id].title);
        if (menu && parts) expect(parts.head, id).toBe(menu.label);
      }
      expect(MENUS.length).toBeGreaterThan(0);
    }
  });
});

describe("menuRequest", () => {
  it("garde la demande jusqu'à ce qu'elle soit consommée", () => {
    expect(menuRequest.pending).toBeNull();
    menuRequest.ask("settings");
    expect(menuRequest.pending).toBe("settings");
    menuRequest.clear();
    expect(menuRequest.pending).toBeNull();
  });
});
