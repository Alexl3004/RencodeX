import { describe, it, expect } from "vitest";
import { explainError, errorText, summarizeFfmpegError } from "../encoding/errorExplain";

describe("errorText", () => {
  it("gère string, Error, objet et valeurs vides", () => {
    expect(errorText("  boom ")).toBe("boom");
    expect(errorText(new Error("x"))).toBe("x");
    expect(errorText({ message: "m" })).toBe("m");
    expect(errorText(null)).toBe("");
  });
});

describe("explainError", () => {
  it("explainError", () => {
    // reconnaît l'espace disque, les droits et les fichiers manquants
    {
      expect(explainError("No space left on device").message).toMatch(/Espace disque/);
      expect(explainError("Permission denied (os error 13)").message).toMatch(/Accès refusé/);
      expect(explainError("No such file or directory").message).toMatch(/introuvable/);
    }
    // cause inconnue : garde le texte d'origine sans astuce inventée
    {
      const r = explainError("quelque chose d'étrange");
      expect(r.message).toBe("quelque chose d'étrange");
      expect(r.hint).toBeUndefined();
    }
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
  it("summarizeFfmpegError", () => {
    // garde la dernière ligne d'erreur et ignore bannière, progression et « Conversion failed »
    {
      expect(summarizeFfmpegError(FFMPEG_STDERR)).toBe("Error opening output files: Invalid argument");
    }
    // renvoie une chaîne vide s'il n'y a que du bruit ou rien
    {
      expect(summarizeFfmpegError("")).toBe("");
      expect(summarizeFfmpegError("frame=  1 fps=0\nConversion failed!")).toBe("");
    }
  });
});

