import { describe, it, expect } from "vitest";
import {
  DEFAULT_SIZE_GUARD_MODE, needsSizeGuardUpgrade, SIZE_GUARD_OPTIONS, isSizeGuardMode, sanitizeSizeGuardMode,
  sizeDeltaText, sizeGuardSizes, sizeGuardSkipReason, sizeGuardTooltip,
} from "../encoding/sizeGuard";
import { SIZE_GUARD_MODES } from "../types";

const hit = { discarded: true, original_mb: 100, encoded_mb: 120 };

describe("mode du garde-fou", () => {
  it("mode du garde-fou", () => {
    // le défaut garde la vidéo d'origine
    {
      expect(DEFAULT_SIZE_GUARD_MODE).toBe("keep");
    }
    // ancien « off » : mis à jour une fois ; un choix explicite ou déjà mis à jour n'est pas touché
    {
      expect(needsSizeGuardUpgrade({})).toBe(true);
      expect(needsSizeGuardUpgrade({ size_guard_mode: "off" })).toBe(true);
      expect(needsSizeGuardUpgrade({ size_guard_mode: "warn" })).toBe(false);
      expect(needsSizeGuardUpgrade({ size_guard_mode: "off", size_guard_version: 1 })).toBe(false);
    }
    // accepte les quatre modes, rejette le reste
    {
      for (const m of SIZE_GUARD_MODES) expect(isSizeGuardMode(m)).toBe(true);
      expect(isSizeGuardMode("delete")).toBe(false);
      expect(isSizeGuardMode("DISCARD")).toBe(false);
      expect(isSizeGuardMode(undefined)).toBe(false);
      expect(isSizeGuardMode(1)).toBe(false);
    }
    // sanitize : inconnu / absent → défaut
    {
      expect(sanitizeSizeGuardMode("warn")).toBe("warn");
      expect(sanitizeSizeGuardMode("discard")).toBe("discard");
      expect(sanitizeSizeGuardMode("off")).toBe("off");
      expect(sanitizeSizeGuardMode("nope")).toBe("keep");
      expect(sanitizeSizeGuardMode(undefined)).toBe("keep");
    }
    // une option par mode, dans le même ordre
    {
      expect(SIZE_GUARD_OPTIONS.map((o) => o.id)).toEqual([...SIZE_GUARD_MODES]);
    }
  });
});

describe("messages", () => {
  it("messages", () => {
    // tailles et pourcentage signé
    {
      expect(sizeGuardSizes(hit)).toBe("100,0 Mo → 120,0 Mo, +20,0 %");
      expect(sizeGuardSizes({ ...hit, encoded_mb: 100 })).toBe("100,0 Mo → 100,0 Mo, +0,0 %");
    }
    // raison d'un fichier supprimé et infobulle d'avertissement
    {
      expect(sizeGuardSkipReason(hit)).toContain("Sortie plus lourde que la source");
      expect(sizeGuardSkipReason(hit)).toContain("source conservée");
      expect(sizeGuardTooltip({ ...hit, discarded: false })).toContain("+20,0 %");
      expect(sizeGuardTooltip({ ...hit, discarded: false, video_kept: true })).toContain("vidéo d'origine gardée");
    }
  });
});

describe("sizeDeltaText (colonne statut de la table)", () => {
  it("sizeDeltaText (colonne statut de la table)", () => {
    // plus léger → « − » (U+2212), plus lourd → « + » ; format français (virgule, espace insécable)
    {
      expect(sizeDeltaText(100, 65)).toBe("−35,0 %");
      expect(sizeDeltaText(100, 104.1)).toBe("+4,1 %");
      expect(sizeDeltaText(41200, 46800)).toBe("+13,6 %");
      expect(sizeDeltaText(100, 100.01)).toBe("0,0 %");
    }
    // source de taille inconnue → tiret, jamais NaN
    {
      expect(sizeDeltaText(0, 10)).toBe("—");
      expect(sizeDeltaText(100, NaN)).toBe("—");
    }
  });
});
