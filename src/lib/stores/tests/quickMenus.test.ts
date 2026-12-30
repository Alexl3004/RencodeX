import { describe, expect, it } from "vitest";
import { BAR_MENUS, QUICK_SUBMENUS, quickMenuRows } from "#lib/stores/app/quickMenus";

const subs = (id: Parameters<typeof quickMenuRows>[0]) =>
  quickMenuRows(id).flatMap((r) => (r.kind === "submenu" ? [r.sub] : []));

describe("barre de menus réduite", () => {
  it("affiche Fichier, Encodage, Nommage, Paramètres et Aide (pas Statistiques)", () => {
    expect(BAR_MENUS.map((m) => m.id)).toEqual(["file", "encoding", "renaming", "settings", "help"]);
    expect(quickMenuRows("stats")).toEqual([]);
    expect(quickMenuRows("file")).toEqual([]);
  });

  it("place Règles audio, Vérification, Dossier de sortie puis Rangement sous Encodage", () => {
    const rows = quickMenuRows("encoding");
    expect(subs("encoding")).toEqual(["encoding-audio", "encoding-verify", "output", "library"]);
    expect(rows[2].entry.windowId).toBe("settings-paths");
    expect(rows[3].entry.windowId).toBe("settings-library");
  });

  it("garde les réglages rapides de Nommage et de Paramètres, dans l'ordre choisi", () => {
    expect(subs("renaming")).toEqual(QUICK_SUBMENUS.renaming);
    expect(subs("settings")).toEqual(QUICK_SUBMENUS.settings);
  });

  it("Aide : À propos ▸, puis un trait et les entrées simples", () => {
    const rows = quickMenuRows("help");
    expect(rows[0]).toMatchObject({ kind: "submenu", sub: "about" });
    const entries = rows.slice(1);
    expect(entries.map((r) => [r.kind, r.entry.windowId, r.entry.label])).toEqual([
      ["entry", "help-tour", "Visite guidée"],
      ["entry", "help-setup", "Assistant de configuration"],
      ["entry", "settings-shortcuts", "Raccourcis clavier"],
      ["entry", "help-glossary", "Lexique"],
      ["entry", "help-changelog", "Journal des modifications"],
    ]);
    expect(entries[0].entry.separatorBefore).toBe(true);
    expect(entries[1].entry.separatorBefore).toBeUndefined();
  });
});
