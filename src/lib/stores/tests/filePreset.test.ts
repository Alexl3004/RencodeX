import { describe, it, expect } from "vitest";
import {
  overlayPreset,
  resolveFilePreset,
  presetSummary,
  filePresetCell,
  type EncodeSettings,
} from "../encoding/filePreset";
import type { EncodePreset } from "../types";

const base: EncodeSettings = {
  crf: 28, preset: "p5", videoMode: "encode",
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
  it("préréglage sans métadonnées : conserve le titre et l'encodeur globaux", () => {
    const r = overlayPreset({ ...base, titleMode: "cleaned", encoderTag: "none" }, archive);
    expect(r).toMatchObject({ titleMode: "cleaned", encoderTag: "none" });
  });

  it("préréglage avec métadonnées : elles remplacent les réglages globaux", () => {
    const r = overlayPreset(base, { ...archive, titleMode: "clear", encoderTag: "rencodex" });
    expect(r).toMatchObject({ titleMode: "clear", encoderTag: "rencodex" });
  });

  it("chaque champ se surcharge indépendamment", () => {
    const g = { ...base, titleMode: "cleaned", encoderTag: "none" } as EncodeSettings;
    expect(overlayPreset(g, { ...archive, titleMode: "keep" })).toMatchObject({ titleMode: "keep", encoderTag: "none" });
    expect(overlayPreset(g, { ...archive, encoderTag: "ffmpeg" })).toMatchObject({ titleMode: "cleaned", encoderTag: "ffmpeg" });
  });

  it("ne modifie pas les réglages globaux", () => {
    const g = { ...base };
    overlayPreset(g, { ...archive, titleMode: "clear", encoderTag: "none" });
    expect(g).toMatchObject({ titleMode: "keep", encoderTag: "ffmpeg" });
  });
});

describe("overlayPreset — titres des pistes audio et chapitres", () => {
  it("préréglage sans ces réglages (ancien préréglage) : les réglages globaux s'appliquent", () => {
    const g = { ...base, trackTitleMode: "normalize", chaptersMode: "remove" } as EncodeSettings;
    // Un ancien préréglage « métadonnées » n'embarque que titre + encodeur.
    const legacy: EncodePreset = { ...archive, titleMode: "clear", encoderTag: "none" };
    expect(overlayPreset(g, legacy)).toMatchObject({
      titleMode: "clear", encoderTag: "none", trackTitleMode: "normalize", chaptersMode: "remove",
    });
  });

  it("préréglage qui les embarque : ils remplacent les réglages globaux", () => {
    const r = overlayPreset(base, { ...archive, trackTitleMode: "clear", chaptersMode: "remove" });
    expect(r).toMatchObject({ trackTitleMode: "clear", chaptersMode: "remove" });
  });

  it("chaque champ se surcharge indépendamment", () => {
    const g = { ...base, trackTitleMode: "normalize", chaptersMode: "remove" } as EncodeSettings;
    expect(overlayPreset(g, { ...archive, trackTitleMode: "keep" }))
      .toMatchObject({ trackTitleMode: "keep", chaptersMode: "remove" });
    expect(overlayPreset(g, { ...archive, chaptersMode: "keep" }))
      .toMatchObject({ trackTitleMode: "normalize", chaptersMode: "keep" });
  });

  it("ne modifie pas les réglages globaux", () => {
    const g = { ...base };
    overlayPreset(g, { ...archive, trackTitleMode: "clear", chaptersMode: "remove" });
    expect(g).toMatchObject({ trackTitleMode: "keep", chaptersMode: "keep" });
  });
});

describe("overlayPreset — tags globaux et pièces jointes", () => {
  it("ancien préréglage (sans ces réglages) : les réglages globaux s'appliquent", () => {
    const g = { ...base, metadataMode: "clear", attachmentsMode: "keep" } as EncodeSettings;
    expect(overlayPreset(g, archive)).toMatchObject({ metadataMode: "clear", attachmentsMode: "keep" });
  });

  it("préréglage qui les embarque : ils remplacent les réglages globaux, champ par champ", () => {
    expect(overlayPreset(base, { ...archive, metadataMode: "title_only", attachmentsMode: "keep" }))
      .toMatchObject({ metadataMode: "title_only", attachmentsMode: "keep" });
    const g = { ...base, metadataMode: "clear", attachmentsMode: "keep" } as EncodeSettings;
    expect(overlayPreset(g, { ...archive, attachmentsMode: "remove" }))
      .toMatchObject({ metadataMode: "clear", attachmentsMode: "remove" });
  });

  it("ne modifie pas les réglages globaux", () => {
    const g = { ...base };
    overlayPreset(g, { ...archive, metadataMode: "clear", attachmentsMode: "keep" });
    expect(g).toMatchObject({ metadataMode: "keep", attachmentsMode: "remove" });
  });
});

