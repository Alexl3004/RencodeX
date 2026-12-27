import { describe, expect, it } from "vitest";
import { SPACES, sectionLabel, spaceOf } from "#lib/stores/app/spacesModel";
import { WINDOW_ALIASES, WINDOW_IDS, isOverlayWindow } from "#lib/stores/app/windowsModel";

describe("espaces de travail", () => {
  it("espaces de travail", () => {
    // place chaque fenêtre d'outil dans exactement un espace, sauf Logs, la visite guidée et les fenêtres-alias
    {
      for (const id of WINDOW_IDS) {
        const owners = SPACES.filter((s) => s.sections.some((x) => x.windowId === id));
        if (id === "logs" || isOverlayWindow(id) || WINDOW_ALIASES[id]) expect(owners).toHaveLength(0);
        else expect(owners, id).toHaveLength(1);
      }
    }
    // range Sortie, Rangement et Déroulement du lot dans l'espace Encodage et retire les doublons de menu
    {
      expect(spaceOf("settings-paths")?.id).toBe("presets");
      expect(spaceOf("settings-library")?.id).toBe("presets");
      expect(spaceOf("encoding-batch")?.id).toBe("presets");
      const enc = SPACES.find((s) => s.id === "presets")!;
      expect(enc.label).toBe("Encodage");
      expect(enc.sections.map((x) => x.windowId)).toEqual([
        "encoding-presets", "encoding-auto-assign", "encoding-audio", "settings-paths", "settings-library", "encoding-verify", "encoding-batch",
      ]);
      expect(enc.sections.find((x) => x.windowId === "settings-paths")?.group).toBe("Résultat");
      const naming = SPACES.find((s) => s.id === "naming")!;
      // « Mise en forme » a fusionné dans « Nom de sortie » : une seule section pour la page fusionnée
      expect(naming.sections.filter((x) => x.windowId === "renaming-template")).toHaveLength(1);
      expect(naming.sections.some((x) => x.windowId === "renaming-format-team")).toBe(false);
    }
    // range les Paramètres en familles, dans l'ordre des familles
    {
      const settings = SPACES.find((s) => s.id === "settings")!;
      // toutes les sections ont une famille, sauf l'accueil « Vue d'ensemble »
      expect(settings.sections.filter((x) => !x.group).map((x) => x.windowId)).toEqual(["settings-home"]);
      expect(settings.sections.map((x) => x.windowId)).toEqual([
        "settings-home", "settings-appearance", "settings-motion", "settings-shortcuts", "settings-notifications", "settings-ffmpeg", "settings-hardware",
        "settings-detection", "settings-opensubtitles", "settings-discord", "settings-backups",
      ]);
      expect(settings.sections.find((x) => x.windowId === "settings-discord")?.group).toBe("Services en ligne");
      expect(SPACES.find((s) => s.id === "stats")!.sections.some((x) => x.group)).toBe(false);
    }
    // donne le libellé de section sans points de suspension
    {
      expect(sectionLabel("encoding-presets")).toBe("Bibliothèque des préréglages");
      expect(spaceOf("logs")).toBeNull();
      expect(spaceOf(null)).toBeNull();
    }
  });
});
