import { describe, it, expect } from "vitest";
import {
  fuzzyScore, fuzzyRank, parsePaletteQuery, pushRecent, sanitizeRecents, searchNav, PALETTE_RECENTS_MAX,
} from "../app/paletteModel";

describe("fuzzyScore", () => {
  it("accepte une sous-séquence, accents et casse ignorés", () => {
    expect(fuzzyScore("detec", "Détection")).not.toBeNull();
    expect(fuzzyScore("VDL", "Vider la liste")).not.toBeNull();
  });

  it("refuse quand une lettre manque ou que l'ordre n'est pas respecté", () => {
    expect(fuzzyScore("xz", "Détection")).toBeNull();
    expect(fuzzyScore("tced", "Détection")).toBeNull();
    expect(fuzzyScore("", "Détection")).toBeNull();
  });

  it("préfère les débuts de mot et les lettres consécutives", () => {
    const wordStart = fuzzyScore("vl", "Vider la liste")!;
    const scattered = fuzzyScore("vl", "Evolution")!;
    expect(wordStart).toBeGreaterThan(scattered);
    expect(fuzzyScore("dete", "Détection")!).toBeGreaterThan(fuzzyScore("dete", "Détail de la sélection")!);
  });
});

describe("fuzzyRank", () => {
  it("trie du meilleur au moins bon et garde l'ordre d'origine à égalité", () => {
    const items = ["Lancer l'encodage", "Vider la liste", "Valider la liste"];
    const out = fuzzyRank("vl", items, (x) => x);
    expect(out[0]).toBe("Vider la liste");
    expect(out).not.toContain("Lancer l'encodage");
  });
});

describe("parsePaletteQuery", () => {
  it("sans préfixe : les deux listes", () => {
    expect(parsePaletteQuery("  thème ")).toEqual({ mode: "all", text: "thème" });
    expect(parsePaletteQuery("")).toEqual({ mode: "all", text: "" });
  });
  it("> : actions seules ; @ : destinations seules", () => {
    expect(parsePaletteQuery(">lancer")).toEqual({ mode: "actions", text: "lancer" });
    expect(parsePaletteQuery("  > lancer ")).toEqual({ mode: "actions", text: "lancer" });
    expect(parsePaletteQuery("@ tmdb")).toEqual({ mode: "nav", text: "tmdb" });
    expect(parsePaletteQuery(">")).toEqual({ mode: "actions", text: "" });
  });
});

describe("récents", () => {
  it("met en tête, sans doublon, borné", () => {
    expect(pushRecent(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
    const many = ["a", "b", "c", "d", "e"];
    expect(pushRecent(many, "f")).toHaveLength(PALETTE_RECENTS_MAX);
    expect(pushRecent(many, "f")[0]).toBe("f");
  });
  it("ne modifie pas la liste d'origine", () => {
    const src = ["a", "b"];
    pushRecent(src, "c");
    expect(src).toEqual(["a", "b"]);
  });
  it("lecture tolérante d'une valeur enregistrée", () => {
    expect(sanitizeRecents(null)).toEqual([]);
    expect(sanitizeRecents({})).toEqual([]);
    expect(sanitizeRecents(["a", 3, "", "a", "b"])).toEqual(["a", "b"]);
  });
});

describe("searchNav (complément approché)", () => {
  it("garde les résultats exacts en tête", () => {
    const out = searchNav("détection");
    expect(out[0].target.id).toBe("settings-detection");
  });
  it("retrouve une destination par ses initiales / lettres espacées", () => {
    expect(searchNav("dtctn").some((e) => e.target.id === "settings-detection")).toBe(true);
  });
  it("requête vide : aucune destination ; limite respectée", () => {
    expect(searchNav("")).toEqual([]);
    expect(searchNav("a", 3).length).toBeLessThanOrEqual(3);
  });
});
