import { describe, expect, it } from "vitest";
import { RUBRICS, RUBRIC_TAB, rubricLabel, rubricOf, rubricSummary, visibleRubrics, type RubricInput } from "../advancedRubrics";
import { ADVANCED_TABS } from "../inspectorModel";
import type { AppFile } from "#lib/stores/types";

const file = (over: Partial<AppFile> = {}) => ({
  path: "a.mkv", filename: "a.mkv", status: "ready", size_mb: 900, duration_secs: 1440, fps: 23.976,
  streams: [{ index: 0, codec_type: "video", codec_name: "h264", language: "und", width: 1920, height: 1080 }],
  stream_extras: [{ index: 0, bit_depth: 8 }],
  chapters: [{ start_secs: 0, end_secs: 81, title: "Un" }, { start_secs: 81, end_secs: 171, title: "Deux" }],
  ...over,
}) as unknown as AppFile;
const one = (over: Partial<RubricInput> = {}): RubricInput => ({ files: [file()], presets: ["Équilibré"], encode: "H.265, CQ 28", ...over });
const many = (over: Partial<RubricInput> = {}): RubricInput => ({ files: [file(), file(), file({ chapters: [] })], presets: ["Équilibré"], ...over });

describe("rubriques d'Avancé", () => {
  it("range chaque onglet avancé dans une rubrique", () => {
    for (const t of ADVANCED_TABS) expect(rubricOf(t)).not.toBeNull();
    for (const r of RUBRICS) expect(ADVANCED_TABS).toContain(RUBRIC_TAB[r]);
    expect(rubricOf("analyse")).toBe("source");
    expect(rubricOf("pistes")).toBeNull();
  });
  it("réserve l'essai à un fichier seul et prêt", () => {
    expect(visibleRubrics([file()])).toContain("essai");
    expect(visibleRubrics([file({ status: "done" })])).not.toContain("essai");
    expect(visibleRubrics([file(), file()])).not.toContain("essai");
  });
  it("adapte les noms au nombre de fichiers et au rapport de fin", () => {
    expect(rubricLabel("reglages", 1)).toBe("Paramètres d'encodage");
    expect(rubricLabel("reglages", 3)).toBe("Langues et encodage");
    expect(rubricLabel("source", 1, true)).toBe("Rapport et fichier source");
  });
  it("résume les réglages", () => {
    expect(rubricSummary("reglages", one())).toBe("Préréglage Équilibré, H.265, CQ 28");
    expect(rubricSummary("reglages", many())).toBe("Langues selon chaque fichier, préréglage Équilibré");
    expect(rubricSummary("reglages", many({ presets: ["A", "B"] }))).toBe("Langues selon chaque fichier, 2 préréglages différents");
    expect(rubricSummary("reglages", many({ draft: true }))).toBe("Changements à appliquer");
  });
  it("garde le résultat de l'essai visible", () => {
    expect(rubricSummary("essai", one())).toBe("Estimer la taille finale sur un extrait de 30 s");
    expect(rubricSummary("essai", one({ sample: { pct: 40 } }))).toBe("En cours, 40 %");
    expect(rubricSummary("essai", one({ sample: { full: "≈ 410 Mo", gain: "−54 %" } }))).toBe("≈ 410 Mo, −54 %");
  });
  it("compte les chapitres", () => {
    expect(rubricSummary("chapitres", one())).toBe("2 chapitres");
    expect(rubricSummary("chapitres", one({ files: [file({ custom_chapters: [] })] }))).toBe("Tous retirés");
    expect(rubricSummary("chapitres", one({ files: [file({ chapters: [] })] }))).toBe("Aucun");
    expect(rubricSummary("chapitres", many())).toBe("2 fichiers avec 2 chapitres, 1 sans");
  });
  it("décrit la source", () => {
    expect(rubricSummary("source", one())).toBe("H.264, 1920×1080, 23,976 i/s, 8 bits");
    expect(rubricSummary("source", many())).toMatch(/Go, 1 h 12 min, H\.264$/);
  });
});
