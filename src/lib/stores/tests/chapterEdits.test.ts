import { describe, it, expect } from "vitest";
import type { ChapterInfo } from "../types";
import {
  MAX_CHAPTERS,
  addChapter,
  exportChaptersText,
  formatTimecodeMs,
  mergeWithNext,
  parseChaptersText,
  parseSignedTimecode,
  parseTimecode,
  shiftAllChapters,
  shiftChapterStart,
  chapterLabel,
  cloneChapters,
  customChaptersFor,
  editedChapters,
  effectiveChapters,
  formatTimecode,
  generateChapters,
  generatedCount,
  hasChapterEdits,
  isValidInterval,
  relinkChapters,
  removeChapter,
  renameChapter,
  sameChapters,
  transferChapters,
} from "../encoding/chapterEdits";

const ch = (start: number, end: number, title = ""): ChapterInfo => ({ start_secs: start, end_secs: end, title });

describe("formatTimecode / chapterLabel", () => {
  it("formatTimecode / chapterLabel", () => {
    // formate en m:ss puis h:mm:ss
    {
      expect(formatTimecode(0)).toBe("0:00");
      expect(formatTimecode(65.9)).toBe("1:05");
      expect(formatTimecode(3723)).toBe("1:02:03");
      expect(formatTimecode(-4)).toBe("0:00");
      expect(formatTimecode(NaN)).toBe("0:00");
    }
    // nomme un chapitre sans titre « Chapitre N »
    {
      expect(chapterLabel("", 2)).toBe("Chapitre 3");
      expect(chapterLabel("  ", 0)).toBe("Chapitre 1");
      expect(chapterLabel("Intro", 0)).toBe("Intro");
    }
  });
});

describe("relinkChapters", () => {
  it("relinkChapters", () => {
    // trie, chaîne les fins et termine le dernier à la durée
    {
      const out = relinkChapters([ch(600, 0, "B"), ch(0, 0, "A"), ch(1200, 0, "C")], 1800);
      expect(out.map((c) => c.title)).toEqual(["A", "B", "C"]);
      expect(out.map((c) => c.end_secs)).toEqual([600, 1200, 1800]);
    }
    // écarte les débuts négatifs / non finis et ne dépasse jamais le début
    {
      const out = relinkChapters([ch(-1, 5, "neg"), ch(NaN, 5, "nan"), ch(100, 0, "ok")], 50);
      expect(out).toEqual([ch(100, 100, "ok")]);
    }
    // plafonne à MAX_CHAPTERS
    {
      const many = Array.from({ length: MAX_CHAPTERS + 10 }, (_, i) => ch(i, 0));
      expect(relinkChapters(many, 5000)).toHaveLength(MAX_CHAPTERS);
    }
    // ne modifie pas l'entrée
    {
      const input = [ch(10, 20, "x")];
      relinkChapters(input, 100);
      expect(input).toEqual([ch(10, 20, "x")]);
    }
  });
});

describe("renameChapter / removeChapter", () => {
  const base = [ch(0, 100, "A"), ch(100, 200, "B"), ch(200, 300, "C")];

  it("renameChapter / removeChapter", () => {
    // renomme un seul chapitre sans toucher aux autres
    {
      const out = renameChapter(base, 1, "Milieu");
      expect(out.map((c) => c.title)).toEqual(["A", "Milieu", "C"]);
      expect(base[1].title).toBe("B");
    }
    // supprime un chapitre : le précédent absorbe sa durée
    {
      const out = removeChapter(base, 1, 300);
      expect(out.map((c) => c.title)).toEqual(["A", "C"]);
      expect(out[0]).toMatchObject({ start_secs: 0, end_secs: 200 });
    }
    // supprimer le dernier prolonge l'avant-dernier jusqu'à la fin
    {
      const out = removeChapter(base, 2, 300);
      expect(out[1]).toMatchObject({ title: "B", end_secs: 300 });
    }
    // supprimer le seul chapitre donne une liste vide ; index invalide = inchangé
    {
      expect(removeChapter([ch(0, 10, "A")], 0, 10)).toEqual([]);
      expect(removeChapter(base, 9, 300)).toEqual(base);
    }
  });
});

