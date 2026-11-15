import { describe, expect, it } from "vitest";
import { delaysSummary, shortDelay, syncEntries, syncUnavailableReason } from "../syncEntries";
import type { AppFile, FileTrackEdits } from "#lib/stores/types";

const LANG: Record<string, string> = { eng: "Anglais", fre: "Français" };
const lang = (c: string) => LANG[c] ?? c;

const file = {
  path: "C:/v/film.mkv",
  streams: [
    { index: 0, codec_type: "video", codec_name: "h264", language: "" },
    { index: 1, codec_type: "audio", codec_name: "eac3", language: "eng", title: "Atmos" },
    { index: 2, codec_type: "audio", codec_name: "aac", language: "fre" },
    { index: 3, codec_type: "subtitle", codec_name: "subrip", language: "fre" },
  ],
  external_subs: [{ path: "C:/v/film.en.srt", language: "eng", codec: "subrip", offset_ms: -1500 }],
} as unknown as Pick<AppFile, "path" | "streams" | "external_subs">;

const edits: FileTrackEdits = { edits: { "2": { audio_delay_ms: 120 }, "3": { sub_delay_ms: 0 } }, audio_order: [], sub_order: [] } as FileTrackEdits;

describe("syncEntries", () => {
  it("syncEntries", () => {
    // liste l'audio, les sous-titres internes puis externes, avec leur décalage
    {
      const e = syncEntries(file, edits, lang);
      expect(e.map((x) => x.label)).toEqual([
        "Audio 1 · Anglais · E-AC3 · Atmos",
        "Audio 2 · Français · AAC",
        "Sous-titre 1 · Français · SRT",
        "Externe · Anglais · film.en.srt",
      ]);
      expect(e.map((x) => x.delayMs)).toEqual([0, 120, 0, -1500]);
      expect(e[1].request).toEqual({ kind: "audio", path: file.path, streamIndex: 2 });
      expect(e[3].request).toEqual({ kind: "external", path: file.path, externalPath: "C:/v/film.en.srt" });
    }
    // résume les décalages en cours
    {
      expect(delaysSummary(syncEntries(file, edits, lang))).toBe("Audio 2 +120 ms · Externe −1,5 s");
      expect(delaysSummary(syncEntries(file, undefined, lang).slice(0, 3))).toBe("");
    }
    // formate un décalage court
    {
      expect(shortDelay(80)).toBe("+80 ms");
      expect(shortDelay(-2000)).toBe("−2 s");
      expect(shortDelay(1250)).toBe("+1,3 s");
    }
    // n'autorise le calage que pour un fichier prêt ayant des pistes
    {
      const e = syncEntries(file, edits, lang);
      expect(syncUnavailableReason({ status: "ready" }, e)).toBeNull();
      expect(syncUnavailableReason({ status: "analysing" }, e)).toMatch(/analyse/);
      expect(syncUnavailableReason({ status: "done" }, e)).toMatch(/lecture seule/);
      expect(syncUnavailableReason({ status: "ready" }, [])).toMatch(/Aucune piste/);
    }
  });
});
