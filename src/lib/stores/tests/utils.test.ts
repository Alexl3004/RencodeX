import { describe, it, expect } from "vitest";
import { formatTime, formatSize, gainPct } from "../../utils";

describe("formatTime", () => {
  it("affiche '--:--' pour une valeur invalide", () => {
    expect(formatTime(NaN)).toBe("--:--");
    expect(formatTime(Infinity)).toBe("--:--");
    expect(formatTime(-5)).toBe("--:--");
  });

  it("affiche uniquement les secondes en dessous d'une minute", () => {
    expect(formatTime(0)).toBe("00s");
    expect(formatTime(9)).toBe("09s");
    expect(formatTime(59)).toBe("59s");
  });

  it("affiche minutes + secondes en dessous d'une heure", () => {
    expect(formatTime(60)).toBe("01m 00s");
    expect(formatTime(125)).toBe("02m 05s");
    expect(formatTime(3599)).toBe("59m 59s");
  });

  it("affiche heures + minutes + secondes au-delà d'une heure", () => {
    expect(formatTime(3600)).toBe("1h 00m 00s");
    expect(formatTime(3661)).toBe("1h 01m 01s");
    expect(formatTime(7325)).toBe("2h 02m 05s");
  });
});

describe("formatSize", () => {
  it("affiche en MB en dessous de 1024", () => {
    expect(formatSize(0)).toBe("0.0 MB");
    expect(formatSize(512)).toBe("512.0 MB");
    expect(formatSize(1023.99)).toBe("1024.0 MB");
  });

  it("bascule en GB à partir de 1024 MB", () => {
    expect(formatSize(1024)).toBe("1.00 GB");
    expect(formatSize(2048)).toBe("2.00 GB");
    expect(formatSize(1536)).toBe("1.50 GB");
  });
});

describe("gainPct", () => {
  it("retourne '--' si la taille de départ est nulle ou négative", () => {
    expect(gainPct(0, 100)).toBe("--");
    expect(gainPct(-10, 100)).toBe("--");
  });

  it("calcule un pourcentage de réduction positif", () => {
    expect(gainPct(100, 50)).toBe("50.0%");
    expect(gainPct(200, 150)).toBe("25.0%");
  });

  it("calcule un pourcentage négatif si le fichier grossit", () => {
    expect(gainPct(100, 150)).toBe("-50.0%");
  });

  it("retourne 0.0% si la taille ne change pas", () => {
    expect(gainPct(100, 100)).toBe("0.0%");
  });
});