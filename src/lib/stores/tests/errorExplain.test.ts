import { describe, it, expect } from "vitest";
import { explainError, errorText, summarizeFfmpegError, summarizeFailure } from "../encoding/errorExplain";
import { shortErrorReason } from "../encoding/errorReason";
import { tracksEditable } from "../encoding/fileEvents";
import { classifyResult } from "../encoding/batchSummary";
import type { FileResult } from "../types";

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


describe("sous-titres refusés par le conteneur (ALE-143)", () => {
  it("trouve la cause avant « Terminating thread »", () => {
    const log = [
      "[mp4 @ 0x1] Could not find tag for codec subrip in stream #2, codec not currently supported in container",
      "[out#0/mp4 @ 0x2] Could not write header (incorrect codec parameters ?): Invalid argument",
      "[vf#0:0 @ 0x3] Terminating thread with return code -22 (Invalid argument)",
    ].join("\n");
    expect(summarizeFailure(log).short).toMatch(/format de sous-titres/);
    expect(shortErrorReason(log)).toMatch(/format de sous-titres/);
  });
  it("les pistes restent modifiables après un échec d'encodage, pas après une analyse ratée", () => {
    expect(tracksEditable({ status: "ready" })).toBe(true);
    expect(tracksEditable({ status: "error", error_msg: "x" })).toBe(true);
    expect(tracksEditable({ status: "error" })).toBe(false);
    expect(tracksEditable({ status: "encoding" })).toBe(false);
  });
});

describe("explainError : erreurs NVENC", () => {
  it("reconnaît les causes NVENC précises avant la règle GPU générale", () => {
    expect(explainError("[hevc_nvenc @ 0x1] Cannot load nvcuda.dll").message).toMatch(/Aucun GPU NVIDIA/);
    expect(explainError("[hevc_nvenc @ 0x1] No NVENC capable devices found").message).toMatch(/Aucun GPU NVIDIA/);
    expect(explainError("Driver does not support the required nvenc API version. Required: 12.1").message).toMatch(/pilote NVIDIA est trop ancien/);
    expect(explainError("[hevc_nvenc @ 0x1] Profile main10 not supported").message).toMatch(/HEVC 10 bits/);
  });

  it("une session refusée faute de mémoire vidéo n'est pas « mémoire insuffisante »", () => {
    const x = explainError("[hevc_nvenc @ 0x1] OpenEncodeSessionEx failed: out of memory (10)");
    expect(x.message).toMatch(/refuse d'ouvrir une session/);
    expect(explainError("Cannot allocate memory").message).toBe("Mémoire insuffisante.");
  });

  it("la règle GPU générale ne propose plus un encodage CPU que l'app n'a pas", () => {
    const x = explainError("[hevc_nvenc @ 0x1] InitializeEncoder failed: invalid param (8)");
    expect(x.message).toMatch(/NVENC/);
    expect(x.hint).not.toMatch(/CPU|logiciel/);
    expect(x.hint).toMatch(/Paramètres › FFmpeg/);
  });
});

describe("réglage refusé par la carte graphique", () => {
  // Vraie sortie de FFmpeg sur une GTX 1650 Ti (préréglage « Haute qualité »).
  const REFUSED = [
    "ffmpeg version 7.0.2-full_build-www.gyan.dev Copyright (c) 2000-2024 the FFmpeg developers",
    "[hevc_nvenc @ 00000220ff972000] Temporal AQ not supported",
    "[hevc_nvenc @ 00000220ff972000] No capable devices found",
    "[vost#0:0/hevc_nvenc @ 00000220ffeb2900] Error while opening encoder - maybe incorrect parameters such as bit_rate, rate, width or height.",
    "[vost#0:0/hevc_nvenc @ 00000220ffeb2900] Task finished with error code: -22 (Invalid argument)",
    "Conversion failed!",
  ].join("\n");

  it("nomme l'option en cause au lieu d'accuser le pilote", () => {
    const s = summarizeFailure(REFUSED);
    expect(s.short).toMatch(/AQ temporelle/);
    expect(s.detail).toMatch(/Équilibré/);
    expect(s.detail).not.toMatch(/pilote/);
    expect(summarizeFailure(REFUSED.replaceAll("hevc_nvenc", "h264_nvenc")).short).toMatch(/AQ temporelle/);
  });

  it("autre option refusée : parle du préréglage, pas du pilote", () => {
    const s = summarizeFailure("[hevc_nvenc @ 0x1] No capable devices found\nConversion failed!");
    expect(s.short).toMatch(/préréglage/);
    expect(s.detail).not.toMatch(/pilote/);
  });

  it("la synthèse du lot donne la cause, pas la version de FFmpeg", () => {
    const r = classifyResult({ status: "error", error_msg: REFUSED } as FileResult);
    expect(r.kind).toBe("error");
    expect(r.detail).toMatch(/AQ temporelle/);
  });
});

describe("summarizeFailure : dossier de sortie refusé avant FFmpeg", () => {
  it("message de l'app, sans préfixe « FFmpeg » ni troncature", () => {
    const msg = "Dossier de sortie « Q:/dossier<>inexistant|? » : nom de dossier impossible sous Windows (caractères < > : \" | ? * interdits, nom réservé ou point final)";
    const s = summarizeFailure(msg);
    expect(s.short).toBe("Dossier de sortie inutilisable");
    expect(s.detail.startsWith(msg)).toBe(true);
    expect(s.detail).not.toContain("FFmpeg");
  });
});
