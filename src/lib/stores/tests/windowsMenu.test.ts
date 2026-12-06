import { describe, it, expect } from "vitest";
import {
  INLINE_SUBMENUS, INLINE_SUBMENU_LABELS, MENUS, WINDOW_IDS, menuRows, submenuEntries, type SubmenuId,
} from "../app/windowsModel";

describe("barre de menus", () => {
  it("barre de menus", () => {
    // chaque fenêtre (sauf Logs, la visite et « Mise en forme », alias de « Nom de sortie ») est dans un seul menu
    {
      for (const id of WINDOW_IDS.filter((w) => w !== "logs" && w !== "renaming-format-team")) {
        expect(MENUS.filter((m) => m.entries.some((e) => e.windowId === id)), id).toHaveLength(1);
      }
    }
    // aucun `parent` orphelin : tout sous-menu référencé est connu
    {
      const known: SubmenuId[] = ["presets", "presets-actions", ...INLINE_SUBMENUS];
      for (const m of MENUS) for (const e of m.entries) if (e.parent) expect(known, e.label).toContain(e.parent);
    }
    // un sous-menu en ligne : une seule entrée porteuse, un libellé d'accessibilité
    {
      for (const sub of INLINE_SUBMENUS) {
        const carriers = MENUS.flatMap((m) => submenuEntries(m, sub));
        expect(carriers, sub).toHaveLength(1);
        expect(INLINE_SUBMENU_LABELS[sub], sub).toBeTruthy();
      }
    }
  });
});

describe("menuRows", () => {
  const rowsOf = (id: string) => menuRows(MENUS.find((m) => m.id === id)!);

  it("menuRows", () => {
    // Aide : « À propos ▸ » garde sa place en tête, suivie des entrées simples
    {
      expect(rowsOf("help").map((r) => [r.kind, r.entry.windowId])).toEqual([
        ["submenu", "help-about"], ["entry", "help-tour"], ["entry", "help-changelog"],
      ]);
    }
    // Paramètres : « Vue d'ensemble » en tête (entrée simple), puis Apparence, Notifications, FFmpeg, Détection, OpenSubtitles, Bot Discord et Sauvegardes sont des sous-menus à la place de leur entrée
    {
      const rows = rowsOf("settings");
      expect(rows.filter((r) => r.kind === "submenu").map((r) => (r as { sub: string }).sub)).toEqual(["display", "motion", "notifications", "ffmpeg", "detection", "opensubtitles", "discord", "backups"]);
      expect(rows[0]).toMatchObject({ kind: "entry", entry: { windowId: "settings-home" } });
      expect(rows[1]).toMatchObject({ kind: "submenu", sub: "display" });
      expect(rows.at(-1)).toMatchObject({ kind: "submenu", sub: "backups" });
      expect(rows.filter((r) => r.kind === "entry").map((r) => r.entry.windowId))
        .toEqual(["settings-home", "settings-shortcuts"]);
    }
    // Fichier : plus de section ; « Sortie » (sous-menu « Dossier de sortie ») et « Rangement » sont sous Encodage
    {
      expect(rowsOf("file")).toHaveLength(0);
      const enc = rowsOf("encoding").filter((r) => r.kind === "submenu").map((r) => (r as { sub: string }).sub);
      expect(enc).toEqual(expect.arrayContaining(["output", "library"]));
      expect(INLINE_SUBMENU_LABELS.output).toBe("Dossier de sortie");
      expect(INLINE_SUBMENU_LABELS.library).toBe("Rangement");
    }
    // Statistiques : entrées simples seulement (Période et Codec vivent dans chaque fenêtre), en deux groupes séparés par un trait
    {
      const stats = MENUS.find((m) => m.id === "stats")!;
      expect(stats).not.toHaveProperty("leading");
      expect(menuRows(stats).map((r) => [r.entry.windowId, !!r.entry.separatorBefore])).toEqual([
        ["stats-encoding", false], ["stats-extraction", false], ["stats-history", true], ["stats-files", false],
      ]);
    }
    // Nommage : Structure, Mise en forme, Team, Langues et Banc d'essai sont des sous-menus ; Team et Mise en forme partagent la même fenêtre
    {
      const rows = rowsOf("renaming");
      expect(rows.map((r) => [r.kind, r.kind === "submenu" ? r.sub : r.entry.windowId])).toEqual([
        ["submenu", "naming-template"], ["submenu", "naming-format"], ["submenu", "naming-team"],
        ["submenu", "naming-langtags"], ["entry", "renaming-exclusions"], ["submenu", "naming-preview"],
      ]);
      const teamRow = rows.find((r) => r.kind === "submenu" && r.sub === "naming-team")!;
      const formatRow = rows.find((r) => r.kind === "submenu" && r.sub === "naming-format")!;
      expect(teamRow.entry.windowId).toBe(formatRow.entry.windowId);
    }
    // Encodage : Règles audio, Vérification, Dossier de sortie et Rangement sont des sous-menus, Déroulement du lot une entrée ;
    // les entrées des presets n'apparaissent pas comme lignes génériques
    {
      expect(rowsOf("encoding").map((r) => [r.kind, r.kind === "submenu" ? r.sub : r.entry.windowId])).toEqual([
        ["submenu", "encoding-audio"], ["submenu", "encoding-verify"], ["submenu", "output"], ["submenu", "library"], ["entry", "encoding-batch"],
      ]);
      expect(rowsOf("encoding").map((r) => r.entry.windowId)).toEqual(["encoding-audio", "encoding-verify", "settings-paths", "settings-library", "encoding-batch"]);
    }
  });
});
