import { describe, it, expect } from "vitest";
import corpus from "../../../../shared/filename_cases.json";
import { buildOutputName, formatSeasonEpisode } from "../naming";
import type { CleanedName } from "../types";

/**
 * Contrat Rust → TS : `shared/filename_cases.json` est aussi lu par
 * `src-tauri/tests/tests_naming_codecs.rs`. Rust vérifie que `clean_filename`
 * produit `expected` ; ici on vérifie que le nom final construit à partir de
 * ce `expected` reste cohérent (jamais d'épisode sur un film, épisode
 * présent sur une série).
 */
type Expected = {
  title: string;
  year: string;
  season_episode: string;
  resolution: string;
  provider: string;
  source: string;
};
type Case = { name: string; raw: string; kind: "movie" | "series"; expected: Expected };

const cases = (corpus as unknown as { cases: Case[] }).cases;

function toCleaned(e: Expected): CleanedName {
  return { ...e, hdr: "", edition: "", audio_tags: "", suggested: "" };
}

describe("corpus de noms — nom final construit depuis le parsing Rust", () => {
  it("corpus de noms — nom final construit depuis le parsing Rust", () => {
    // le corpus n'est pas vide
    {
      expect(cases.length).toBeGreaterThanOrEqual(15);
    }
    for (const c of cases) {
      {
        const out = buildOutputName(toCleaned(c.expected), "MULTI");
  
        expect(out).not.toMatch(/\s{2,}/);
        expect(out).toContain(c.expected.title);
  
        if (c.kind === "movie") {
          // Aucun marqueur d'épisode (E01, EP12, S01E01) sur un film.
          expect(out).not.toMatch(/\bEP?\d{2,}\b/i);
          expect(out).not.toMatch(/\bS\d{1,2}E\d{2,}/i);
          if (c.expected.year) expect(out).toContain(`(${c.expected.year})`);
        } else {
          expect(c.expected.season_episode).not.toBe("");
          expect(out).toContain(formatSeasonEpisode(c.expected.season_episode, "S01E01"));
        }
      }
    }
  });
});
