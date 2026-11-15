import { describe, it, expect } from "vitest";
import { overlayPreset, resolveFilePreset, type EncodeSettings } from "../encoding/filePreset";
import type { EncodePreset } from "../types";

const base: EncodeSettings = {
  crf: 28, preset: "p5", videoMode: "encode", videoCodec: "hevc",
  audioCodecRules: { aac: { action: "copy", targetCodec: "aac" } },
  audioBitrate: 192, spatialAq: false, temporalAq: false, aqStrength: 8,
  multipass: "disabled", preserveDv: false, container: "mkv", defaultSubLang: "fre",
  defaultAudioRules: { enabled: false, rules: [], ifNone: "first" } as unknown as EncodeSettings["defaultAudioRules"],
  titleMode: "keep", encoderTag: "ffmpeg", trackTitleMode: "keep", chaptersMode: "keep",
  metadataMode: "keep", attachmentsMode: "remove",
};

const archive: EncodePreset = {
  id: "archive", label: "Archive", crf: 20, preset: "p7", videoMode: "encode",
  audioCodecRules: { eac3: { action: "reencode", targetCodec: "opus" } },
  audioBitrate: 320, spatialAq: true, temporalAq: true, aqStrength: 10, multipass: "fullres",
};

describe("overlayPreset — métadonnées de sortie", () => {
  it("préréglage avec métadonnées : elles remplacent les réglages globaux", () => {
    const r = overlayPreset(base, { ...archive, titleMode: "clear", encoderTag: "rencodex" });
    expect(r).toMatchObject({ titleMode: "clear", encoderTag: "rencodex" });
  });

});



describe("overlayPreset", () => {
  it("overlayPreset", () => {
    // sans préréglage : renvoie les réglages globaux inchangés
    {
      expect(overlayPreset(base, null)).toBe(base);
      expect(overlayPreset(base, undefined)).toBe(base);
    }
    // le préréglage remplace les réglages vidéo et audio
    {
      const r = overlayPreset(base, archive);
      expect(r).toMatchObject({
        crf: 20, preset: "p7", videoMode: "encode", audioBitrate: 320,
        spatialAq: true, temporalAq: true, aqStrength: 10, multipass: "fullres",
      });
      expect(r.audioCodecRules).toEqual(archive.audioCodecRules);
    }
    // champs optionnels absents : conserve le conteneur et la piste par défaut globaux
    {
      const r = overlayPreset({ ...base, container: "mp4", defaultSubLang: "eng" }, archive);
      expect(r.container).toBe("mp4");
      expect(r.defaultSubLang).toBe("eng");
      expect(r.defaultAudioRules).toBe(base.defaultAudioRules);
    }
    // champs optionnels présents : le préréglage gagne
    {
      const r = overlayPreset(base, { ...archive, container: "mp4", defaultSubLang: "__none__" });
      expect(r.container).toBe("mp4");
      expect(r.defaultSubLang).toBe("__none__");
    }
    // ne modifie ni les réglages globaux ni le préréglage (copies)
    {
      const before = JSON.stringify(base);
      const r = overlayPreset(base, archive);
      r.audioCodecRules.extra = { action: "copy", targetCodec: "aac" };
      expect(JSON.stringify(base)).toBe(before);
      expect(archive.audioCodecRules.extra).toBeUndefined();
    }
  });

});

describe("resolveFilePreset", () => {
  const list = [archive];
  it("resolveFilePreset", () => {
    // id vide : réglages globaux
    {
      expect(resolveFilePreset(null, list)).toEqual({ kind: "global" });
      expect(resolveFilePreset(undefined, list)).toEqual({ kind: "global" });
      expect(resolveFilePreset("", list)).toEqual({ kind: "global" });
    }
    // id inconnu (supprimé) : état « missing »
    {
      expect(resolveFilePreset("disparu", list)).toEqual({ kind: "missing", id: "disparu" });
    }
  });
});



describe("overlayPreset — Dolby Vision", () => {
  it("préréglage avec preserveDv : prime sur le réglage global", () => {
    expect(overlayPreset({ ...base, preserveDv: false }, { ...archive, preserveDv: true }).preserveDv).toBe(true);
    expect(overlayPreset({ ...base, preserveDv: true }, { ...archive, preserveDv: false }).preserveDv).toBe(false);
  });
});