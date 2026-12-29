import { describe, expect, it } from "vitest";
import { clock, rowOf, stepRow, studioRows, trackOptions } from "../studioRows";
import type { SubtitleCue } from "#lib/subtitles/subtitleModel";
import type { SyncEntry } from "#lib/inspector/syncEntries";

const cue = (startMs: number, text: string): SubtitleCue => ({ index: 1, startMs, endMs: startMs + 1000, text }) as SubtitleCue;
const cues = [cue(1000, "Bonjour"), cue(90_000, "♪ Générique ♪"), cue(95_000, "Un été")];
const chapters = [{ startMs: 0, endMs: 90_000, title: "Prologue" }, { startMs: 90_000, endMs: 200_000, title: "Été" }];
const cuts = [{ startMs: 90_000, endMs: 94_000 }];

describe("liste unique du Studio", () => {
  it("suit la vidéo : chapitre, puis coupe, puis répliques, et marque les répliques retirées", () => {
    const r = studioRows({ cues, chapters, cuts });
    expect(r.map((x) => `${x.kind}${x.index}`)).toEqual(["chapter0", "cue0", "chapter1", "cut0", "cue1", "cue2"]);
    expect(r.filter((x) => x.removed).map((x) => x.index)).toEqual([1]);
  });

  it("cherche dans les répliques et les titres sans tenir compte des accents, même répliques masquées", () => {
    const r = studioRows({ cues, chapters, cuts, query: "ete", hideCues: true });
    expect(r.map((x) => `${x.kind}${x.index}`)).toEqual(["chapter1", "cue2"]);
    expect(studioRows({ cues, chapters, cuts, hideCues: true }).some((x) => x.kind === "cue")).toBe(false);
    expect(studioRows({})).toEqual([]);
  });

  it("passe à la ligne voisine, ou entre dans la liste à la position de lecture", () => {
    const r = studioRows({ cues, chapters, cuts });
    expect(rowOf(r, "cue", 1)).toBe(4);
    expect(rowOf(r, "cue", null)).toBe(-1);
    expect(stepRow(r, 4, 1, 0)).toBe(5);
    expect(stepRow(r, 5, 1, 0)).toBe(5);
    expect(stepRow(r, 0, -1, 0)).toBe(0);
    expect(stepRow(r, -1, 1, 91_000)).toBe(5);
    expect(stepRow(r, -1, -1, 91_000)).toBe(4);
    expect(stepRow([], -1, 1, 0)).toBe(-1);
  });

  it("écrit les temps courts", () => {
    expect(clock(70_651)).toBe("1:10,6");
    expect(clock(70_651, 3)).toBe("1:10,651");
    expect(clock(1_440_000, 0)).toBe("24:00");
    expect(clock(3_723_250, 3)).toBe("1:02:03,250");
  });

  it("nomme les pistes sans leur numéro, sauf doublon", () => {
    const e = (key: string, label: string) => ({ key, label }) as SyncEntry;
    expect(trackOptions([e("a", "Sous-titre 1 · Français · SRT"), e("b", "Sous-titre 2 · Anglais · SRT")]).map((o) => o.label)).toEqual(["Français · SRT", "Anglais · SRT"]);
    expect(trackOptions([e("a", "Audio 1 · Français · AC3"), e("b", "Audio 2 · Français · AC3")]).map((o) => o.label)).toEqual(["Audio 1 · Français · AC3", "Audio 2 · Français · AC3"]);
  });
});
