import { describe, expect, it } from "vitest";
import {
  DEFAULT_FPS, chapterIndexAt, editorDurationMs, effectiveFps, frameDurationMs, frameRequestMs, jumpBy,
  markerPercent, msFromRatio, nextChapterIndex, previousChapterIndex, snapToFrame, stepFrames, thumbTimestampMs,
} from "../chapterEditorModel";

const ch = (start_secs: number) => ({ start_secs, end_secs: 0, title: "" });

describe("cadence", () => {
  it("cadence", () => {
    // garde une cadence valide, sinon retombe sur la valeur par défaut
    {
      expect(effectiveFps(25)).toBe(25);
      expect(effectiveFps(23.976)).toBeCloseTo(23.976);
      for (const bad of [0, -5, 500, NaN, Infinity, null, undefined]) expect(effectiveFps(bad)).toBe(DEFAULT_FPS);
    }
    // durée d'une image
    {
      expect(frameDurationMs(25)).toBe(40);
      expect(frameDurationMs(undefined)).toBeCloseTo(1000 / 24);
    }
  });
});

describe("pas d'image", () => {
  it("pas d'image", () => {
    // ramène sur la grille d'images
    {
      expect(snapToFrame(1010, 25)).toBe(1000);
      expect(snapToFrame(1021, 25)).toBe(1040);
      expect(snapToFrame(-3, 25)).toBe(0);
      expect(snapToFrame(NaN, 25)).toBe(0);
    }
    // avance et recule d'une image
    {
      expect(stepFrames(1000, 1, 25, 60_000)).toBe(1040);
      expect(stepFrames(1000, -1, 25, 60_000)).toBe(960);
      expect(stepFrames(1000, 10, 25, 60_000)).toBe(1400);
    }
    // reste dans [0, dernière image]
    {
      expect(stepFrames(0, -1, 25, 60_000)).toBe(0);
      expect(stepFrames(59_980, 5, 25, 60_000)).toBe(59_960);
      expect(stepFrames(500, 1, 25, 0)).toBe(0); // durée inconnue
    }
    // la demande ffmpeg tombe un peu avant l'image affichée
    {
      expect(frameRequestMs(1000, 25)).toBe(990);
      expect(frameRequestMs(0, 25)).toBe(0);
      expect(frameRequestMs(1000, 25)).toBeLessThan(1000);
      expect(frameRequestMs(1000, 25)).toBeGreaterThan(1000 - 40);
    }
  });
});

describe("sauts", () => {
  it("borne à [0, durée]", () => {
    expect(jumpBy(1000, 5000, 60_000)).toBe(6000);
    expect(jumpBy(1000, -5000, 60_000)).toBe(0);
    expect(jumpBy(58_000, 5000, 60_000)).toBe(60_000);
    expect(jumpBy(1000, 5000, 0)).toBe(6000);
    expect(jumpBy(NaN, 5000, 0)).toBe(5000);
  });
});

describe("timestamp ffmpeg", () => {
  it("HH:MM:SS.mmm", () => {
    expect(thumbTimestampMs(0)).toBe("00:00:00.000");
    expect(thumbTimestampMs(3_723_250)).toBe("01:02:03.250");
    expect(thumbTimestampMs(41.7)).toBe("00:00:00.042");
    expect(thumbTimestampMs(-5)).toBe("00:00:00.000");
    expect(thumbTimestampMs(NaN)).toBe("00:00:00.000");
  });
});

describe("chapitre en cours", () => {
  const list = [ch(0), ch(300), ch(900)];
  it("chapitre en cours", () => {
    // trouve le dernier chapitre atteint
    {
      expect(chapterIndexAt(list, 0)).toBe(0);
      expect(chapterIndexAt(list, 299.9)).toBe(0);
      expect(chapterIndexAt(list, 300)).toBe(1);
      expect(chapterIndexAt(list, 5000)).toBe(2);
    }
    // -1 avant le premier chapitre ou sans chapitre
    {
      expect(chapterIndexAt([ch(10)], 5)).toBe(-1);
      expect(chapterIndexAt([], 5)).toBe(-1);
    }
    // tolère une liste non triée
    {
      expect(chapterIndexAt([ch(900), ch(0), ch(300)], 400)).toBe(2);
    }
  });
});

describe("frise", () => {
  it("frise", () => {
    // pourcentage et retour en millisecondes
    {
      expect(markerPercent(30, 120)).toBe(25);
      expect(markerPercent(500, 120)).toBe(100);
      expect(markerPercent(-1, 120)).toBe(0);
      expect(markerPercent(30, 0)).toBe(0);
      expect(msFromRatio(0.5, 120_000)).toBe(60_000);
      expect(msFromRatio(2, 120_000)).toBe(120_000);
      expect(msFromRatio(0.5, 0)).toBe(0);
    }
    // durée : fichier d'abord, sonde en repli
    {
      expect(editorDurationMs(120, 99)).toBe(120_000);
      expect(editorDurationMs(0, 99.5)).toBe(99_500);
      expect(editorDurationMs(0, null)).toBe(0);
    }
  });
});

describe("navigation entre chapitres", () => {
  const list = [ch(0), ch(60), ch(120)];

  it("navigation entre chapitres", () => {
    // chapitre précédent : le dernier début strictement avant la position
    {
      expect(previousChapterIndex(list, 90)).toBe(1);
      expect(previousChapterIndex(list, 60)).toBe(0); // pile sur un début : on remonte au précédent
      expect(previousChapterIndex(list, 0)).toBe(-1);
      expect(previousChapterIndex([], 10)).toBe(-1);
    }
    // chapitre suivant : le premier début strictement après la position
    {
      expect(nextChapterIndex(list, 30)).toBe(1);
      expect(nextChapterIndex(list, 60)).toBe(2); // pile sur un début : on avance au suivant
      expect(nextChapterIndex(list, 120)).toBe(-1);
      expect(nextChapterIndex([], 10)).toBe(-1);
    }
    // la tolérance d'une image évite de rester sur le chapitre qu'on vient de rejoindre
    {
      const frame = 0.041;
      // L'image affichée tombe juste avant le début du chapitre 2 (60,03 s) : « suivant » ne doit pas le reproposer.
      expect(nextChapterIndex([ch(0), ch(60.03), ch(120)], 60.0, frame)).toBe(2);
      // Et juste après : « précédent » ne doit pas le reproposer non plus.
      expect(previousChapterIndex([ch(0), ch(59.98), ch(120)], 60.0, frame)).toBe(0);
    }
    // fonctionne sur une liste non triée
    {
      const shuffled = [ch(120), ch(0), ch(60)];
      expect(previousChapterIndex(shuffled, 90)).toBe(2);
      expect(nextChapterIndex(shuffled, 30)).toBe(2);
    }
  });
});
