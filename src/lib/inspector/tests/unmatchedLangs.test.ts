import { describe, it, expect, beforeEach } from "vitest";
import { derivePistesViews } from "#lib/inspector/pistesContext";
import { planSetLang, setIncludedEdits } from "#lib/inspector/tracksEdits";
import { filesStore } from "#lib/stores/files/files.store.svelte";
import { includedIndexes, resolveUnmatchedLangs } from "#lib/stores/encoding/trackEdits";
import type { AppFile, FileTrackEdits, StreamInfo } from "#lib/stores/types";
import { ctxOf, withEdits } from "./tracksFixtures";

const V: StreamInfo = { index: 0, codec_type: "video", codec_name: "h264", language: "und" };
const audio = (index: number, language: string): StreamInfo => ({ index, codec_type: "audio", codec_name: "aac", language });
const WANTED = new Set(["fre", "eng"]);

/** Contexte tel que le construit l'app : sélection résolue + langues demandées sans correspondance. */
function ctxFor(streams: StreamInfo[], edits: FileTrackEdits = withEdits({}), ov?: Record<string, string>) {
  const r = resolveUnmatchedLangs(streams, "audio", WANTED, ov, edits);
  return ctxOf({ streams, extras: undefined, edits, audioLangOv: ov, audioSel: r.langs, audioUnmatched: r.unmatched ? WANTED : undefined });
}
const kept = (ctx: ReturnType<typeof ctxFor>) => derivePistesViews(ctx).after.filter((t) => t.kind === "audio" && t.included).map((t) => t.index);

describe("aucune langue ne correspond", () => {
  it("une piste « und » seule est montrée comme gardée", () => {
    expect(kept(ctxFor([V, audio(1, "und")]))).toEqual([1]);
  });

  it("deux langues étrangères sont gardées, une langue voulue suffit à reprendre le tri", () => {
    expect(kept(ctxFor([V, audio(1, "ger"), audio(2, "pol")]))).toEqual([1, 2]);
    expect(kept(ctxFor([V, audio(1, "ger"), audio(2, "fre")]))).toEqual([2]);
  });

  it("décocher une piste ne retire qu'elle ; tout décocher donne une sortie sans audio ; recocher la rend", () => {
    const streams = [V, audio(1, "ger"), audio(2, "pol")];
    const one = setIncludedEdits(ctxFor(streams), streams[1], false);
    expect(kept(ctxFor(streams, one))).toEqual([2]);
    const none = setIncludedEdits(ctxFor(streams, one), streams[2], false);
    expect(kept(ctxFor(streams, none))).toEqual([]);
    const back = setIncludedEdits(ctxFor(streams, none), streams[1], true);
    expect(kept(ctxFor(streams, back))).toEqual([1]);
  });

  it("une piste cochée à la main garde le tri par langue", () => {
    const streams = [V, audio(1, "ger"), audio(2, "pol")];
    const edits = withEdits({ edits: { "1": { included: true } } });
    expect(kept(ctxFor(streams, edits))).toEqual([1]);
  });

  it("corriger la langue d'une piste ne fait pas disparaître les autres", () => {
    const streams = [V, audio(1, "und"), audio(2, "und")];
    for (const lang of ["fre", "ger"]) {
      const plan = planSetLang(ctxFor(streams), streams[1], lang, true)!;
      expect(kept(ctxFor(streams, plan.edits, { "1": lang }))).toEqual([1, 2]);
    }
  });
});

describe("filesStore.trackSelFor", () => {
  beforeEach(() => filesStore.clearAll());

  it("donne au job les langues du fichier quand aucune ne correspond", () => {
    const file = { path: "C:\\v\\cam.mp4", streams: [V, audio(1, "und")] } as unknown as AppFile;
    const sel = filesStore.trackSelFor(file, "audio");
    expect([...sel.langs]).toEqual(["und"]);
    expect(sel.unmatched?.has("fre")).toBe(true);
    expect([...includedIndexes(file.streams, "audio", sel.langs, undefined)]).toEqual([1]);
  });
});
