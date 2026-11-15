import { describe, it, expect } from "vitest";
import { normalizeLangInput, validateLang, validateName } from "#lib/inspector/tracksValidate";

describe("validateLang", () => {
  it("validateLang", () => {
    // codes à 3 lettres valides
    {
      for (const l of ["fre", "eng", "jpn", "spa"]) expect(validateLang(l)).toEqual({ valid: true });
    }
    // « und » accepté
    {
      expect(validateLang("und")).toEqual({ valid: true });
    }
    // casse et espaces normalisés
    {
      expect(validateLang("  FRE ").valid).toBe(true);
      expect(normalizeLangInput("  FRE ")).toBe("fre");
    }
    // vide rejeté (saisie), espaces seuls aussi
    {
      const r = validateLang("");
      expect(r.valid).toBe(false);
      expect(r.message).toBeTruthy();
      expect(validateLang("   ").valid).toBe(false);
    }
    // invalide : trop court, trop long, chiffres, symboles, accents, code à 2 lettres
    {
      for (const l of ["fr", "fren", "f1e", "fr-", "fré", "e n", "12", "fr-FR"]) {
        const r = validateLang(l);
        expect(r.valid, l).toBe(false);
        expect(r.message, l).toBeTruthy();
      }
    }
  });
});

describe("validateName", () => {
  it("validateName", () => {
    // nom ordinaire valide
    {
      expect(validateName("Français 5.1 — VFF")).toEqual({ valid: true });
      expect(validateName("a")).toEqual({ valid: true });
    }
    // vide valide (un titre vide supprime le tag)
    {
      expect(validateName("")).toEqual({ valid: true });
    }
    // espaces seuls valides (le backend fait le trim)
    {
      expect(validateName("   ")).toEqual({ valid: true });
    }
    // très long valide : aucune longueur max dans le projet
    {
      expect(validateName("x".repeat(5000))).toEqual({ valid: true });
    }
    // caractères de contrôle rejetés
    {
      for (const c of ["\n", "\r", "\t", "\u0000", "\u001f", "\u007f", "\u0085"]) {
        const r = validateName(`a${c}b`);
        expect(r.valid, JSON.stringify(c)).toBe(false);
        expect(r.message).toBeTruthy();
      }
    }
    // emoji, accents et ponctuation valides
    {
      expect(validateName("Commentaire 🎬 « réalisateur » : é/à")).toEqual({ valid: true });
    }
  });
});
