import { describe, expect, it } from "vitest";
import { channelsText, NO_VALUE, pisteExtraCells, pisteExtrasOf } from "#lib/inspector/pisteColumns";
import { st } from "./tracksFixtures";

describe("pisteColumns", () => {
  it("pisteColumns", () => {
    // audio : canaux, débit, fréquence et profil
    {
      const s = st(1, "audio", "aac", "fre", { channels: 6 });
      expect(pisteExtraCells(s, { index: 1, bit_rate: 640_000, sample_rate: 48_000, profile: "LC" })).toEqual({
        channels: "5.1",
        bitrate: "640 kb/s",
        detail: "48 kHz · LC",
      });
    }
    // vidéo : résolution, débit, profondeur et profil
    {
      const s = st(0, "video", "hevc", "und", { width: 1920, height: 1080 });
      expect(pisteExtraCells(s, { index: 0, bit_rate: 4_200_000, bit_depth: 10, profile: "Main 10" })).toEqual({
        channels: "1080p",
        bitrate: "4,2 Mb/s",
        detail: "10 bits · Main 10",
      });
    }
    // sous-titres et informations absentes : « — » partout
    {
      expect(pisteExtraCells(st(3, "subtitle", "subrip", "fre"))).toEqual({ channels: NO_VALUE, bitrate: NO_VALUE, detail: NO_VALUE });
      expect(pisteExtraCells(st(1, "audio", "ac3", "jpn"))).toEqual({ channels: NO_VALUE, bitrate: NO_VALUE, detail: NO_VALUE });
    }
    // canaux : repli sur l'extra, puis « N ch » hors disposition usuelle
    {
      expect(channelsText({ codec_type: "audio" }, { index: 1, channels: 2 })).toBe("2.0");
      expect(channelsText({ codec_type: "audio", channels: 12 })).toBe("12 ch");
      expect(channelsText({ codec_type: "video", width: 1920 })).toBe("1080p");
      expect(channelsText({ codec_type: "video" })).toBe(NO_VALUE);
      expect(channelsText({ codec_type: "subtitle" })).toBe(NO_VALUE);
    }
    // pisteExtrasOf : une entrée par flux, extras absents tolérés
    {
      const streams = [st(0, "video", "hevc", "und", { width: 1280, height: 720 }), st(1, "audio", "aac", "fre", { channels: 2 })];
      const map = pisteExtrasOf(streams, [{ index: 1, bit_rate: 128_000 }]);
      expect([...map.keys()]).toEqual([0, 1]);
      expect(map.get(0)?.bitrate).toBe(NO_VALUE);
      expect(map.get(1)).toMatchObject({ channels: "2.0", bitrate: "128 kb/s" });
      expect(pisteExtrasOf(streams, undefined).size).toBe(2);
    }
  });
});

describe("débit quasi nul", () => {
  it("un débit < 0,5 kb/s (sous-titres texte) n'affiche pas « 0 kb/s »", () => {
    expect(pisteExtraCells({ codec_type: "subtitle", index: 3 } as never, { index: 3, bit_rate: 300 } as never).bitrate).toBe("—");
  });
});
