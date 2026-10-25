import { describe, it, expect } from "vitest";
import {
  FILTER_SUBMENU_LABELS, INLINE_SUBMENUS, INLINE_SUBMENU_LABELS, MENUS, WINDOW_IDS, menuRows, submenuEntries, type SubmenuId,
} from "../app/windowsModel";

describe("barre de menus", () => {
  it("chaque fenêtre (sauf Logs et la visite) est dans un seul menu", () => {
    for (const id of WINDOW_IDS.filter((w) => w !== "logs")) {
      expect(MENUS.filter((m) => m.entries.some((e) => e.windowId === id)), id).toHaveLength(1);
    }
  });

  it("aucun `parent` orphelin : tout sous-menu référencé est connu", () => {
    const known: SubmenuId[] = ["presets", "presets-actions", ...INLINE_SUBMENUS];
    for (const m of MENUS) for (const e of m.entries) if (e.parent) expect(known, e.label).toContain(e.parent);
  });

  it("un sous-menu en ligne : une seule entrée porteuse, un libellé d'accessibilité", () => {
    for (const sub of INLINE_SUBMENUS) {
      const carriers = MENUS.flatMap((m) => submenuEntries(m, sub));
      expect(carriers, sub).toHaveLength(1);
      expect(INLINE_SUBMENU_LABELS[sub], sub).toBeTruthy();
    }
  });
});

describe("menuRows", () => {
  const rowsOf = (id: string) => menuRows(MENUS.find((m) => m.id === id)!);

  it("Aide : « À propos ▸ » garde sa place en tête, suivie des entrées simples", () => {
    expect(rowsOf("help").map((r) => [r.kind, r.entry.windowId])).toEqual([
      ["submenu", "help-about"], ["entry", "help-tour"], ["entry", "help-changelog"],
    ]);
  });

  it("Paramètres : Affichage, Notifications, Bot Discord et Sauvegardes sont des sous-menus à la place de leur entrée", () => {
    const rows = rowsOf("settings");
    expect(rows.filter((r) => r.kind === "submenu").map((r) => (r as { sub: string }).sub)).toEqual(["display", "notifications", "discord", "backups"]);
    expect(rows[0]).toMatchObject({ kind: "submenu", sub: "display" });
    expect(rows.at(-1)).toMatchObject({ kind: "submenu", sub: "backups" });
    expect(rows.filter((r) => r.kind === "entry").map((r) => r.entry.windowId))
      .toEqual(["settings-ffmpeg", "settings-paths", "settings-shortcuts", "settings-transfer"]);
  });

  it("Statistiques : filtres en tête, entrées simples en deux groupes séparés par un trait", () => {
    const stats = MENUS.find((m) => m.id === "stats")!;
    expect(stats.leading).toEqual(["period", "codec"]);
    for (const f of stats.leading!) expect(FILTER_SUBMENU_LABELS[f]).toBeTruthy();
    expect(menuRows(stats).map((r) => [r.entry.windowId, !!r.entry.separatorBefore])).toEqual([
      ["stats-encoding", false], ["stats-extraction", false], ["stats-history", true], ["stats-files", false],
    ]);
  });

  it("Encodage : les entrées des presets n'apparaissent pas comme lignes génériques", () => {
    expect(rowsOf("encoding").map((r) => r.entry.windowId)).toEqual(["encoding-audio", "encoding-verify"]);
  });
});