describe("génération toutes les N minutes", () => {
  it("génération toutes les N minutes", () => {
    // compte les chapitres sans en créer un de durée nulle
    {
      expect(generatedCount(1500, 5)).toBe(5);
      expect(generatedCount(1501, 5)).toBe(6);
      expect(generatedCount(60, 5)).toBe(1);
      expect(generatedCount(0, 5)).toBe(0);
      expect(generatedCount(600, 0)).toBe(0);
    }
    // génère 0:00, 5:00, 10:00… titrés Chapitre N, fins chaînées
    {
      const out = generateChapters(1000, 5);
      expect(out.map((c) => c.start_secs)).toEqual([0, 300, 600, 900]);
      expect(out.map((c) => c.title)).toEqual(["Chapitre 1", "Chapitre 2", "Chapitre 3", "Chapitre 4"]);
      expect(out.map((c) => c.end_secs)).toEqual([300, 600, 900, 1000]);
    }
    // refuse un intervalle invalide ou qui dépasserait le plafond
    {
      expect(generateChapters(1000, 0)).toEqual([]);
      expect(generateChapters(1000, NaN)).toEqual([]);
      expect(generateChapters(0, 5)).toEqual([]);
      // 1 min sur 20 h = 1200 chapitres > MAX_CHAPTERS
      expect(isValidInterval(20 * 3600, 1)).toBe(false);
      expect(generateChapters(20 * 3600, 1)).toEqual([]);
      expect(isValidInterval(2 * 3600, 1)).toBe(true);
    }
  });
});

describe("chapitres effectifs et valeur stockée", () => {
  const source = [ch(0, 100, "A"), ch(100, 200, "B")];

  it("chapitres effectifs et valeur stockée", () => {
    // effectiveChapters : édités > source > vide
    {
      expect(effectiveChapters({ chapters: source })).toEqual(source);
      expect(effectiveChapters({ chapters: source, custom_chapters: [] })).toEqual([]);
      expect(effectiveChapters({ chapters: source, custom_chapters: [ch(0, 5, "X")] })).toEqual([ch(0, 5, "X")]);
      expect(effectiveChapters({})).toEqual([]);
      expect(hasChapterEdits({ custom_chapters: [] })).toBe(true);
      expect(hasChapterEdits({ custom_chapters: null })).toBe(false);
      expect(hasChapterEdits({})).toBe(false);
    }
    // editedChapters : un brouillon identique à la source n'est pas une édition
    {
      expect(editedChapters(cloneChapters(source), source, 200)).toBeNull();
      expect(editedChapters([], undefined, 200)).toBeNull();
    }
    // editedChapters : renommage, suppression totale et génération sont des éditions
    {
      expect(editedChapters(renameChapter(source, 0, "Intro"), source, 200)).toEqual([
        ch(0, 100, "Intro"),
        ch(100, 200, "B"),
      ]);
      expect(editedChapters([], source, 200)).toEqual([]);
      expect(editedChapters(generateChapters(1000, 5), undefined, 1000)).toHaveLength(4);
    }
    // sameChapters compare débuts, fins et titres (espaces de bord ignorés)
    {
      expect(sameChapters([ch(0, 1, "a ")], [ch(0, 1, "a")])).toBe(true);
      expect(sameChapters([ch(0, 1, "a")], [ch(0, 2, "a")])).toBe(false);
      expect(sameChapters([ch(0, 1, "a")], [])).toBe(false);
    }
    // customChaptersFor : null sans édition, ou quand la suppression est demandée ; sinon une copie
    {
      const edited = [ch(0, 10, "X")];
      expect(customChaptersFor({ custom_chapters: undefined }, "keep")).toBeNull();
      expect(customChaptersFor({ custom_chapters: null }, "keep")).toBeNull();
      expect(customChaptersFor({ custom_chapters: edited }, "remove")).toBeNull();
      const out = customChaptersFor({ custom_chapters: edited }, "keep");
      expect(out).toEqual(edited);
      expect(out).not.toBe(edited);
      expect(out![0]).not.toBe(edited[0]);
      expect(customChaptersFor({ custom_chapters: [] }, "keep")).toEqual([]);
    }
  });
});

