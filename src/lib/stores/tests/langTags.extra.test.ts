import { describe, it, expect } from "vitest";
import {
  allTagTexts,
  cloneMapping,
  defaultLangTagMapping,
  DEFAULT_LANG_TAG_MAPPING,
  normalizeAliasKey,
  sanitizeLangTagMapping,
  sanitizeTagText,
} from "../files/langTags";
import type { LangTagMapping } from "../types";

describe("cloneMapping / defaultLangTagMapping", () => {
  it("retourne une copie profonde indépendante", () => {
    const clone = cloneMapping(DEFAULT_LANG_TAG_MAPPING);
    clone.rules[0].tag = "MODIFIÉ";
    expect(DEFAULT_LANG_TAG_MAPPING.rules[0].tag).not.toBe("MODIFIÉ");
  });

  it("DEFAULT_LANG_TAG_MAPPING est gelé (Object.freeze)", () => {
    expect(Object.isFrozen(DEFAULT_LANG_TAG_MAPPING)).toBe(true);
  });

  it("defaultLangTagMapping() retourne une nouvelle instance à chaque appel", () => {
    const a = defaultLangTagMapping();
    const b = defaultLangTagMapping();
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    a.rules.push({ id: "x", enabled: true, when: {}, tag: "X" });
    expect(b.rules).not.toContainEqual({ id: "x", enabled: true, when: {}, tag: "X" });
  });
});

describe("allTagTexts", () => {
  it("retourne les tags distincts et non vides d'un mapping", () => {
    const m: LangTagMapping = {
      version: 1,
      aliases: {},
      rules: [
        { id: "a", enabled: true, when: {}, tag: "VF" },
        { id: "b", enabled: true, when: {}, tag: "VF" },
        { id: "c", enabled: true, when: {}, tag: "VOSTFR" },
        { id: "d", enabled: true, when: {}, tag: "" },
      ],
    };
    expect(allTagTexts(m)).toEqual(["VF", "VOSTFR"]);
  });

  it("retourne un tableau vide si aucun tag n'est défini", () => {
    const m: LangTagMapping = { version: 1, aliases: {}, rules: [] };
    expect(allTagTexts(m)).toEqual([]);
  });
});

describe("normalizeAliasKey", () => {
  it("met en minuscules et trim les espaces", () => {
    expect(normalizeAliasKey("  Québec  ")).toBe("québec");
  });
  it("remplace les underscores par des tirets", () => {
    expect(normalizeAliasKey("fr_ca")).toBe("fr-ca");
  });
  it("réduit les espaces multiples", () => {
    expect(normalizeAliasKey("mon    alias")).toBe("mon alias");
  });
});

describe("sanitizeTagText", () => {
  it("retire les caractères interdits Windows", () => {
    expect(sanitizeTagText('A<>:"/\\|?*B')).toBe("AB");
  });
  it("remplace les espaces par des tirets", () => {
    expect(sanitizeTagText("MULTI Sub Team")).toBe("MULTI-Sub-Team");
  });
  it("retire les points/tirets en tête et fin de chaîne", () => {
    expect(sanitizeTagText("--.VF.--")).toBe("VF");
  });
  it("tronque à 32 caractères", () => {
    const long = "A".repeat(50);
    expect(sanitizeTagText(long)).toHaveLength(32);
  });
  it("retire les caractères de contrôle", () => {
    expect(sanitizeTagText("VF\u0001\u001fTag")).toBe("VFTag");
  });
});

describe("sanitizeLangTagMapping — validation avancée", () => {
  it("ignore les règles sans tag exploitable (tag non-string)", () => {
    const m = sanitizeLangTagMapping({
      rules: [
        { id: "a", enabled: true, when: {}, tag: 123 },
        { id: "b", enabled: true, when: {}, tag: "VF" },
      ],
    });
    expect(m.rules).toHaveLength(1);
    expect(m.rules[0].tag).toBe("VF");
  });

  it("génère un id si absent", () => {
    const m = sanitizeLangTagMapping({ rules: [{ enabled: true, when: {}, tag: "VF" }] });
    expect(m.rules[0].id).toBeTruthy();
  });

  it("force enabled=true sauf si explicitement false", () => {
    const m = sanitizeLangTagMapping({
      rules: [
        { id: "a", tag: "VF" },
        { id: "b", enabled: false, tag: "VO" },
      ],
    });
    expect(m.rules[0].enabled).toBe(true);
    expect(m.rules[1].enabled).toBe(false);
  });

  it("nettoie le texte des tags via sanitizeTagText", () => {
    const m = sanitizeLangTagMapping({ rules: [{ id: "a", tag: "V/F" }] });
    expect(m.rules[0].tag).toBe("VF");
  });

  it("filtre les entrées `when` invalides et conserve les valides", () => {
    const m = sanitizeLangTagMapping({
      rules: [
        {
          id: "a",
          tag: "VFQ",
          when: { audioLang: "FRE", audioRegion: "ca", audioCount: "one", bogus: "x" },
        },
      ],
    });
    expect(m.rules[0].when).toEqual({
      audioLang: "fre",
      audioRegion: "CA",
      audioCount: "one",
    });
  });

  it("rejette un audioLang qui n'est pas un code ISO à 3 lettres", () => {
    const m = sanitizeLangTagMapping({
      rules: [{ id: "a", tag: "X", when: { audioLang: "french" } }],
    });
    expect(m.rules[0].when.audioLang).toBeUndefined();
  });

  it("filtre subsInclude aux codes valides et déduplique", () => {
    const m = sanitizeLangTagMapping({
      rules: [
        {
          id: "a",
          tag: "X",
          when: { subsInclude: ["fre", "fre", "toolong", "eng"] },
        },
      ],
    });
    expect(m.rules[0].when.subsInclude).toEqual(["fre", "eng"]);
  });

  it("valide et normalise les alias fournis", () => {
    const m = sanitizeLangTagMapping({
      rules: [{ id: "a", tag: "X" }],
      aliases: {
        "  Québec ": { lang: "FRE", region: "ca" },
        invalid: { lang: "notalang" },
      },
    });
    expect(m.aliases["québec"]).toEqual({ lang: "fre", region: "CA" });
    expect(m.aliases["invalid"]).toBeUndefined();
  });

  it("retombe sur les alias par défaut si aucun alias valide n'est fourni", () => {
    const m = sanitizeLangTagMapping({ rules: [{ id: "a", tag: "X" }], aliases: {} });
    expect(m.aliases).toEqual(defaultLangTagMapping().aliases);
  });

  it("retourne le mapping par défaut pour une entrée non-objet", () => {
    expect(sanitizeLangTagMapping(null)).toEqual(DEFAULT_LANG_TAG_MAPPING);
    expect(sanitizeLangTagMapping("garbage")).toEqual(DEFAULT_LANG_TAG_MAPPING);
    expect(sanitizeLangTagMapping(42)).toEqual(DEFAULT_LANG_TAG_MAPPING);
  });
});