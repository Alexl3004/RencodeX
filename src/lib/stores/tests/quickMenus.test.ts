import { describe, expect, it } from "vitest";
import { BAR_MENUS, QUICK_SUBMENUS, quickMenuRows } from "#lib/stores/app/quickMenus";

describe("barre de menus réduite", () => {
  it("barre de menus réduite", () => {
    // ne garde que Fichier, Encodage et Paramètres
    {
      expect(BAR_MENUS.map((m) => m.id)).toEqual(["file", "encoding", "settings"]);
      expect(quickMenuRows("file")).toEqual([]);
    }
    // place « Dossier de sortie ▸ » sous Encodage, avec la section qu'il ouvre
    {
      const rows = quickMenuRows("encoding");
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ kind: "submenu", sub: "output" });
      expect(rows[0].entry.windowId).toBe("settings-paths");
    }
    // garde tous les réglages rapides de Paramètres, dans l'ordre choisi
    {
      expect(quickMenuRows("settings").map((r) => (r.kind === "submenu" ? r.sub : null))).toEqual(QUICK_SUBMENUS.settings);
    }
    // n'a aucune ligne pour un menu retiré
    {
      expect(quickMenuRows("renaming")).toEqual([]);
      expect(quickMenuRows("help")).toEqual([]);
    }
  });
});
