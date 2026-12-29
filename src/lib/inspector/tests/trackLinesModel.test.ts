import { describe, expect, it } from "vitest";
import { changeLines, codecName, externalNote, lineFormat, lineLang, lineRoles, lineTitle, tracksHead, unmatchedText } from "#lib/inspector/trackLinesModel";
import { derivePistesViews } from "#lib/inspector/pistesContext";
import type { TrackView } from "#lib/inspector/tracksModel";
import { ctxOf } from "./tracksFixtures";

const base = derivePistesViews(ctxOf()).after;
const audio = base.find((t) => t.kind === "audio")!;
const sub = base.find((t) => t.kind === "subtitle")!;
const view = (from: TrackView, over: Partial<TrackView>): TrackView => ({ ...from, included: true, region: "", title: "", titleEdited: false, isDefault: false, isForced: false, ...over });
const fr = { lang: "fre", langLabel: "Français" };
const en = { lang: "eng", langLabel: "Anglais" };
const ja = { lang: "jpn", langLabel: "Japonais" };

describe("tracksHead", () => {
  const list = [view(audio, ja), view(audio, fr), view(sub, fr), view(sub, { ...en, included: false })];
  it("dit ce que la sortie garde et retire", () => {
    expect(tracksHead(list, 0, "after")).toEqual({ title: "2 pistes audio, 1 sous-titre", note: "1 piste retirée du fichier final" });
  });
  it("compte les sous-titres ajoutés, et accorde", () => {
    expect(tracksHead(list.slice(1, 3), 1, "after")).toEqual({ title: "1 piste audio, 2 sous-titres", note: "Rien n'est retiré du fichier final" });
  });
  it("sans piste", () => expect(tracksHead([], 0, "after").title).toBe("Aucune piste audio, aucun sous-titre"));
  it("source : tout est compté, sans les fichiers ajoutés", () => {
    expect(tracksHead(list, 3, "before")).toEqual({ title: "2 pistes audio, 2 sous-titres", note: "Contenu du fichier source" });
  });
});

it("unmatchedText", () => {
  expect(unmatchedText("audio", new Set(["fre"]))).toBe("Aucune piste audio en français : tout est gardé.");
  expect(unmatchedText("subtitle", new Set())).toBe("Aucune langue choisie pour les sous-titres : tout est gardé.");
});

describe("format et langue", () => {
  it("noms courants", () => {
    expect([codecName("subtitle", "SUBRIP"), codecName("audio", "EAC3"), codecName("audio", "AC-3"), codecName("video", "HEVC")]).toEqual(["SRT", "E-AC3", "AC3", "H.265"]);
  });
  it("conversion : le format de sortie, puis celui d'origine", () => {
    const t = view(audio, { codec: "FLAC", output: { text: "AAC · 2.0", changed: true, title: "" } });
    expect(lineFormat(t, "after")).toEqual({ text: "AAC 2.0", from: "depuis FLAC" });
    expect(lineFormat(t, "before")).toEqual({ text: "FLAC 2.0", from: "" });
    expect(lineFormat({ ...t, included: false }, "after")).toEqual({ text: "FLAC 2.0", from: "" });
  });
  it("langue inconnue et région", () => {
    expect(lineLang({ lang: "und", langLabel: "?", region: "" })).toBe("Langue inconnue");
    expect(lineLang({ ...fr, region: "CA" })).toBe("Français (Canada)");
  });
});

describe("lineTitle", () => {
  it.each([
    [view(audio, { ...ja, title: "Japonais AAC 2.0" }), ""],
    [view(audio, { ...ja, title: "JP FLAC 2.0" }), ""],
    [view(audio, { ...fr, region: "FR", title: "VFF E-AC3 5.1" }), ""],
    [view(sub, { ...fr, isForced: true, title: "Français (forcé)" }), ""],
    [view(sub, { ...en, title: "English" }), ""],
    [view(audio, { ...en, title: "English Dub" }), "English Dub"],
    [view(sub, { ...fr, title: "Français complet" }), "Français complet"],
    // Sans la région ou le drapeau sur la ligne, le titre est le seul à le dire.
    [view(audio, { ...fr, title: "VFQ 5.1" }), "VFQ 5.1"],
    [view(sub, { ...fr, title: "Forced" }), "Forced"],
    // Écrit à la main : toujours montré.
    [view(audio, { ...fr, title: "Français", titleEdited: true }), "Français"],
  ])("%#", (t, expected) => expect(lineTitle(t)).toBe(expected));
});

it("lineRoles : en toutes lettres, jamais « Par défaut » sur une piste retirée", () => {
  expect(lineRoles(view(sub, { ...fr, isDefault: true, isForced: true })).map((r) => r.label)).toEqual(["Par défaut", "Forcés"]);
  expect(lineRoles(view(audio, { ...fr, isDefault: true, isCommentary: true, included: false })).map((r) => r.flag)).toEqual(["commentary"]);
});

it("externalNote", () => {
  expect(externalNote({ title: "", fileName: "Film.fr.srt", offset: null })).toBe("Film.fr.srt");
  expect(externalNote({ title: "Complet", fileName: "Film.fr.srt", offset: "+1,5 s" })).toBe("Complet, décalé de +1,5 s");
});

it("changeLines : une phrase par écart", () => {
  expect(changeLines("subtitle", [
    { field: "lang", from: "", to: "fre" }, { field: "title", from: "", to: "VF" },
    { field: "forced", from: false, to: true }, { field: "included", from: true, to: false }, { field: "codec", from: "a", to: "b" },
  ])).toEqual(["Langue : Langue inconnue → Français", "Titre : sans titre → « VF »", "Forcés : ajouté"]);
});
