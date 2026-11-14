import { describe, expect, it } from "vitest";
import { crfBandIndex, crfBandLabel, crfScale, H264_CRF_OFFSET } from "../encoding/crfScale";
import { crfBand } from "../encoding/presetCompare";

describe("échelle CRF par codec", () => {
  it("échelle CRF par codec", () => {
    // HEVC : 18–35, tranches d'origine
    {
      expect(crfScale("hevc")).toMatchObject({ min: 18, max: 35 });
      expect(crfBandLabel(18, "hevc")).toBe("Archivage");
      expect(crfBandLabel(22, "hevc")).toBe("Home cinéma");
      expect(crfBandLabel(30, "hevc")).toBe("Compact");
    }
    // codec absent = HEVC
    {
      expect(crfScale(undefined)).toBe(crfScale("hevc"));
    }
    // H.264 : tranches décalées de 3 points, borne basse abaissée
    {
      expect(crfScale("h264").min).toBe(18 - H264_CRF_OFFSET);
      expect(crfBandLabel(15, "h264")).toBe("Archivage");
      expect(crfBandLabel(19, "h264")).toBe("Home cinéma");
      expect(crfBandLabel(22, "h264")).toBe("Général");
      expect(crfBandLabel(27, "h264")).toBe("Compact");
    }
    // à valeur égale, le H.264 est moins bien classé que le HEVC
    {
      expect(crfBandIndex(22, "h264")).toBeGreaterThan(crfBandIndex(22, "hevc"));
    }
    // valeur hors échelle : tranche la plus proche
    {
      expect(crfBandIndex(10, "hevc")).toBe(0);
      expect(crfBandIndex(40, "hevc")).toBe(4);
    }
    // crfBand garde ses libellés extrêmes
    {
      expect(crfBand(10)).toBe("Quasi sans perte");
      expect(crfBand(40)).toBe("Très compact");
      expect(crfBand(16, "h264")).toBe("Archivage");
      expect(crfBand(16, "hevc")).toBe("Quasi sans perte");
    }
  });
});
