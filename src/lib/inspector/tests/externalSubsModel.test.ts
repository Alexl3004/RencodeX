import { describe, it, expect } from "vitest";
import { externalSubRows, formatOffsetLabel } from "../externalSubsModel";
import type { ExternalSubtitleTrack } from "#lib/stores/types";

const label = (c: string) => ({ fre: "Français", eng: "Anglais" })[c] ?? c;
const sub = (p: Partial<ExternalSubtitleTrack> = {}): ExternalSubtitleTrack => ({ path: "C:\\subs\\ep01.fre.srt", language: "fre", codec: "subrip", ...p });

describe("formatOffsetLabel", () => {
  it("formatOffsetLabel", () => {
    // aucun décalage → null
    {
      expect(formatOffsetLabel(undefined)).toBeNull();
      expect(formatOffsetLabel(0)).toBeNull();
      expect(formatOffsetLabel(NaN)).toBeNull();
    }
    // signe explicite, virgule décimale
    {
      expect(formatOffsetLabel(1500)).toBe("+1,5 s");
      expect(formatOffsetLabel(-200)).toBe("−0,2 s");
      expect(formatOffsetLabel(2000)).toBe("+2 s");
    }
  });
});

describe("externalSubRows", () => {
  it("externalSubRows", () => {
    // aucune piste externe → liste vide
    {
      expect(externalSubRows(undefined, label)).toEqual([]);
      expect(externalSubRows([], label)).toEqual([]);
    }
    // une ligne par sous-titre : nom de fichier, codec, langue, titre, décalage
    {
      const [r] = externalSubRows([sub({ title: "Français", offset_ms: -1500 })], label);
      expect(r).toEqual({ path: "C:\\subs\\ep01.fre.srt", fileName: "ep01.fre.srt", codec: "SRT", lang: "Français", title: "Français", offset: "−1,5 s", isDefault: false, isForced: false });
    }
    // ASS, langue inconnue gardée telle quelle, chemin POSIX
    {
      const [r] = externalSubRows([sub({ path: "/m/a.ass", codec: "ass", language: "xxx" })], label);
      expect(r.codec).toBe("ASS");
      expect(r.lang).toBe("xxx");
      expect(r.fileName).toBe("a.ass");
      expect(r.title).toBe("");
    }
    // langue vide → tiret
    {
      expect(externalSubRows([sub({ language: "" })], label)[0].lang).toBe("—");
    }
  });
});