describe("parseTimecode / formatTimecodeMs", () => {
  it("parseTimecode / formatTimecodeMs", () => {
    // lit secondes, m:ss et h:mm:ss avec fraction facultative
    {
      expect(parseTimecode("90")).toBe(90);
      expect(parseTimecode("1:30")).toBe(90);
      expect(parseTimecode("01:02:03")).toBe(3723);
      expect(parseTimecode("1:02:03.250")).toBe(3723.25);
      expect(parseTimecode(" 12:03,5 ")).toBe(723.5);
    }
    // refuse les saisies invalides
    {
      for (const bad of ["", "abc", "1:75", "1:02:99", "-5", "1::2", "1:2:3:4", "1.2.3"]) {
        expect(parseTimecode(bad)).toBeNull();
      }
    }
    // formate à la milliseconde, heures forcées en option, et relit ce qu'il écrit
    {
      expect(formatTimecodeMs(0)).toBe("0:00");
      expect(formatTimecodeMs(65.5)).toBe("1:05.500");
      expect(formatTimecodeMs(3723.25)).toBe("1:02:03.250");
      expect(formatTimecodeMs(0, true)).toBe("00:00:00.000");
      expect(parseTimecode(formatTimecodeMs(3723.25, true))).toBe(3723.25);
    }
  });
});

describe("addChapter", () => {
  const base = [ch(0, 100, "A"), ch(100, 300, "B")];

  it("addChapter", () => {
    // insère au bon endroit et raccourcit le précédent
    {
      const out = addChapter(base, 150, " Milieu ", 300)!;
      expect(out.map((c) => c.title)).toEqual(["A", "B", "Milieu"]);
      expect(out[1]).toMatchObject({ start_secs: 100, end_secs: 150 });
      expect(out[2]).toMatchObject({ start_secs: 150, end_secs: 300 });
    }
    // peut démarrer avant le premier chapitre
    {
      const out = addChapter([ch(60, 300, "B")], 0, "", 300)!;
      expect(out.map((c) => c.start_secs)).toEqual([0, 60]);
      expect(out[0].end_secs).toBe(60);
    }
    // refuse un début invalide, hors du fichier ou déjà pris
    {
      expect(addChapter(base, -1, "x", 300)).toBeNull();
      expect(addChapter(base, NaN, "x", 300)).toBeNull();
      expect(addChapter(base, 300, "x", 300)).toBeNull();
      expect(addChapter(base, 100, "x", 300)).toBeNull();
      expect(addChapter(base, 100.0004, "x", 300)).toBeNull();
    }
    // refuse au plafond et ne modifie pas l'entrée
    {
      const full = Array.from({ length: MAX_CHAPTERS }, (_, i) => ch(i, i + 1));
      expect(addChapter(full, MAX_CHAPTERS + 0.5, "x", 5000)).toBeNull();
      addChapter(base, 150, "x", 300);
      expect(base).toEqual([ch(0, 100, "A"), ch(100, 300, "B")]);
    }
  });
});

describe("shiftChapterStart", () => {
  const base = [ch(0, 100, "A"), ch(100, 200, "B"), ch(200, 300, "C")];

  it("shiftChapterStart", () => {
    // décale un début entre ses voisins et recale les fins
    {
      const out = shiftChapterStart(base, 1, 140, 300)!;
      expect(out[0]).toMatchObject({ start_secs: 0, end_secs: 140 });
      expect(out[1]).toMatchObject({ start_secs: 140, end_secs: 200, title: "B" });
    }
    // le premier chapitre peut commencer plus tard, le dernier jusqu'à la fin du fichier
    {
      expect(shiftChapterStart(base, 0, 30, 300)![0].start_secs).toBe(30);
      expect(shiftChapterStart(base, 2, 299, 300)![2]).toMatchObject({ start_secs: 299, end_secs: 300 });
    }
    // refuse de franchir un voisin, de sortir du fichier ou de viser un index inexistant
    {
      expect(shiftChapterStart(base, 1, 0, 300)).toBeNull();
      expect(shiftChapterStart(base, 1, 250, 300)).toBeNull();
      expect(shiftChapterStart(base, 1, 200, 300)).toBeNull();
      expect(shiftChapterStart(base, 2, 300, 300)).toBeNull();
      expect(shiftChapterStart(base, 1, -2, 300)).toBeNull();
      expect(shiftChapterStart(base, 7, 150, 300)).toBeNull();
    }
  });
});

