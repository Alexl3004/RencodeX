import { describe, expect, it } from "vitest";
import { detectionSettled, railSectionHidden } from "../inspectorSections";
import type { InspectorTab } from "../inspectorModel";

type F = Parameters<typeof detectionSettled>[0];
// Fiche TMDB exacte (aucun doute) / fiche proche (doute) / type estimé (pas de TMDB).
const work = (confidence: string) => ({
  remote_state: "resolved",
  remote_kind: { confidence, title: "Œuvre", year: 2020, is_animation: true, original_language: "ja", origin_country: ["JP"] },
  audio_langs: ["jpn"],
  sub_langs: [],
  streams: [],
  cleaned: { season_episode: "S01E01" },
}) as unknown as F;
const exact = work("exact");
const close = work("ambiguous");
const guessed = { audio_langs: [], sub_langs: [], streams: [], cleaned: { season_episode: "S01E01" } } as unknown as F;

const ANALYSED: InspectorTab[] = ["pistes", "soustitres", "apercu", "detection", "infos"];
const ENCODED: InspectorTab[] = [...ANALYSED, "verification"];

describe("railSectionHidden", () => {
  it("masque Vérification tant que le fichier n'est pas encodé", () => {
    expect(railSectionHidden("verification", ANALYSED, [close], null)).toBe(true);
    expect(railSectionHidden("verification", ENCODED, [close], null)).toBe(false);
  });

  it("garde toujours Pistes, Sortie et Avancé", () => {
    for (const s of ["pistes", "sortie", "avance"] as const) expect(railSectionHidden(s, [], [exact], null)).toBe(false);
  });

  it("montre Détection dès l'analyse, même sans doute (maquette L2-01)", () => {
    expect(railSectionHidden("detection", ANALYSED, [exact], null)).toBe(false);
    expect(railSectionHidden("detection", ANALYSED, [close], null)).toBe(false);
    expect(railSectionHidden("detection", ANALYSED, [guessed], null)).toBe(false);
    // Multi-sélection : un seul fichier douteux suffit.
    expect(railSectionHidden("detection", ANALYSED, [exact, close], null)).toBe(false);
  });

  it("masque Détection avant l'analyse", () => {
    expect(railSectionHidden("detection", ["pistes"], [close], null)).toBe(true);
  });

  it("ne masque jamais la section ouverte", () => {
    expect(railSectionHidden("detection", ANALYSED, [exact], "detection")).toBe(false);
  });
});
