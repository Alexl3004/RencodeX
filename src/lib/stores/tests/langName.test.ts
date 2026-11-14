import { describe, expect, it } from "vitest";
import { langName } from "../naming";

describe("langName", () => {
  it("langName", () => {
    // utilise la table de l'app pour les langues connues
    {
      expect(langName("fre")).toBe("Français");
      expect(langName("jpn")).toBe("Japonais");
    }
    // résout les autres codes ISO 639-2 (B ou T) en français
    {
      expect(langName("dut")).toBe("Néerlandais");
      expect(langName("pol")).toBe("Polonais");
    }
    // retombe sur le code en majuscules pour un code inconnu ou invalide
    {
      expect(langName("xxx")).toBe("XXX");
      expect(langName("")).toBe("");
      expect(langName("!!")).toBe("!!");
    }
  });
});
