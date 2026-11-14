import { describe, it, expect } from "vitest";
import { streamsWithRegions } from "../encoding/jobBuilder";
import type { StreamInfo } from "../types";

const st = (index: number, codec_type: string, extra: Partial<StreamInfo> = {}): StreamInfo => ({
  index, codec_type, codec_name: "aac", language: "fre", ...extra,
});

describe("streamsWithRegions (régions corrigées envoyées au backend)", () => {
  const streams = [st(0, "video"), st(1, "audio", { region: "FR" }), st(2, "audio"), st(3, "subtitle", { region: "CA" })];

  it("streamsWithRegions (régions corrigées envoyées au backend)", () => {
    // sans correction : mêmes flux
    {
      expect(streamsWithRegions(streams, undefined)).toBe(streams);
      expect(streamsWithRegions(streams, {})).toBe(streams);
    }
    // la correction remplace ou efface la région des pistes audio et sous-titres, jamais de la vidéo
    {
      const out = streamsWithRegions(streams, { "0": "FR", "1": "", "2": "ca", "3": "FR" });
      expect(out[0].region).toBeUndefined(); // vidéo : jamais corrigée
      expect(out[1].region).toBeUndefined();
      expect("region" in out[1]).toBe(false);
      expect(out[2].region).toBe("CA");
      expect(out[3].region).toBe("FR"); // sous-titre corrigé
      expect(streams[2].region).toBeUndefined(); // source intacte
    }
  });
});