describe("mergeWithNext", () => {
  const base = [ch(0, 100, "A"), ch(100, 200, ""), ch(200, 300, "C")];

  it("mergeWithNext", () => {
    // garde le début du premier, la fin du second et le titre du premier
    {
      const out = mergeWithNext(base, 0, 300);
      expect(out).toHaveLength(2);
      expect(out[0]).toMatchObject({ start_secs: 0, end_secs: 200, title: "A" });
    }
    // reprend le titre du suivant quand le premier n'en a pas
    {
      const out = mergeWithNext([ch(0, 100, ""), ch(100, 200, "B")], 0, 200);
      expect(out).toEqual([ch(0, 200, "B")]);
    }
    // fusionner les deux derniers prolonge jusqu'à la fin
    {
      expect(mergeWithNext(base, 1, 300)[1]).toMatchObject({ start_secs: 100, end_secs: 300, title: "C" });
    }
    // dernier chapitre ou index invalide : inchangé
    {
      expect(mergeWithNext(base, 2, 300)).toEqual(base);
      expect(mergeWithNext(base, -1, 300)).toEqual(base);
    }
  });
});

describe("import / export texte", () => {
  const list = [ch(0, 65.5, "Intro"), ch(65.5, 3723.25, ""), ch(3723.25, 4000, "Fin")];

  it("import / export texte", () => {
    // exporte au format OGM, sans ligne NAME pour un titre vide
    {
      expect(exportChaptersText(list, 4000)).toBe(
        [
          "CHAPTER01=00:00:00.000",
          "CHAPTER01NAME=Intro",
          "CHAPTER02=00:01:05.500",
          "CHAPTER03=01:02:03.250",
          "CHAPTER03NAME=Fin",
          "",
        ].join("\n"),
      );
      expect(exportChaptersText([], 100)).toBe("");
    }
    // réimporte ce qu'il exporte (aller-retour)
    {
      const { chapters, skipped } = parseChaptersText(exportChaptersText(list, 4000), 4000);
      expect(skipped).toBe(0);
      expect(chapters).toEqual(list);
    }
    // lit le format une ligne par chapitre (crochets, tirets, BOM, CRLF)
    {
      const text = "\uFEFF0:00 Intro\r\n[1:05] - Suite\r\n1:02:03.5 | Fin\r\n";
      const { chapters, skipped } = parseChaptersText(text, 4000);
      expect(skipped).toBe(0);
      expect(chapters.map((c) => [c.start_secs, c.title])).toEqual([
        [0, "Intro"],
        [65, "Suite"],
        [3723.5, "Fin"],
      ]);
      expect(chapters[2].end_secs).toBe(4000);
    }
    // trie, écarte les doublons, les débuts hors fichier et les lignes illisibles
    {
      const text = ["10:00 B", "0:00 A", "10:00 doublon", "99:00 trop loin", "n'importe quoi", "42 sans deux-points"].join("\n");
      const { chapters, skipped } = parseChaptersText(text, 1000);
      expect(chapters.map((c) => c.title)).toEqual(["A", "B"]);
      expect(skipped).toBe(4);
    }
    // OGM : ordre libre, nom sans timecode ignoré
    {
      const text = "CHAPTER02NAME=Deux\nCHAPTER02=00:10:00\nCHAPTER01=00:00:00\nCHAPTER09NAME=orphelin";
      const { chapters, skipped } = parseChaptersText(text, 0);
      expect(chapters.map((c) => c.title)).toEqual(["", "Deux"]);
      expect(skipped).toBe(1);
    }
    // texte vide ou sans chapitre : liste vide
    {
      expect(parseChaptersText("", 100)).toEqual({ chapters: [], skipped: 0 });
    }
  });
});

