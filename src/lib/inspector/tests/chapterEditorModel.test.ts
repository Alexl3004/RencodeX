import { describe, expect, it } from "vitest";
import {
  DEFAULT_FPS, chapterIndexAt, editorDurationMs, effectiveFps, frameDurationMs, frameRequestMs, jumpBy,
  markerPercent, msFromRatio, snapToFrame, stepFrames, thumbTimestampMs,
} from "../chapterEditorModel";

const ch = (start_secs: number) => ({ start_secs, end_secs: 0, title: "" });

describe("cadence", () => {
  it("garde une cadence valide, sinon retombe sur la valeur par défaut", () => {
    expect(effectiveFps(25)).toBe(25);
    expect(effectiveFps(23.976)).toBeCloseTo(23.976);
    for (const bad of [0, -5, 500, NaN, Infinity, null, undefined]) expect(effectiveFps(bad)).toBe(DEFAULT_FPS);
  });

  it("durée d'une image", () => {
    expect(frameDurationMs(25)).toBe(40);
    expect(frameDurationMs(undefined)).toBeCloseTo(1000 / 24);
  });
});

describe("pas d'image", () => {
  it("ramène sur la grille d'images", () => {
    expect(snapToFrame(1010, 25)).toBe(1000);
    expect(snapToFrame(1021, 25)).toBe(1040);
    expect(snapToFrame(-3, 25)).toBe(0);
    expect(snapToFrame(NaN, 25)).toBe(0);
  });

  it("avance et recule d'une image", () => {
    expect(stepFrames(1000, 1, 25, 60_000)).toBe(1040);
    expect(stepFrames(1000, -1, 25, 60_000)).toBe(960);
    expect(stepFrames(1000, 10, 25, 60_000)).toBe(1400);
  });

  it("reste dans [0, dernière image]", () => {
    expect(stepFrames(0, -1, 25, 60_000)).toBe(0);
    expect(stepFrames(59_980, 5, 25, 60_000)).toBe(59_960);
    expect(stepFrames(500, 1, 25, 0)).toBe(0); // durée inconnue
  });

  it("la demande ffmpeg tombe un peu avant l'image affichée", () => {
    expect(frameRequestMs(1000, 25)).toBe(990);
    expect(frameRequestMs(0, 25)).toBe(0);
    expect(frameRequestMs(1000, 25)).toBeLessThan(1000);
    expect(frameRequestMs(1000, 25)).toBeGreaterThan(1000 - 40);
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
  it("trouve le dernier chapitre atteint", () => {
    expect(chapterIndexAt(list, 0)).toBe(0);
    expect(chapterIndexAt(list, 299.9)).toBe(0);
    expect(chapterIndexAt(list, 300)).toBe(1);
    expect(chapterIndexAt(list, 5000)).toBe(2);
  });
  it("-1 avant le premier chapitre ou sans chapitre", () => {
    expect(chapterIndexAt([ch(10)], 5)).toBe(-1);
    expect(chapterIndexAt([], 5)).toBe(-1);
  });
  it("tolère une liste non triée", () => {
    expect(chapterIndexAt([ch(900), ch(0), ch(300)], 400)).toBe(2);
  });
});

describe("frise", () => {
  it("pourcentage et retour en millisecondes", () => {
    expect(markerPercent(30, 120)).toBe(25);
    expect(markerPercent(500, 120)).toBe(100);
    expect(markerPercent(-1, 120)).toBe(0);
    expect(markerPercent(30, 0)).toBe(0);
    expect(msFromRatio(0.5, 120_000)).toBe(60_000);
    expect(msFromRatio(2, 120_000)).toBe(120_000);
    expect(msFromRatio(0.5, 0)).toBe(0);
  });

  it("durée : fichier d'abord, sonde en repli", () => {
    expect(editorDurationMs(120, 99)).toBe(120_000);
    expect(editorDurationMs(0, 99.5)).toBe(99_500);
    expect(editorDurationMs(0, null)).toBe(0);
  });
});
