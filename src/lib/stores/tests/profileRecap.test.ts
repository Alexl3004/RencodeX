import { describe, it, expect } from "vitest";
import { profileRecap, profileRecapLine } from "../encoding/profileRecap";
import type { EncodeSettings } from "../encoding/filePreset";

const base = {
  crf: 23, preset: "p5", videoMode: "encode",
  audioCodecRules: { __default__: { action: "reencode", targetCodec: "aac" } },
  audioBitrate: 192, spatialAq: true, temporalAq: false, aqStrength: 8, multipass: "qres",
  preserveDv: true, container: "mkv", trackTitleMode: "keep",
} as unknown as EncodeSettings;

describe("profileRecap", () => {
  it("profileRecap", () => {
    // encodage : vidéo, vitesse, AQ, multipass, DV, audio, conteneur, titres
    {
      const r = Object.fromEntries(profileRecap(base).map((i) => [i.label, i.value]));
      expect(r["Vidéo"]).toContain("CQ 23");
      expect(r["Vitesse"]).toContain("P5");
      expect(r["Quantification"]).toBe("Adaptative spatiale, force 8");
      expect(r["Passes"]).toBe("Deux, la première au quart de la résolution");
      expect(r["Dolby Vision"]).toBe("Préservé");
      expect(r["Audio"]).toBe("AAC 192k");
      expect(r["Conteneur"]).toBe("MKV");
      expect(r["Titres des pistes"]).toBe("Conservés");
    }
    // copie vidéo : pas de réglages d'encodage
    {
      const labels = profileRecap({ ...base, videoMode: "copy" } as EncodeSettings).map((i) => i.label);
      expect(labels).toEqual(["Vidéo", "Audio", "Conteneur", "Titres des pistes"]);
    }
  });
});

describe("profileRecapLine", () => {
  it("profileRecapLine", () => {
    // encodage : une seule ligne compacte
    {
      expect(profileRecapLine(base)).toBe("CQ 23 · P5 · AQ spatiale · ¼ résolution · DV · AAC 192k · MKV");
    }
    // copie vidéo
    {
      expect(profileRecapLine({ ...base, videoMode: "copy" } as EncodeSettings)).toBe("Copie vidéo · AAC 192k · MKV");
    }
  });
});
