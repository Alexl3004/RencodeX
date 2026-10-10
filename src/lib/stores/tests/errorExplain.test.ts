import { describe, it, expect } from "vitest";
import {
  explainError, errorText, formatExplained,
  summarizeFfmpegError, summarizeFailure, formatFailureLog,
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

describe("explainError — formulations FFmpeg courantes", () => {
  it("mémoire insuffisante", () => {
    expect(explainError("[libx265 @ 0x1] Cannot allocate memory").message).toMatch(/Mémoire/);
    expect(explainError("av_frame_get_buffer failed: Cannot allocate memory").hint).toBeTruthy();
  });
  it("une erreur mémoire d'un encodeur GPU reste classée comme erreur GPU", () => {
    expect(explainError("[hevc_nvenc @ 0x1] OpenEncodeSessionEx failed: out of memory (10)").message).toMatch(/GPU/);
  });
  it("option FFmpeg non reconnue", () => {
    expect(explainError("Unrecognized option 'spatial-aq'.").message).toMatch(/option FFmpeg/i);
    expect(explainError("Error setting option crf to value abc.").message).toMatch(/option FFmpeg/i);
  });
  it("« Invalid argument » sur la sortie", () => {
    const m = explainError("Error opening output files: Invalid argument");
    expect(m.message).toMatch(/sortie/);
    expect(m.hint).toBeTruthy();
    expect(explainError("Could not write header for output file #0 (incorrect codec parameters ?): Invalid argument").message).toMatch(/sortie/);
  });
  it("« Invalid argument » côté entrée n'est pas présenté comme un problème de sortie", () => {
    expect(explainError("Error opening input files: Invalid argument").message).not.toMatch(/sortie/);
  });
  it("sous-titres incompatibles avec le conteneur (et non « codec indisponible »)", () => {
    for (const line of [
      "Could not find tag for codec subrip in stream #2, codec not currently supported in container",
      "Subtitle encoding currently only possible from text to text or bitmap to bitmap",
      "[mp4 @ 0x1] hdmv_pgs_subtitle codec not supported",
    ]) {
      expect(explainError(line).message).toMatch(/sous-titres.*conteneur/i);
    }
  });
  it("un codec non-sous-titre « not currently supported in container » reste un codec indisponible", () => {
    expect(explainError("Could not find tag for codec truehd in stream #1, codec not currently supported in container").message)
      .toMatch(/codec/i);
  });
  it("les règles existantes ne sont pas masquées", () => {
    expect(explainError("Stream map 'x' matches no streams: no subtitle stream").message).toMatch(/piste/i);
    expect(explainError("No such file or directory").message).toMatch(/introuvable/);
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
  it("« Invalid argument » sur la sortie : message clair, ligne FFmpeg conservée dans le détail", () => {
    const r = summarizeFailure(FFMPEG_STDERR);
    expect(r.short).toMatch(/sortie/);
    expect(r.detail).toContain("FFmpeg : Error opening output files: Invalid argument");
    expect(r.detail).toContain("→");
  });
  it("cause inconnue : affiche la ligne FFmpeg telle quelle", () => {
    const r = summarizeFailure("Input #0, x\nQuelque chose d'imprévu a échoué");
    expect(r.short).toBe("Quelque chose d'imprévu a échoué");
    expect(r.detail).toBe("FFmpeg : Quelque chose d'imprévu a échoué");
  });
  it("message absent ou vide : libellé générique renvoyant aux logs", () => {
    for (const raw of [undefined, null, "", "   "]) {
      const r = summarizeFailure(raw);
      expect(r.short).toBe("Échec de l'encodage");
      expect(r.detail).toMatch(/logs/);
    }
  });
});

describe("formatFailureLog", () => {
  const BANNER = [
    "ffmpeg version 7.0 Copyright (c) 2000-2024 the FFmpeg developers",
    "  built with gcc 13",
    "  configuration: --enable-nvenc",
    "film.mkv: No such file or directory",
    "Error opening input files: No such file or directory",
  ].join("\n");

  it("une seule ligne de résumé, sans la bannière FFmpeg", () => {
    const r = formatFailureLog("film.mkv", BANNER);
    expect(r.msg).toBe("✗ film.mkv — échec : Error opening input files: No such file or directory");
    expect(r.msg).not.toContain("\n");
    expect(r.msg).not.toContain("ffmpeg version");
  });
  it("garde le stderr complet à part (retours chariot normalisés)", () => {
    const r = formatFailureLog("a", "frame=  1\rframe=  2\rCannot allocate memory");
    expect(r.detail).toBe("frame=  1\nframe=  2\nCannot allocate memory");
    expect(r.msg).toBe("✗ a — échec : Cannot allocate memory");
  });
  it("sans message capturé : « échec » seul et pas de détail", () => {
    for (const raw of [undefined, null, "", "  \n "]) {
      const r = formatFailureLog("a", raw);
      expect(r.msg).toBe("✗ a — échec");
      expect(r.detail).toBeUndefined();
    }
  });
});