describe("overlayPreset", () => {
  it("sans préréglage : renvoie les réglages globaux inchangés", () => {
    expect(overlayPreset(base, null)).toBe(base);
    expect(overlayPreset(base, undefined)).toBe(base);
  });

  it("le préréglage remplace les réglages vidéo et audio", () => {
    const r = overlayPreset(base, archive);
    expect(r).toMatchObject({
      crf: 20, preset: "p7", videoMode: "encode", audioBitrate: 320,
      spatialAq: true, temporalAq: true, aqStrength: 10, multipass: "fullres",
    });
    expect(r.audioCodecRules).toEqual(archive.audioCodecRules);
  });

  it("champs optionnels absents : conserve le conteneur et la piste par défaut globaux", () => {
    const r = overlayPreset({ ...base, container: "mp4", defaultSubLang: "eng" }, archive);
    expect(r.container).toBe("mp4");
    expect(r.defaultSubLang).toBe("eng");
    expect(r.defaultAudioRules).toBe(base.defaultAudioRules);
  });

  it("champs optionnels présents : le préréglage gagne", () => {
    const r = overlayPreset(base, { ...archive, container: "mp4", defaultSubLang: "__none__" });
    expect(r.container).toBe("mp4");
    expect(r.defaultSubLang).toBe("__none__");
  });

  it("ne modifie ni les réglages globaux ni le préréglage (copies)", () => {
    const before = JSON.stringify(base);
    const r = overlayPreset(base, archive);
    r.audioCodecRules.extra = { action: "copy", targetCodec: "aac" };
    expect(JSON.stringify(base)).toBe(before);
    expect(archive.audioCodecRules.extra).toBeUndefined();
  });

  it("mode copie : le mode vidéo du préréglage s'applique", () => {
    expect(overlayPreset(base, { ...archive, videoMode: "copy" }).videoMode).toBe("copy");
  });
});

describe("resolveFilePreset", () => {
  const list = [archive];
  it("id vide : réglages globaux", () => {
    expect(resolveFilePreset(null, list)).toEqual({ kind: "global" });
    expect(resolveFilePreset(undefined, list)).toEqual({ kind: "global" });
    expect(resolveFilePreset("", list)).toEqual({ kind: "global" });
  });
  it("id connu : préréglage", () => {
    expect(resolveFilePreset("archive", list)).toEqual({ kind: "preset", preset: archive });
  });
  it("id inconnu (supprimé) : état « missing »", () => {
    expect(resolveFilePreset("disparu", list)).toEqual({ kind: "missing", id: "disparu" });
  });
});

describe("presetSummary / filePresetCell", () => {
  it("résume un préréglage encodé et un préréglage copie", () => {
    expect(presetSummary(archive)).toBe("CRF 20 · P7");
    expect(presetSummary({ ...archive, videoMode: "copy" })).toBe("Copie vidéo");
  });

  it("cellule : préréglage propre, global, manquant", () => {
    const own = filePresetCell({ kind: "preset", preset: archive }, "Équilibré");
    expect(own).toMatchObject({ text: "Archive", own: true, missing: false });
    expect(own.title).toContain("CRF 20 · P7");

    const glob = filePresetCell({ kind: "global" }, "Équilibré");
    expect(glob).toMatchObject({ text: "Équilibré", own: false, missing: false });

    expect(own.icon).toBeNull();
    expect(filePresetCell({ kind: "preset", preset: { ...archive, icon: "gem" } }, "Équilibré").icon).toBe("gem");
    expect(filePresetCell({ kind: "global" }, "Équilibré", "zap").icon).toBe("zap");

    const miss = filePresetCell({ kind: "missing", id: "x" }, "Custom");
    expect(miss).toMatchObject({ text: "Custom", own: false, missing: true });
  });
});


describe("overlayPreset — Dolby Vision", () => {
  it("préréglage sans preserveDv : conserve le réglage global", () => {
    expect(overlayPreset({ ...base, preserveDv: true }, archive).preserveDv).toBe(true);
  });
  it("préréglage avec preserveDv : prime sur le réglage global", () => {
    expect(overlayPreset({ ...base, preserveDv: false }, { ...archive, preserveDv: true }).preserveDv).toBe(true);
    expect(overlayPreset({ ...base, preserveDv: true }, { ...archive, preserveDv: false }).preserveDv).toBe(false);
  });
});