describe("transferChapters", () => {
  // Épisode de 1400 s : intro 0–90, corps 90–1300, générique 1300–1400.
  const season = [ch(0, 90, "Intro"), ch(90, 1300, "Épisode"), ch(1300, 1400, "Générique")];
  const starts = (r: { chapters: ChapterInfo[] }) => r.chapters.map((c) => c.start_secs);

  it("transferChapters", () => {
    // exact : garde les timecodes et écarte ceux qui sortent du fichier
    {
      const r = transferChapters(season, 1400, 1250, "exact");
      expect(starts(r)).toEqual([0, 90]);
      expect(r.dropped).toBe(1);
      expect(r.chapters[1].end_secs).toBe(1250);
    }
    // proportional : multiplie par le rapport des durées
    {
      const r = transferChapters(season, 1400, 1470, "proportional");
      expect(starts(r)).toEqual([0, 94.5, 1365]);
      expect(r.dropped).toBe(0);
      expect(r.chapters.map((c) => c.title)).toEqual(["Intro", "Épisode", "Générique"]);
      expect(r.chapters[2].end_secs).toBe(1470);
    }
    // anchored : 1ʳᵉ moitié depuis le début, 2ᵈᵉ moitié depuis la fin
    {
      const r = transferChapters(season, 1400, 1470, "anchored");
      expect(starts(r)).toEqual([0, 90, 1370]);
    }
    // anchored : un générique trop long pour une cible courte sort du fichier
    {
      const r = transferChapters([ch(0, 100, "A"), ch(1300, 1400, "Fin")], 1400, 60, "anchored");
      expect(starts(r)).toEqual([0]);
      expect(r.dropped).toBe(1);
    }
    // durée inconnue d'un côté : timecodes inchangés
    {
      expect(starts(transferChapters(season, 0, 1470, "proportional"))).toEqual([0, 90, 1300]);
      expect(starts(transferChapters(season, 1400, 0, "anchored"))).toEqual([0, 90, 1300]);
    }
    // écarte les débuts confondus après arrondi
    {
      const r = transferChapters([ch(0, 0.4, "A"), ch(0.4, 2, "B")], 1000, 1, "proportional");
      expect(starts(r)).toEqual([0]);
      expect(r.dropped).toBe(1);
    }
    // liste vide : « aucun chapitre » est copié tel quel
    {
      expect(transferChapters([], 1400, 1470, "proportional")).toEqual({ chapters: [], dropped: 0 });
    }
    // ne modifie pas la liste d'origine
    {
      const copy = cloneChapters(season);
      transferChapters(season, 1400, 1470, "proportional");
      expect(season).toEqual(copy);
    }
  });
});

describe("parseSignedTimecode", () => {
  it("parseSignedTimecode", () => {
    // lit un décalage signé, le plus typographique compris
    {
      expect(parseSignedTimecode("+2.5")).toBe(2.5);
      expect(parseSignedTimecode("2.5")).toBe(2.5);
      expect(parseSignedTimecode("-0:01.5")).toBe(-1.5);
      expect(parseSignedTimecode("−90")).toBe(-90);
      expect(parseSignedTimecode(" - 1:02:03 ")).toBe(-3723);
    }
    // refuse le texte illisible
    {
      for (const bad of ["", "+", "abc", "--5", "1:75", "+-3"]) expect(parseSignedTimecode(bad)).toBeNull();
    }
  });
});

describe("shiftAllChapters", () => {
  const base = [ch(0, 100, "A"), ch(100, 200, "B"), ch(200, 300, "C")];

  it("shiftAllChapters", () => {
    // décale tous les débuts et recalcule les fins
    {
      const out = shiftAllChapters(base, 10, 300)!;
      expect(out.map((c) => c.start_secs)).toEqual([10, 110, 210]);
      expect(out.map((c) => c.end_secs)).toEqual([110, 210, 300]);
      expect(out.map((c) => c.title)).toEqual(["A", "B", "C"]);
    }
    // accepte un décalage négatif tant que le premier début reste ≥ 0
    {
      const out = shiftAllChapters([ch(5, 100, "A"), ch(100, 300, "B")], -5, 300)!;
      expect(out.map((c) => c.start_secs)).toEqual([0, 95]);
    }
    // refuse (sans rien tronquer) si un début sortirait du fichier
    {
      expect(shiftAllChapters(base, -1, 300)).toBeNull(); // le premier passerait sous 0
      expect(shiftAllChapters(base, 100, 300)).toBeNull(); // le dernier atteindrait la durée
    }
    // sans durée connue, seule la borne basse s'applique
    {
      expect(shiftAllChapters(base, 1000, 0)).not.toBeNull();
      expect(shiftAllChapters(base, -1, 0)).toBeNull();
    }
    // refuse une liste vide, un décalage nul ou illisible
    {
      expect(shiftAllChapters([], 5, 300)).toBeNull();
      expect(shiftAllChapters(base, 0, 300)).toBeNull();
      expect(shiftAllChapters(base, NaN, 300)).toBeNull();
    }
    // ne modifie pas la liste d'origine
    {
      shiftAllChapters(base, 10, 300);
      expect(base.map((c) => c.start_secs)).toEqual([0, 100, 200]);
    }
  });
});
