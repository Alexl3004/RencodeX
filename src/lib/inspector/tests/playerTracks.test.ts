import { describe, expect, it } from "vitest";
import { audioOptionsFromStreams, canPlay, keepChoice, playerTimecode, subtitleOptions } from "../playerTracks";
import type { StreamInfo } from "#lib/stores/types";

const lang = (c: string) => ({ eng: "Anglais", fre: "Français" })[c] ?? c;
const s = (index: number, codec_type: string, codec_name: string, language: string, extra: Partial<StreamInfo> = {}): StreamInfo =>
  ({ index, codec_type, codec_name, language, ...extra });

describe("pistes du lecteur", () => {
  it("audio par rang, sous-titres internes et externes, choix conservé ou remplacé", () => {
    const streams = [
      s(0, "video", "hevc", "und"),
      s(1, "audio", "eac3", "eng", { channels: 6 }),
      s(2, "audio", "eac3", "eng", { channels: 6 }),
      s(3, "audio", "aac", "fre", { channels: 2, title: "VFF" }),
      s(4, "subtitle", "subrip", "fre"),
      s(5, "subtitle", "hdmv_pgs_subtitle", "eng"),
    ];
    const audio = audioOptionsFromStreams(streams, lang);
    expect(audio.map((o) => o.value)).toEqual([0, 1, 2]);
    expect(audio.map((o) => o.label)).toEqual(["Anglais · EAC3 5.1 · piste 1", "Anglais · EAC3 5.1 · piste 2", "Français · VFF · AAC 2.0"]);

    const subs = subtitleOptions(streams, [{ path: "C:\\x\\film.fr.srt", language: "fre", codec: "subrip" }], lang);
    expect(subs.map((o) => o.value)).toEqual(["none", "int:0", "int:1", "ext:C:\\x\\film.fr.srt"]);
    expect(subs[2].disabled).toBe(true);
    expect(subs[3].label).toBe("Français · film.fr.srt · externe");

    expect(keepChoice("int:0", subs, "none")).toBe("int:0");
    expect(keepChoice("int:1", subs, "none")).toBe("none");
    expect(keepChoice("ext:C:\\retiré.srt", subs, "none")).toBe("none");
    expect(keepChoice(5, audio, 0)).toBe(0);
  });

  it("fichier lisible et timecode", () => {
    expect(canPlay({ status: "pending", duration_secs: 10 })).toBe(false);
    expect(canPlay({ status: "error", duration_secs: 10 })).toBe(false);
    expect(canPlay({ status: "ready", duration_secs: 10 })).toBe(true);
    expect(canPlay(null)).toBe(false);
    expect(playerTimecode(62_500)).toBe("1:02");
    expect(playerTimecode(3_909_000)).toBe("1:05:09");
  });
});
