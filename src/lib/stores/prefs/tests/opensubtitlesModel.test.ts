import { describe, it, expect } from "vitest";
import {
  buildPatch, draftOf, isDirty, isIncomplete, languageEntries, moveLanguage, parseOpenSubtitles, quotaLine, resetIn,
  snapshotOf, toggleLanguage, withOpenSubtitles,
} from "../opensubtitlesModel";
import { ALL_RESET_IDS, OPENSUBTITLES_SECRETS_ID, RESET_SECTIONS, fullResetIds, isBackendResetSection, splitResetSelection } from "../resetModel";

describe("parseOpenSubtitles / patch", () => {
  it("parseOpenSubtitles / patch", () => {
    // tolère un bloc absent ou mal typé
    {
      expect(parseOpenSubtitles(undefined)).toMatchObject({ enabled: false, api_key: null, preferred_languages: ["fr"] });
      expect(parseOpenSubtitles({ enabled: "oui", api_key: 3, preferred_languages: ["FR", "fr", " en ", 7] })).toMatchObject({ enabled: false, api_key: null, preferred_languages: ["fr", "en"] });
    }
    // buildPatch : un secret vide est ABSENT du patch (valeur du disque conservée)
    {
      const saved = snapshotOf(parseOpenSubtitles({ enabled: true, api_key: "k", username: "a", password: "p" }));
      const d = draftOf(saved);
      expect(buildPatch(d)).toEqual({ enabled: true, username: "a", preferred_languages: ["fr"] });
      expect(isDirty(saved, d)).toBe(false);
      const merged = withOpenSubtitles({ crf: 20, opensubtitles: { enabled: true, api_key: "k", username: "a", password: "p" } }, buildPatch(d)) as any;
      expect(merged.opensubtitles).toMatchObject({ api_key: "k", password: "p" });
      expect(merged.crf).toBe(20);
    }
    // isIncomplete tient compte de la saisie
    {
      const saved = snapshotOf(parseOpenSubtitles({ enabled: true, api_key: "k" }));
      expect(isIncomplete(saved, draftOf(saved))).toBe(true);
      expect(isIncomplete(saved, { ...draftOf(saved), username: "a", password: "p" })).toBe(false);
      expect(isIncomplete(saved, { ...draftOf(saved), enabled: false })).toBe(false);
    }
  });
});

describe("langues", () => {
  it("langues", () => {
    // toggle ajoute en dernier / retire ; move échange avec le voisin et respecte les bornes
    {
      expect(toggleLanguage(["fr"], "en")).toEqual(["fr", "en"]);
      expect(toggleLanguage(["fr", "en"], "fr")).toEqual(["en"]);
      expect(moveLanguage(["fr", "en", "de"], "de", -1)).toEqual(["fr", "de", "en"]);
      expect(moveLanguage(["fr", "en"], "fr", -1)).toEqual(["fr", "en"]);
      expect(moveLanguage(["fr", "en"], "xx", 1)).toEqual(["fr", "en"]);
    }
    // un code enregistré hors liste reste affiché
    {
      expect(languageEntries(["fr", "pl"]).at(-1)).toEqual({ code: "pl", label: "PL" });
    }
  });
});

describe("quota", () => {
  it("lignes lisibles", () => {
    expect(quotaLine(null)).toBe("—");
    expect(quotaLine({ remaining: 1, reset_at: null })).toBe("1 téléchargement");
    expect(quotaLine({ remaining: 20, reset_at: null })).toBe("20 téléchargements");
    const now = Date.parse("2026-11-05T12:00:00Z");
    expect(resetIn("2026-11-05T15:00:00Z", now)).toBe("dans 3 h");
    expect(resetIn("2026-11-05T12:20:00Z", now)).toBe("dans 20 min");
    expect(resetIn("2026-11-05T11:00:00Z", now)).toBe("imminente");
    expect(resetIn(null, now)).toBeNull();
    expect(resetIn("n/a", now)).toBeNull();
  });
});

describe("reset", () => {
  it("reset", () => {
    // « opensubtitles » (réglages) est une partie proposée ; les identifiants n'existent que pour la remise à zéro totale
    {
      expect(RESET_SECTIONS.some((s) => s.id === "opensubtitles")).toBe(true);
      expect(ALL_RESET_IDS).not.toContain(OPENSUBTITLES_SECRETS_ID);
      expect(fullResetIds()).toEqual(expect.arrayContaining(["opensubtitles", OPENSUBTITLES_SECRETS_ID]));
    }
    // les deux sont appliquées par le backend (noms identiques à `settings.rs`)
    {
      expect(isBackendResetSection("opensubtitles")).toBe(true);
      expect(isBackendResetSection(OPENSUBTITLES_SECRETS_ID)).toBe(true);
      expect(splitResetSelection(["opensubtitles"]).backend).toEqual(["opensubtitles"]);
      expect(splitResetSelection(["opensubtitles_secrets"]).backend).toEqual(["opensubtitles_secrets"]);
    }
  });
});
