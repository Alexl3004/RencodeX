import { describe, it, expect } from "vitest";
import cases from "../../../../shared/lang_tag_cases.json";
import {
  computeLangTag,
  collapseByLang,
  defaultLangTagMapping,
  DEFAULT_LANG_TAG_MAPPING,
  extractLangTag,
  sanitizeLangTagMapping,
  sanitizeTagText,
  withTagOverrides,
} from "../files/langTags";
import type { LangEntry } from "../types";

type Case = {
  name: string;
  audio: LangEntry[];
  subs: LangEntry[];
  expected: string;
  tagOverrides?: Record<string, string>;
};

describe("computeLangTag — jeu de cas partagé avec Rust", () => {
  it("computeLangTag — jeu de cas partagé avec Rust", () => {
    for (const c of (cases as { cases: Case[] }).cases) {
      {
        const m = c.tagOverrides
          ? withTagOverrides(DEFAULT_LANG_TAG_MAPPING, c.tagOverrides)
          : DEFAULT_LANG_TAG_MAPPING;
        expect(computeLangTag({ audio: c.audio, subs: c.subs }, m)).toBe(c.expected);
      }
    }
  });
});

describe("collapseByLang", () => {
  it("collapseByLang", () => {
    // garde la région si les pistes concordent
    {
      expect(collapseByLang([{ lang: "fre", region: "CA" }, { lang: "fre" }]))
        .toEqual([{ lang: "fre", region: "CA" }]);
    }
    // ignore la région si ambiguë (VFF + VFQ)
    {
      expect(collapseByLang([{ lang: "fre", region: "CA" }, { lang: "fre", region: "FR" }]))
        .toEqual([{ lang: "fre" }]);
    }
  });
});

describe("règle désactivée", () => {
  it("passe à la règle suivante", () => {
    const m = defaultLangTagMapping();
    m.rules.find((r) => r.id === "vfq")!.enabled = false;
    expect(computeLangTag({ audio: [{ lang: "fre", region: "CA" }], subs: [] }, m)).toBe("VF");
  });
});

describe("extractLangTag", () => {
  it("extractLangTag", () => {
    // préfère le tag le plus long
    {
      const m = defaultLangTagMapping();
      expect(extractLangTag("Show S01E01 MULTI-Sub 1080P", m)).toBe("MULTI-Sub");
      expect(extractLangTag("Film (2020) VFQ 1080P", m)).toBe("VFQ");
    }
    // reconnaît un tag personnalisé
    {
      const m = withTagOverrides(defaultLangTagMapping(), { multi: "MULTi" });
      expect(extractLangTag("Film (2020) MULTi 1080P", m)).toBe("MULTi");
    }
    // ne matche pas au milieu d'un mot
    {
      expect(extractLangTag("VOLUME 1080P", defaultLangTagMapping())).toBe("");
    }
  });
});

describe("validation", () => {
  it("validation", () => {
    // config sans mapping → défaut
    {
      expect(sanitizeLangTagMapping(undefined)).toEqual(DEFAULT_LANG_TAG_MAPPING);
      expect(sanitizeLangTagMapping({ rules: [] })).toEqual(DEFAULT_LANG_TAG_MAPPING);
    }
    // nettoie les caractères interdits
    {
      expect(sanitizeTagText('V/F:Q"C?')).toBe("VFQC");
      expect(sanitizeTagText("MULTI Sub")).toBe("MULTI-Sub");
    }
    // régénère les ids dupliqués
    {
      const m = sanitizeLangTagMapping({
        rules: [
          { id: "a", enabled: true, when: {}, tag: "X" },
          { id: "a", enabled: true, when: {}, tag: "Y" },
        ],
      });
      expect(new Set(m.rules.map((r) => r.id)).size).toBe(2);
    }
  });
});
