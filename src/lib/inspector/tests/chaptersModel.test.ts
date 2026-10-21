import { describe, it, expect } from "vitest";
import {
  aggregateChapters, chapterCountText, chaptersSummary, formatChapter, formatFileChapters,
} from "$lib/inspector/chaptersModel";
import type { ChapterInfo } from "$lib/stores/types";

const ch = (start: number, title = ""): ChapterInfo => ({ start_secs: start, end_secs: start + 1, title });

describe("formatChapter", () => {
  it("numéro sur 2 chiffres, heure au format du mono, titre", () => {
    expect(formatChapter(ch(0, "Ouverture"), 0)).toEqual({ num: "01", time: "0:00", title: "Ouverture", hasTitle: true });
    expect(formatChapter(ch(312.4, "Générique"), 1)).toMatchObject({ num: "02", time: "5:12" });
    expect(formatChapter(ch(3723, "Fin"), 11)).toMatchObject({ num: "12", time: "1:02:03" });
  });
  it("titre vide ou blanc : « Chapitre N », marqué comme repli", () => {
    expect(formatChapter(ch(5), 2)).toMatchObject({ title: "Chapitre 3", hasTitle: false });
    expect(formatChapter(ch(5, "   "), 0)).toMatchObject({ title: "Chapitre 1", hasTitle: false });
  });
  it("au-delà de 99 chapitres : pas de troncature", () => {
    expect(formatChapter(ch(0), 99).num).toBe("100");
  });
});

describe("formatFileChapters", () => {
  it("garde l'ordre et numérote", () => {
    const r = formatFileChapters([ch(0, "a"), ch(60, "b")]);
    expect(r.map((c) => [c.num, c.time, c.title])).toEqual([["01", "0:00", "a"], ["02", "1:00", "b"]]);
  });
  it("aucun chapitre → liste vide", () => {
    expect(formatFileChapters([])).toEqual([]);
  });
});

describe("aggregateChapters", () => {
  it("total, fichiers avec / sans chapitre", () => {
    const a = aggregateChapters([{ chapters: [ch(0), ch(1)] }, { chapters: [] }, { chapters: [ch(0)] }]);
    expect(a).toEqual({ fileCount: 3, totalChapters: 3, filesWithChapters: 2, filesWithoutChapters: 1 });
  });
  it("liste vide : zéros", () => {
    expect(aggregateChapters([])).toEqual({ fileCount: 0, totalChapters: 0, filesWithChapters: 0, filesWithoutChapters: 0 });
  });
});

describe("textes", () => {
  it("résumé : segment « sans chapitre » omis à 0, pluriels", () => {
    expect(chaptersSummary(aggregateChapters([{ chapters: [ch(0)] }, { chapters: [ch(0), ch(1)] }]))).toBe(
      "2 fichiers · 3 chapitres",
    );
    expect(chaptersSummary(aggregateChapters([{ chapters: [ch(0)] }, { chapters: [] }, { chapters: [] }]))).toBe(
      "3 fichiers · 1 chapitre · 2 fichiers sans chapitre",
    );
    expect(chaptersSummary(aggregateChapters([{ chapters: [] }, { chapters: [ch(0)] }]))).toBe(
      "2 fichiers · 1 chapitre · 1 fichier sans chapitre",
    );
  });
  it("en-tête de groupe", () => {
    expect(chapterCountText(12)).toBe("12 chapitres");
    expect(chapterCountText(1)).toBe("1 chapitre");
    expect(chapterCountText(0)).toBe("pas de chapitres");
  });
});
