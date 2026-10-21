import { describe, it, expect } from "vitest";
import {
  buildTrackContext,
  derivePistesViews,
  planFlagEdit,
  sourceContext,
  trackWarningMessages,
  type TrackEnv,
} from "$lib/inspector/pistesContext";
import { computeDelta } from "$lib/inspector/trackDelta";
import { aggregateTracks, deriveTracksForFile, trackWarningCount } from "$lib/inspector/tracksModel";
import { EMPTY_TRACK_EDITS } from "$lib/stores/encoding/trackEdits";
import type { AppFile } from "$lib/stores/types";
import { EXTRAS, SETTINGS, STREAMS, ctxOf, withEdits } from "./tracksFixtures";

const file = { path: "a.mkv", streams: STREAMS, stream_extras: EXTRAS, external_subs: [{ language: "eng" }] } as unknown as AppFile;
const settings = {
  ...SETTINGS,
  audioCodecRules: { ac3: { action: "reencode", targetCodec: "aac" }, aac: { action: "copy", targetCodec: "aac" } },
} as never;
const env = (over: Partial<TrackEnv> = {}): TrackEnv => ({
  edits: undefined,
  audioLangOv: undefined,
  subLangOv: undefined,
  audioSel: new Set(["jpn", "fre"]),
  subSel: new Set(["fre"]),
  settings,
  subtitleCodecRules: {} as never,
  langLabel: (c) => c.toUpperCase(),
  ...over,
});

describe("buildTrackContext (équivalent de l'ancien ctx_ de TrackPanel)", () => {
  it("reprend flux, extras, corrections, sélections, langues des sous-titres externes", () => {
    const ctx = buildTrackContext(file, env());
    expect(ctx.streams).toBe(STREAMS);
    expect(ctx.extras).toBe(EXTRAS);
    expect(ctx.edits).toBe(EMPTY_TRACK_EDITS);
    expect(ctx.externalSubLangs).toEqual(["eng"]);
    expect([...ctx.audioSel]).toEqual(["jpn", "fre"]);
  });
  it("même modèle que le contexte de test : mêmes pistes et mêmes avertissements", () => {
    const mine = deriveTracksForFile(buildTrackContext(file, env()));
    const ref = deriveTracksForFile(ctxOf({ externalSubLangs: ["eng"] }));
    expect(mine.audio.rows.map((s) => s.index)).toEqual(ref.audio.rows.map((s) => s.index));
    expect(mine.subtitle.rows.length).toBe(ref.subtitle.rows.length);
    expect(trackWarningCount(mine)).toBe(trackWarningCount(ref));
    expect([...mine.warnedIndexes]).toEqual([...ref.warnedIndexes]);
  });
});

describe("derivePistesViews", () => {
  const ctx = buildTrackContext(file, env({ audioLangOv: { "2": "jpn" }, edits: withEdits({ edits: { "3": { title: "Forcés" } } }) }));
  const { after, before, model } = derivePistesViews(ctx);

  it("une vue par piste, avant et après", () => {
    expect(after).toHaveLength(5);
    expect(before.size).toBe(5);
    expect(aggregateTracks(after).count).toBe(5);
  });
  it("« avant » = source brute : langue d'origine, titre source, codec source, tout inclus", () => {
    const b = before.get(2)!;
    expect(b.lang).toBe("fre");
    expect(b.title).toBe("FR AAC 2.0");
    expect(before.get(1)!.output.changed).toBe(false);
    expect([...before.values()].every((v) => v.included && !v.warned)).toBe(true);
  });
  it("diff : langue, titre et codec ré-encodé apparaissent", () => {
    expect(computeDelta(before.get(2)!, after.find((v) => v.index === 2)!).map((d) => d.field)).toContain("lang");
    expect(computeDelta(before.get(3)!, after.find((v) => v.index === 3)!).map((d) => d.field)).toContain("title");
    expect(computeDelta(before.get(1)!, after.find((v) => v.index === 1)!).map((d) => d.field)).toContain("codec");
  });
  it("sourceContext n'altère pas le contexte d'origine", () => {
    sourceContext(ctx);
    expect(ctx.audioLangOv).toEqual({ "2": "jpn" });
  });
  it("trackWarningMessages : messages de la piste, vidéo « und » comprise", () => {
    const v = after.find((x) => x.kind === "video")!;
    expect(trackWarningMessages(model, v)).toEqual(model.videoWarning ? [model.videoWarning.message] : []);
    for (const t of after) expect(trackWarningMessages(model, t).length > 0).toBe(t.warned);
  });
});

describe("planFlagEdit", () => {
  const ctx = buildTrackContext(file, env());
  const model = deriveTracksForFile(ctx);
  it("valeur déjà posée → null ; vidéo → null", () => {
    expect(planFlagEdit(ctx, model, STREAMS[3], "forced", true)).toBeNull();
    expect(planFlagEdit(ctx, model, STREAMS[0], "default", true)).toBeNull();
  });
  it("change un drapeau : forcé, attribut, défaut", () => {
    const f = planFlagEdit(ctx, model, STREAMS[4], "forced", true)!;
    expect(f.edits["4"].forced).toBe(true);
    const a = planFlagEdit(ctx, model, STREAMS[4], "sdh", true)!;
    expect(a.edits["4"].hearing_impaired).toBe(true);
    const d = planFlagEdit(ctx, model, STREAMS[4], "default", true)!;
    expect(d.edits["4"].default).toBe(true);
  });
});
