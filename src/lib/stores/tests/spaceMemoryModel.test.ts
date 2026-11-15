import { describe, expect, it } from "vitest";
import { rememberSection, restoreSpaceMemory, sectionToOpen } from "../app/spaceMemoryModel";
import { NAV_DEFAULTS, restoreNav } from "../app/navModel";

describe("mémoire des espaces", () => {
  it("retient la dernière section de chaque espace et la rouvre", () => {
    let mem = rememberSection({}, "stats-files");
    mem = rememberSection(mem, "settings-appearance");
    expect(mem).toEqual({ stats: "stats-files", settings: "settings-appearance" });
    expect(sectionToOpen(mem, "stats", "stats-encoding")).toBe("stats-files");
    // espace jamais visité : sa section par défaut
    expect(sectionToOpen(mem, "naming", "renaming-template")).toBe("renaming-template");
    // une fenêtre hors espace (Logs) ne change rien, et une section déjà retenue rend le même objet
    expect(rememberSection(mem, "logs")).toBe(mem);
    expect(rememberSection(mem, "stats-files")).toBe(mem);
  });

  it("ne relit que des sections valides pour leur espace", () => {
    const raw = JSON.stringify({ stats: "stats-history", settings: "stats-files", naming: "inconnue", help: 3 });
    expect(restoreSpaceMemory(raw)).toEqual({ stats: "stats-history" });
    expect(restoreSpaceMemory("pas du json")).toEqual({});
    expect(restoreSpaceMemory(null)).toEqual({});
  });

  it("retient l'onglet de Statistiques › Encodage entre deux lancements", () => {
    expect(NAV_DEFAULTS.statsTab).toBe("overview");
    expect(restoreNav(JSON.stringify({ statsTab: "quality" })).statsTab).toBe("quality");
    expect(restoreNav(JSON.stringify({ statsTab: "autre" })).statsTab).toBe("overview");
  });
});
