import { describe, expect, it } from "vitest";
import type { RemoteKindResult } from "#lib/stores/types";
import { describeSize, type NameIssue } from "../apercuModel";
import { conflictView, idSample, nameParts, renameTitle, sizeLine, titleChoices } from "../outputView";

type F = Parameters<typeof titleChoices>[0][number];
const file = (title: string, tmdb: string | null = null, confidence = "exact", id = 129): F => ({
  filename: `${title}.mkv`,
  cleaned: { title } as F["cleaned"],
  remote_kind: tmdb === null ? undefined : ({ provider_id: id, media_type: "tv", title: tmdb, year: 2009, confidence } as RemoteKindResult),
  remote_state: "resolved",
}) as F;
const results = (files: F[], active = true) => titleChoices(files, active).map((c) => c.result);
const issue = (outcome: NameIssue["outcome"], reason: NameIssue["reason"] = "exists"): NameIssue => ({ outcome, reason, label: "" });

describe("titleChoices", () => {
  it("montre le titre que donnerait chaque réglage", () => {
    expect(results([file("FMA", "Fullmetal Alchemist")])).toEqual(["FMA", "Fullmetal Alchemist", "Fullmetal Alchemist"]);
    expect(results([file("FMA", "Fullmetal", "close")])).toEqual(["FMA", "FMA, faute de correspondance exacte", "Fullmetal"]);
    expect(results([file("FMA")])[2]).toBe("FMA, faute de correspondance");
    expect(results([file("FMA", "Fullmetal")], false)[1]).toBe("FMA, car la détection TMDB est désactivée");
  });

  it("résume une sélection", () => {
    expect(results([file("FMA", "Fullmetal"), file("FMA", "Fullmetal")])).toEqual(["FMA", "Fullmetal", "Fullmetal"]);
    expect(results([file("A", "Un"), file("B")])).toEqual(["Un titre par fichier", "1 titre sur 2 pris sur TMDB", "1 titre sur 2 pris sur TMDB"]);
    expect(titleChoices([], true)).toEqual([]);
  });
});

describe("idSample", () => {
  it("donne l'identifiant, ou dit combien de fichiers en ont un", () => {
    expect(idSample([file("A", "Un")], "file")).toBe("{tmdb-129}");
    expect(idSample([file("A", "Un"), file("B", "Un")], "file")).toBe("{tmdb-129}");
    expect(idSample([file("A", "Un"), file("B")], "file")).toBe("Pour 1 fichier sur 2");
    expect(idSample([file("A", "Un", "close")], "tmdb_exact")).toBe("Aucune correspondance sûre pour ce fichier");
  });
});

describe("noms et taille", () => {
  it("isole l'épisode", () => {
    expect(nameParts("Show.s01e03.1080p", "S01E03")).toEqual({ head: "Show.", key: "s01e03", tail: ".1080p" });
    expect(nameParts("Film.2020", "")).toEqual({ head: "Film.2020", key: "", tail: "" });
  });

  it("annonce les renommages", () => {
    expect(renameTitle({ count: 12, readyCount: 12, renamedCount: 12 })).toBe("12 fichiers seront renommés");
    expect(renameTitle({ count: 12, readyCount: 3, renamedCount: 1 })).toBe("1 fichier sur 12 sera renommé");
    expect(renameTitle({ count: 2, readyCount: 0, renamedCount: 2 })).toBe("2 fichiers renommés");
    expect(renameTitle({ count: 2, readyCount: 2, renamedCount: 0 })).toBe("Aucun nom ne change");
  });

  it("dit la taille en une phrase", () => {
    expect(sizeLine(describeSize(900, null))).toMatch(/^Taille finale non estimable, source de 900/);
    const s = { sourceLabel: "900 Mo", outputLabel: "≈ 410 Mo", deltaLabel: "−54 %", smaller: true, worstLabel: null, timeLabel: "≈ environ 3 min", indicative: false };
    expect(sizeLine(s)).toBe("Environ 410 Mo au lieu de 900 Mo, 3 min d'encodage");
    expect(sizeLine({ ...s, timeLabel: null, indicative: true })).toBe("Environ 410 Mo au lieu de 900 Mo (ordre de grandeur)");
    expect(sizeLine({ ...s, outputLabel: "gain faible probable", deltaLabel: null, timeLabel: null })).toBe("Gain faible probable, source de 900 Mo");
  });
});

describe("conflictView", () => {
  it("nomme le conflit d'un fichier et sa conséquence", () => {
    expect(conflictView([], 1)).toBeNull();
    expect(conflictView([issue("renamed")], 1)).toEqual({ title: "Ce nom existe déjà", effect: null });
    expect(conflictView([issue("blocked", "source")], 1)).toEqual({ title: "Même nom que l'original", effect: "Ce fichier ne sera pas encodé." });
    expect(conflictView([issue("overwritten")], 1)?.effect).toBe("L'ancien fichier sera remplacé.");
  });

  it("compte les conflits d'une sélection", () => {
    expect(conflictView([issue("renamed")], 12)).toEqual({ title: "1 nom existe déjà", effect: null });
    expect(conflictView([issue("blocked"), issue("overwritten", "duplicate")], 12)).toEqual({
      title: "2 noms en conflit", effect: "1 fichier ne sera pas encodé. 1 ancien fichier sera remplacé.",
    });
  });
});
