import { describe, expect, it } from "vitest";
import type { SubtitleTrack } from "../subtitleModel";
import {
  NEW_CUE_MS, countMatches, deleteCue, fixTiming, insertCue, mergeWithNext, removeHearingImpaired, replaceAll,
  snapshotMatches, splitCue, splitText, stripTags, toTrackTime, updateCueText, updateCueTimes,
} from "../cueEdits";

const track = (...cues: [number, number, string][]): SubtitleTrack => ({
  format: "srt",
  encoding: "utf-8",
  cues: cues.map(([s, e, text], i) => ({ index: i + 1, startMs: s, endMs: e, text })),
});
const ok = <T extends object>(r: T | { error: string }): T => {
  if ("error" in r) throw new Error(r.error);
  return r;
};

const T = track([1000, 2000, "Un"], [3000, 4000, "Deux"], [5000, 6000, "Trois"]);

describe("toTrackTime", () => {
  it("inverse le calage", () => {
    expect(toTrackTime(2500, 1, 500)).toBe(2000);
    expect(toTrackTime(2000, 2, 0)).toBe(1000);
    expect(toTrackTime(100, 1, 500)).toBe(0);
  });
});

describe("édition d'une réplique", () => {
  it("édition d'une réplique", () => {
    // modifie le texte sans toucher aux autres
    {
      const r = ok(updateCueText(T, 1, "Deux\r\nlignes"));
      expect(r.track.cues[1].text).toBe("Deux\nlignes");
      expect(r.track.cues[0]).toBe(T.cues[0]);
      expect(r.index).toBe(1);
    }
    // modifie les temps, retrie et suit la réplique
    {
      const r = ok(updateCueTimes(T, 0, 3500, 3800));
      expect(r.track.cues.map((c) => c.text)).toEqual(["Deux", "Un", "Trois"]);
      expect(r.index).toBe(1);
      expect(r.track.cues.map((c) => c.index)).toEqual([1, 2, 3]);
    }
    // refuse une fin avant le début
    {
      expect(updateCueTimes(T, 0, 2000, 1500)).toEqual({ error: "La fin doit être après le début." });
      expect(updateCueText(T, 9, "x")).toHaveProperty("error");
    }
    // insère une réplique sans chevaucher la suivante
    {
      const r = ok(insertCue(T, 2000));
      expect(r.index).toBe(1);
      expect(r.track.cues[1]).toMatchObject({ startMs: 2000, endMs: 3000, text: "" });
      const far = ok(insertCue(T, 7000));
      expect(far.track.cues[3]).toMatchObject({ startMs: 7000, endMs: 7000 + NEW_CUE_MS });
    }
    // supprime et garde une sélection voisine
    {
      const r = ok(deleteCue(T, 2));
      expect(r.track.cues).toHaveLength(2);
      expect(r.index).toBe(1);
    }
    // coupe à la position, texte partagé
    {
      const two = track([0, 4000, "Bonjour à tous\nComment ça va"]);
      const r = ok(splitCue(two, 0, 1500));
      expect(r.track.cues.map((c) => [c.startMs, c.endMs, c.text])).toEqual([[0, 1500, "Bonjour à tous"], [1500, 4000, "Comment ça va"]]);
      expect(r.index).toBe(1);
      expect(splitCue(two, 0, 50)).toHaveProperty("error");
    }
    // partage une ligne au mot le plus proche du milieu
    {
      expect(splitText("un deux trois quatre")).toEqual(["un deux", "trois quatre"]);
      expect(splitText("seul")).toEqual(["seul", ""]);
    }
    // fusionne avec la suivante
    {
      const r = ok(mergeWithNext(T, 0));
      expect(r.track.cues[0]).toMatchObject({ startMs: 1000, endMs: 4000, text: "Un\nDeux" });
      expect(r.track.cues).toHaveLength(2);
      expect(mergeWithNext(T, 2)).toHaveProperty("error");
    }
  });
});

describe("nettoyage", () => {
  it("nettoyage", () => {
    // remplace partout, insensible à la casse par défaut
    {
      const t = track([0, 1, "Paris est paris"], [2, 3, "Lyon"]);
      const r = replaceAll(t, "paris", "Rome");
      expect(r.changed).toBe(1);
      expect(r.track.cues[0].text).toBe("Rome est Rome");
      expect(replaceAll(t, "paris", "Rome", true).track.cues[0].text).toBe("Paris est Rome");
      expect(countMatches(t, "PARIS")).toBe(1);
      expect(replaceAll(t, "a.b", "x").changed).toBe(0);
    }
    // retire les indications SDH et supprime les répliques vidées
    {
      const t = track([0, 1, "[musique]"], [2, 3, "JEAN : Salut (rires)"], [4, 5, "- MARIE: Oui\n- Non"], [6, 7, "♪ ♪"]);
      const r = removeHearingImpaired(t);
      expect(r.track.cues.map((c) => c.text)).toEqual(["Salut", "- Oui\n- Non"]);
      expect(r.changed).toBe(4);
    }
    // retire les balises
    {
      const r = stripTags(track([0, 1, "{\\an8}<i>Bonjour</i>"]));
      expect(r.track.cues[0].text).toBe("Bonjour");
    }
    // corrige chevauchements et durées trop courtes
    {
      const t = track([0, 1500, "a"], [1000, 1200, "b"], [3000, 3100, "c"]);
      const r = fixTiming(t, 700);
      expect(r.track.cues.map((c) => [c.startMs, c.endMs])).toEqual([[0, 1000], [1000, 1700], [3000, 3700]]);
      expect(r.changed).toBe(3);
      expect(fixTiming(T).changed).toBe(0);
    }
  });
});

describe("brouillon", () => {
  it("reconnaît le même fichier", () => {
    const s = { base: T, track: T, past: [], future: [] };
    expect(snapshotMatches(s, T)).toBe(true);
    expect(snapshotMatches(s, track([0, 1, "x"]))).toBe(false);
  });
});
