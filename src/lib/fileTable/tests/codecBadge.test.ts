import { describe, it, expect } from "vitest";
import { getCodecBadge } from "../statusView";
import type { AppFile } from "$lib/stores/types";

const file = (o: Partial<AppFile> = {}) => ({ status: "ready", ...o }) as AppFile;
const h264 = { videoMode: "encode", videoCodec: "h264" };

describe("getCodecBadge", () => {
  it("badge H.264 sur un fichier prêt réencodé en H.264, sans avertissement HDR pour une source SDR", () => {
    const b = getCodecBadge(file(), h264);
    expect(b?.label).toBe("H.264");
    expect(b?.hdrWarn).toBeNull();
  });

  it("aucun badge en HEVC (défaut) ni en mode copie", () => {
    expect(getCodecBadge(file(), { videoMode: "encode", videoCodec: "hevc" })).toBeNull();
    expect(getCodecBadge(file(), { videoMode: "copy", videoCodec: "h264" })).toBeNull();
  });

  it("aucun badge hors prêt / en file (terminé, erreur, analyse, en cours…)", () => {
    for (const status of ["done", "error", "analysing", "encoding", "cancelled", "skipped"] as const) {
      expect(getCodecBadge(file({ status }), h264)).toBeNull();
    }
    expect(getCodecBadge(file({ status: "queued" }), h264)?.label).toBe("H.264");
  });

  it("avertit « HDR perdu » pour une source HDR / Dolby Vision (tag ou fonction de transfert PQ / HLG)", () => {
    expect(getCodecBadge(file({ hdr_format: "HDR10" }), h264)?.hdrWarn?.label).toBe("HDR perdu");
    expect(getCodecBadge(file({ color_transfer: "smpte2084" }), h264)?.hdrWarn).not.toBeNull();
    expect(getCodecBadge(file({ color_transfer: "arib-std-b67" }), h264)?.hdrWarn).not.toBeNull();
    expect(getCodecBadge(file({ color_transfer: "bt709" }), h264)?.hdrWarn).toBeNull();
  });

  it("source HDR en HEVC ou en copie : ni badge ni avertissement", () => {
    expect(getCodecBadge(file({ hdr_format: "HDR10" }), { videoMode: "encode", videoCodec: "hevc" })).toBeNull();
    expect(getCodecBadge(file({ hdr_format: "HDR10" }), { videoMode: "copy", videoCodec: "h264" })).toBeNull();
  });
});
