import { describe, it, expect } from "vitest";
import {
  explainError, errorText, formatExplained,
  summarizeFfmpegError, summarizeFailure,
} from "../encoding/errorExplain";

describe("errorText", () => {
  it("gère string, Error, objet et valeurs vides", () => {
    expect(errorText("  boom ")).toBe("boom");
    expect(errorText(new Error("x"))).toBe("x");
    expect(errorText({ message: "m" })).toBe("m");
    expect(errorText(null)).toBe("");
  });
});

describe("explainError", () => {
  it("reconnaît l'espace disque, les droits et les fichiers manquants", () => {
    expect(explainError("No space left on device").message).toMatch(/Espace disque/);
    expect(explainError("Permission denied (os error 13)").message).toMatch(/Accès refusé/);
    expect(explainError("No such file or directory").message).toMatch(/introuvable/);
  });
  it("reconnaît un fichier corrompu", () => {
    expect(explainError("moov atom not found").hint).toBeTruthy();
  });
  it("cause inconnue : garde le texte d'origine sans astuce inventée", () => {
    const r = explainError("quelque chose d'étrange");
    expect(r.message).toBe("quelque chose d'étrange");
    expect(r.hint).toBeUndefined();
  });
  it("tronque les messages très longs et gère l'absence de message", () => {
    expect(explainError("x".repeat(500)).message.length).toBeLessThanOrEqual(201);
    expect(explainError("").message).toBe("Erreur inconnue.");
  });
});

describe("formatExplained", () => {
  it("met l'action sur la 2e ligne", () => {
    expect(formatExplained({ message: "A", hint: "B", raw: "" })).toBe("A\n→ B");
    expect(formatExplained({ message: "A", raw: "" })).toBe("A");
  });
});

// ─── Résumé d'un échec FFmpeg ─────────────────────────────────────────────────

const FFMPEG_STDERR = [
  "ffmpeg version 7.0 Copyright (c) 2000-2024 the FFmpeg developers",
  "  built with gcc 13",
  "  configuration: --enable-nvenc --enable-libx265",
  "Input #0, matroska,webm, from 'film.mkv':",
  "  Stream #0:0: Video: h264",
  "[hevc_nvenc @ 0x5581a2c0] OpenEncodeSessionEx failed: out of memory (10)",
  "frame=   10 fps=0.0 q=0.0 size=       0kB time=00:00:00.40",
  "Error opening output file D:\\out\\film.mkv.",
  "Error opening output files: Invalid argument",
  "Conversion failed!",
].join("\n");

describe("summarizeFfmpegError", () => {
  it("garde la dernière ligne d'erreur et ignore bannière, progression et « Conversion failed »", () => {
    expect(summarizeFfmpegError(FFMPEG_STDERR)).toBe("Error opening output files: Invalid argument");
  });
  it("retire les adresses mémoire « @ 0x… »", () => {
    const out = summarizeFfmpegError("[libx265 @ 0x55aa11] Unable to open codec");
    expect(out).toBe("[libx265] Unable to open codec");
  });
  it("sans ligne d'erreur reconnaissable, prend la dernière ligne utile", () => {
    expect(summarizeFfmpegError("Input #0, x\nquelque chose d'étrange")).toBe("quelque chose d'étrange");
  });
  it("gère les retours chariot (progression FFmpeg) comme des sauts de ligne", () => {
    expect(summarizeFfmpegError("frame=  1 fps=0\rframe=  2 fps=0\rCannot allocate memory")).toBe(
      "Cannot allocate memory",
    );
  });
  it("tronque les lignes trop longues", () => {
    const out = summarizeFfmpegError(`Error ${"x".repeat(500)}`, 50);
    expect(out.length).toBeLessThanOrEqual(51);
    expect(out.endsWith("…")).toBe(true);
  });
  it("renvoie une chaîne vide s'il n'y a que du bruit ou rien", () => {
    expect(summarizeFfmpegError("")).toBe("");
    expect(summarizeFfmpegError("frame=  1 fps=0\nConversion failed!")).toBe("");
  });
});

describe("summarizeFailure", () => {
  it("cause connue : message clair en court, ligne FFmpeg et action dans le détail", () => {
    const r = summarizeFailure("[aac @ 0x1] Error: No space left on device");
    expect(r.short).toMatch(/Espace disque/);
    expect(r.detail).toContain("No space left on device");
    expect(r.detail).toContain("→");
  });
  it("cause inconnue : affiche la ligne FFmpeg telle quelle", () => {
    const r = summarizeFailure(FFMPEG_STDERR);
    expect(r.short).toBe("Error opening output files: Invalid argument");
    expect(r.detail).toBe("FFmpeg : Error opening output files: Invalid argument");
  });
  it("message absent ou vide : libellé générique renvoyant aux logs", () => {
    for (const raw of [undefined, null, "", "   "]) {
      const r = summarizeFailure(raw);
      expect(r.short).toBe("Échec de l'encodage");
      expect(r.detail).toMatch(/logs/);
    }
  });
});
