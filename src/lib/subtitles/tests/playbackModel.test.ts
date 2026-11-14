import { describe, it, expect } from "vitest";
import {
  decidePlayback, extractTimeToRealTime, realTimeToExtractTime, nearestExtract, startTimeMs, canPlayFromType,
  type PlaybackProbe, type ExtractMap,
} from "../playbackModel";

const probe = (o: Partial<PlaybackProbe> = {}): PlaybackProbe => ({
  video_codec: "h264", audio_codecs: ["aac"], container: "matroska,webm", duration: 1440, start_time: 0, has_audio: true,
  audio_tracks: [{ index: 0, codec: "aac", language: "jpn", channels: 2, bits: null }], ...o,
});
const yes = () => true;
const no = () => false;

describe("decidePlayback", () => {
  it("decidePlayback", () => {
    // H.264 + AAC et canPlay → direct
    { expect(decidePlayback(probe(), yes)).toBe("direct"); }
    // H.264 + AAC mais canPlay refuse → proxy
    { expect(decidePlayback(probe(), no)).toBe("proxy"); }
    // HEVC sans support système → proxy ; avec support → direct
    {
      const hevc = probe({ video_codec: "hevc" });
      expect(decidePlayback(hevc, (m) => !m.includes("hvc1"))).toBe("proxy");
      expect(decidePlayback(hevc, yes)).toBe("direct");
    }
    // AC3 / DTS / TrueHD → toujours proxy, même si canPlay dit oui
    {
      for (const c of ["ac3", "eac3", "dts", "truehd"]) {
        expect(decidePlayback(probe({ audio_codecs: [c] }), yes)).toBe("proxy");
      }
    }
    // une seule piste audio non lisible suffit à imposer le proxy
    {
      expect(decidePlayback(probe({ audio_codecs: ["aac", "ac3"] }), yes)).toBe("proxy");
    }
    // FLAC 24 bits → proxy, FLAC 16 bits → direct
    {
      const flac = (bits: number) => probe({ audio_codecs: ["flac"], audio_tracks: [{ index: 0, codec: "flac", language: "und", channels: 2, bits }] });
      expect(decidePlayback(flac(24), yes)).toBe("proxy");
      expect(decidePlayback(flac(16), yes)).toBe("direct");
    }
    // vidéo requise : sans piste vidéo → proxy ; AAC seul avec vidéo → direct
    {
      expect(decidePlayback(probe({ video_codec: "" }), yes)).toBe("proxy");
      expect(decidePlayback(probe({ audio_codecs: ["aac"] }), yes)).toBe("direct");
    }
    // fichier sans audio → direct si la vidéo passe
    { expect(decidePlayback(probe({ audio_codecs: [], has_audio: false, audio_tracks: [] }), yes)).toBe("direct"); }
    // conteneur inconnu (avi) → proxy
    { expect(decidePlayback(probe({ container: "avi" }), yes)).toBe("proxy"); }
    // VP9 + Opus en matroska/webm → MIME video/webm
    {
      const seen: string[] = [];
      decidePlayback(probe({ video_codec: "vp9", audio_codecs: ["opus"] }), (m) => (seen.push(m), true));
      expect(seen[0]).toMatch(/^video\/webm/);
    }
    // canPlayFromType : probably et maybe passent, chaîne vide non
    {
      expect(canPlayFromType("probably")).toBe(true);
      expect(canPlayFromType("maybe")).toBe(true);
      expect(canPlayFromType("")).toBe(false);
    }
  });
});

const ex = [
  { index: 0, t_start_ms: 0, duration_ms: 150_000 },
  { index: 1, t_start_ms: 645_000, duration_ms: 150_000 },
  { index: 2, t_start_ms: 1_290_000, duration_ms: 150_000 },
];
const map0: ExtractMap = { extracts: ex, startTimeMs: 0 };
const map05: ExtractMap = { extracts: ex, startTimeMs: 500 };

describe("cartographie des temps", () => {
  it("cartographie des temps", () => {
    // start_time = 0 : T_start + position
    {
      expect(extractTimeToRealTime(map0, 1, 12_345)).toBe(657_345);
      expect(realTimeToExtractTime(map0, 657_345)).toEqual({ extractIndex: 1, extractPositionMs: 12_345 });
    }
    // start_time = 0,5 s : le temps réel est décalé de 500 ms (test obligatoire)
    {
      expect(startTimeMs({ start_time: 0.5 })).toBe(500);
      expect(extractTimeToRealTime(map05, 1, 12_345)).toBe(657_845);
      expect(realTimeToExtractTime(map05, 657_845)).toEqual({ extractIndex: 1, extractPositionMs: 12_345 });
      // Sans la correction, la lecture serait fausse de 500 ms.
      expect(extractTimeToRealTime(map05, 1, 0) - extractTimeToRealTime(map0, 1, 0)).toBe(500);
    }
    // bornes : début inclus, fin exclue
    {
      expect(realTimeToExtractTime(map0, 0)).toEqual({ extractIndex: 0, extractPositionMs: 0 });
      expect(realTimeToExtractTime(map0, 149_999)?.extractIndex).toBe(0);
      expect(realTimeToExtractTime(map0, 150_000)).toBeNull();
      expect(realTimeToExtractTime(map05, 499)).toBeNull();
      expect(realTimeToExtractTime(map05, 500)).toEqual({ extractIndex: 0, extractPositionMs: 0 });
    }
    // temps entre deux extraits : null, puis extrait le plus proche
    {
      expect(realTimeToExtractTime(map0, 300_000)).toBeNull();
      expect(nearestExtract(map0, 300_000)).toEqual({ extractIndex: 0, extractPositionMs: 149_999 });
      expect(nearestExtract(map0, 600_000)).toEqual({ extractIndex: 1, extractPositionMs: 0 });
      expect(nearestExtract(map0, 9_000_000)?.extractIndex).toBe(2);
    }
    // extrait inconnu → NaN, aucune carte → null
    {
      expect(extractTimeToRealTime(map0, 9, 0)).toBeNaN();
      expect(nearestExtract({ extracts: [], startTimeMs: 0 }, 5)).toBeNull();
    }
    // la vitesse de lecture n'intervient pas dans la cartographie
    {
      // `playbackRate` ne change pas `mediaTime` : mêmes entrées, mêmes sorties.
      for (const _speed of [0.5, 0.75, 1, 1.25, 1.5, 2]) {
        expect(extractTimeToRealTime(map05, 2, 1000)).toBe(1_291_500);
      }
    }
  });
});
