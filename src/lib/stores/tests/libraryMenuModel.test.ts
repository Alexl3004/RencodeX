import { describe, it, expect } from "vitest";
import { buildLibraryMenu, ROOT_MISSING_LINE } from "../app/libraryMenuModel";
import { defaultLibrarySortConfig } from "../encoding/librarySort";

const cfg = (o = {}) => ({ ...defaultLibrarySortConfig(), ...o });
const input = (o: Partial<Parameters<typeof buildLibraryMenu>[0]> = {}) => ({ config: cfg(), targets: [], canEditTargets: true, ...o });

describe("menu Bibliothèque ▸", () => {
  it("menu Bibliothèque ▸", () => {
    // désactivé par défaut : valeur, coches et réglages détaillés inactifs
    {
      const m = buildLibraryMenu(input());
      expect(m.value).toBe("Désactivé");
      expect(m.toggles.map((t) => [t.id, t.checked])).toEqual([["enabled", false]]);
      expect(m.detailsDisabled).toBe(true);
      expect(m.rootLine).toBe(ROOT_MISSING_LINE);
    }
    // activé : valeur et racine
    {
      const m = buildLibraryMenu(input({ config: cfg({ enabled: true, root: ' "D:\\Médias" ' }) }));
      expect(m.value).toBe("Activé");
      expect(m.detailsDisabled).toBe(false);
      expect(m.rootLine).toBe("Racine : D:\\Médias");
    }
    // sous-menu réduit : un interrupteur, la validation, rien de plus
    {
      const m = buildLibraryMenu(input());
      expect(m.toggles).toHaveLength(1);
      expect(m.reviewRadios).toHaveLength(3);
      expect(m.reviewRadios.filter((r) => r.checked)).toHaveLength(1);
      // Les réglages détaillés vivent dans la fenêtre : le modèle ne les expose plus.
      for (const k of ["types", "noSeasonRadios", "existsRadios", "titleRadios"]) expect(m).not.toHaveProperty(k);
    }
    // sans fichier ciblé : pas de section fichier
    {
      const m = buildLibraryMenu(input());
      expect(m.fileHeading).toBeNull();
      expect(m.fileRadios).toBeNull();
      expect(m.fileLine).toBeNull();
    }
    // fichiers ciblés : radios Auto / Jamais, coche si tous identiques
    {
      const f = (library_mode?: any) => ({ library_mode, status: "ready" as const });
      let m = buildLibraryMenu(input({ targets: [f(), f("auto")] }));
      expect(m.fileHeading).toBe("2 fichiers sélectionnés");
      expect(m.fileRadios?.find((r) => r.checked)?.id).toBe("auto");
  
      m = buildLibraryMenu(input({ targets: [f("off")] }));
      expect(m.fileHeading).toBe("Fichier sélectionné");
      expect(m.fileRadios?.find((r) => r.checked)?.id).toBe("off");
  
      m = buildLibraryMenu(input({ targets: [f("off"), f()] }));
      expect(m.fileRadios?.some((r) => r.checked)).toBe(false);
    }
    // dossier imposé : aucune coche, renvoi vers Configuration ; verrouillé : message
    {
      const f = (library_mode?: any) => ({ library_mode, status: "ready" as const });
      let m = buildLibraryMenu(input({ targets: [f("custom"), f("custom")] }));
      expect(m.fileRadios?.some((r) => r.checked)).toBe(false);
      expect(m.fileLine).toContain("2 fichiers");
      m = buildLibraryMenu(input({ targets: [f("custom")], canEditTargets: false }));
      expect(m.fileLine).toMatch(/^Plus modifiable/);
    }
  });
});

describe("menu Bibliothèque ▸ : validation", () => {
  it("3 modes, « avant le lot » coché par défaut", () => {
    const m = buildLibraryMenu(input());
    expect(m.reviewRadios.map((r) => r.id)).toEqual(["before", "after", "off"]);
    expect(m.reviewRadios.find((r) => r.checked)?.id).toBe("before");
    const off = buildLibraryMenu(input({ config: { ...defaultLibrarySortConfig(), review: "off" } }));
    expect(off.reviewRadios.find((r) => r.checked)?.id).toBe("off");
  });
});
