import { describe, it, expect } from "vitest";
import { ABOUT_CHECK_LABEL, ABOUT_OPEN_LABEL, buildAboutMenu, formatClock, type AboutMenuInput } from "../app/helpMenuModel";

const input = (o: Partial<AboutMenuInput> = {}): AboutMenuInput => ({
  version: "1.5.2", status: "idle", latestVersion: null, lastCheckedAt: null, ...o,
});

describe("buildAboutMenu", () => {
  it("buildAboutMenu", () => {
    // affiche la version installée, sans résultat avant toute vérification
    {
      const m = buildAboutMenu(input());
      expect(m.versionLine).toBe("Version installée : 1.5.2");
      expect(m.check).toEqual({ label: ABOUT_CHECK_LABEL, disabled: false });
      expect(m.result).toBeNull();
      expect(m.update).toBeNull();
      expect(m.openLabel).toBe(ABOUT_OPEN_LABEL);
      expect(m.value).toBe("v1.5.2");
    }
    // version inconnue : tiret et pas de valeur à droite
    {
      const m = buildAboutMenu(input({ version: null }));
      expect(m.versionLine).toBe("Version installée : —");
      expect(m.value).toBeUndefined();
    }
    // vérification en cours : entrée inactive et libellé « Vérification… »
    {
      const m = buildAboutMenu(input({ status: "checking" }));
      expect(m.check).toEqual({ label: "Vérification…", disabled: true });
      expect(m.result).toBeNull();
    }
    // à jour : heure de la vérification
    {
      const at = new Date(2026, 9, 25, 14, 32).getTime();
      expect(formatClock(at)).toBe("14:32");
      expect(buildAboutMenu(input({ status: "uptodate", lastCheckedAt: at })).result)
        .toEqual({ text: "À jour (vérifié à 14:32)", tone: "success" });
      expect(buildAboutMenu(input({ status: "uptodate" })).result?.text).toBe("À jour");
    }
    // version disponible : ligne de résultat, entrée de mise à jour, pas de valeur (la pastille la remplace)
    {
      const m = buildAboutMenu(input({ status: "available", latestVersion: "1.5.3" }));
      expect(m.result).toEqual({ text: "Version 1.5.3 disponible", tone: "warning" });
      expect(m.update).toEqual({ label: "Mise à jour v1.5.3…" });
      expect(m.value).toBeUndefined();
      expect(m.check.disabled).toBe(false);
    }
    // version disponible sans numéro : libellés génériques
    {
      const m = buildAboutMenu(input({ status: "available" }));
      expect(m.result?.text).toBe("Nouvelle version disponible");
      expect(m.update?.label).toBe("Mise à jour…");
    }
    // échec : message d'erreur, vérification de nouveau possible
    {
      const m = buildAboutMenu(input({ status: "error" }));
      expect(m.result).toEqual({ text: "Échec de la vérification", tone: "danger" });
      expect(m.check.disabled).toBe(false);
      expect(m.update).toBeNull();
    }
    // téléchargement / installation : pas de nouvelle vérification, pas d'entrée de mise à jour
    {
      for (const status of ["downloading", "installing"] as const) {
        const m = buildAboutMenu(input({ status, latestVersion: "1.5.3" }));
        expect(m.check.disabled).toBe(true);
        expect(m.update).toBeNull();
        expect(m.result?.text).toBe("Installation en cours…");
      }
    }
  });
});
