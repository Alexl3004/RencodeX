import { describe, it, expect } from "vitest";
import { effectiveLangs } from "../langs";
import { makeFile } from "./helpers";

const stream = (index: number, codec_type: string, language: string) =>
  ({ index, codec_type, codec_name: "x", language }) as any;

describe("effectiveLangs", () => {
  const f = makeFile({
    path: "p",
    streams: [stream(0, "audio", "fre"), stream(1, "audio", "und"), stream(2, "subtitle", "eng")],
    external_subs: [{ path: "x.srt", language: "fre", title: "", codec: "subrip" }] as any,
  });

  it("liste les langues d'un type de piste, dédupliquées", () => {
    expect(effectiveLangs(f, "audio", {}, {}).sort()).toEqual(["fre", "und"]);
  });
  it("applique les overrides sur les pistes « und »", () => {
    expect(effectiveLangs(f, "audio", { p: { 1: "eng" } }, {}).sort()).toEqual(["eng", "fre"]);
  });
  it("ajoute les sous-titres externes uniquement pour les sous-titres", () => {
    expect(effectiveLangs(f, "subtitle", {}, {}).sort()).toEqual(["eng", "fre"]);
    expect(effectiveLangs(f, "audio", {}, {})).not.toContain("eng");
  });
});
