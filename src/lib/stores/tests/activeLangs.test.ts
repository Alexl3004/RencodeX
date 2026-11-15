import { describe, it, expect } from "vitest";
import { activeLangs } from "../../fileTable/langs";
import type { AppFile, FileTrackEdits, StreamInfo } from "../types";

const streams = [
  { index: 1, codec_type: "audio", codec_name: "flac", language: "jpn" },
  { index: 2, codec_type: "audio", codec_name: "ac3", language: "fre" },
  { index: 3, codec_type: "subtitle", codec_name: "ass", language: "eng" },
] as StreamInfo[];
const file = { streams, external_subs: [{ path: "x.srt", language: "ita", codec: "srt" }] } as unknown as AppFile;
const edits = (e: FileTrackEdits["edits"]): FileTrackEdits => ({ edits: e, audio_order: [], sub_order: [] });

describe("activeLangs", () => {
  it("activeLangs", () => {
    // suit la sélection de langues
    {
      expect([...activeLangs(file, "audio", new Set(["fre"]), undefined)]).toEqual(["fre"]);
    }
    // une piste décochée à la main grise sa langue
    {
      const e = edits({ "2": { included: false } });
      // fre est sélectionnée mais sa seule piste est décochée ; jpn aussi absente → repli inactif car décision manuelle
      expect([...activeLangs(file, "audio", new Set(["fre"]), undefined, e)]).toEqual([]);
    }
    // une piste cochée à la main allume sa langue
    {
      const e = edits({ "1": { included: true } });
      expect([...activeLangs(file, "audio", new Set(["fre"]), undefined, e)].sort()).toEqual(["fre", "jpn"]);
    }
    // audio : aucune langue ne correspond et rien décidé → repli, tout est actif
    {
      expect([...activeLangs(file, "audio", new Set(["eng"]), undefined)].sort()).toEqual(["fre", "jpn"]);
    }
    // sous-titres : les externes sont toujours actifs
    {
      expect([...activeLangs(file, "subtitle", new Set(), undefined)]).toEqual(["ita"]);
      const e = edits({ "3": { included: true } });
      expect([...activeLangs(file, "subtitle", new Set(), undefined, e)].sort()).toEqual(["eng", "ita"]);
    }
  });
});
