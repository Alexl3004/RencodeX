import { describe, it, expect, vi } from "vitest";
import { appliedFields, applyConfig, canApply, hasApplicableChanges, type ConfigApplyActions } from "$lib/inspector/configApply";
import type { AppFile } from "$lib/stores/types";

const f = (path: string, status: AppFile["status"] = "ready"): AppFile =>
  ({ path, filename: path, status, streams: [], audio_langs: [], sub_langs: [] }) as unknown as AppFile;

describe("hasApplicableChanges", () => {
  it("vide → false", () => expect(hasApplicableChanges({})).toBe(false));
  it("type seul / preset seul (même null) → true", () => {
    expect(hasApplicableChanges({ typeOverride: "auto" })).toBe(true);
    expect(hasApplicableChanges({ presetOverride: null })).toBe(true);
  });
  it("langues seules", () => expect(hasApplicableChanges({ langsOverride: { audio: ["fre"], subs: [] } })).toBe(true));
  it("langues vides {audio:[], subs:[]} → changement", () =>
    expect(hasApplicableChanges({ langsOverride: { audio: [], subs: [] } })).toBe(true));
  it("UND audio seul / subs seul", () => {
    expect(hasApplicableChanges({ undAudioLang: "fre" })).toBe(true);
    expect(hasApplicableChanges({ undSubsLang: "eng" })).toBe(true);
  });
  it("UND null → pas de changement", () =>
    expect(hasApplicableChanges({ undAudioLang: null, undSubsLang: null })).toBe(false));
});

describe("canApply", () => {
  const p = { typeOverride: "movie" as const };
  it("ok si éligibles", () => expect(canApply([f("a"), f("b", "ready")], p).ok).toBe(true));
  it("brouillon vide prioritaire", () => {
    const r = canApply([f("a", "encoding")], {});
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("Aucune modification à appliquer");
  });
  it("en cours / en file", () => {
    const r = canApply([f("a", "encoding"), f("b", "queued"), f("c")], p);
    expect(r).toMatchObject({ ok: false, countEncoding: 2, reason: "2 fichiers en cours d'encodage — attendez la fin" });
  });
  it("singulier", () => expect(canApply([f("a", "encoding")], p).reason).toBe("1 fichier en cours d'encodage — attendez la fin"));
  it("terminés", () => {
    const r = canApply([f("a", "done"), f("b", "done")], p);
    expect(r).toMatchObject({ ok: false, countTerminated: 2, reason: "2 fichiers terminés — non modifiables" });
  });
  it("encodage prioritaire sur terminés", () =>
    expect(canApply([f("a", "done"), f("b", "encoding")], p).countEncoding).toBe(1));
});

const mockActions = (audioOverrides: ConfigApplyActions["audioOverrides"] = {}) => ({
  setContentKind: vi.fn(), setAnimation: vi.fn(), setFilePreset: vi.fn(),
  setBatchFileLangSel: vi.fn(), setAudioOverride: vi.fn(), setSubOverride: vi.fn(),
  audioOverrides, subOverrides: {} as ConfigApplyActions["subOverrides"],
});
const withStreams = (path: string): AppFile => ({
  ...f(path),
  streams: [
    { index: 0, codec_type: "video", language: "und" },
    { index: 1, codec_type: "audio", language: "fre" },
    { index: 2, codec_type: "audio", language: "und" },
    { index: 3, codec_type: "audio", language: "" },
    { index: 4, codec_type: "audio", language: "und" },
    { index: 5, codec_type: "subtitle", language: "und" },
  ],
} as unknown as AppFile);

describe("applyConfig", () => {
  it("Type profil → 2 champs, par fichier", () => {
    const a = mockActions();
    applyConfig([f("a"), f("b")], { typeOverride: "animation_movie" }, a);
    expect(a.setContentKind.mock.calls).toEqual([[["a"], "movie"], [["b"], "movie"]]);
    expect(a.setAnimation.mock.calls).toEqual([[["a"], true], [["b"], true]]);
    expect(a.setFilePreset).not.toHaveBeenCalled();
  });
  it("Type auto → effacement", () => {
    const a = mockActions();
    applyConfig([f("a")], { typeOverride: "auto" }, a);
    expect(a.setContentKind).toHaveBeenCalledWith(["a"], null);
    expect(a.setAnimation).toHaveBeenCalledWith(["a"], null);
  });
  it("Préréglage id / null", () => {
    const a = mockActions();
    applyConfig([f("a")], { presetOverride: "hevc1080" }, a);
    applyConfig([f("a")], { presetOverride: null }, a);
    expect(a.setFilePreset.mock.calls).toEqual([[["a"], "hevc1080"], [["a"], null]]);
    expect(a.setContentKind).not.toHaveBeenCalled();
  });
  it("type écrit avant préréglage", () => {
    const order: string[] = [];
    applyConfig([f("a")], { typeOverride: "movie", presetOverride: "x" }, {
      ...mockActions(),
      setContentKind: () => order.push("kind"), setAnimation: () => order.push("anim"), setFilePreset: () => order.push("preset"),
    });
    expect(order).toEqual(["kind", "anim", "preset"]);
  });
  it("langues : remplace la sélection (audio + subs)", () => {
    const a = mockActions();
    applyConfig([f("a"), f("b")], { langsOverride: { audio: ["fre", "eng"], subs: ["fre"] } }, a);
    expect(a.setBatchFileLangSel.mock.calls).toEqual([
      [["a"], new Set(["fre", "eng"]), new Set(["fre"])],
      [["b"], new Set(["fre", "eng"]), new Set(["fre"])],
    ]);
  });
  it("langues vides : Set vides transmis (le store y voit un retour au global)", () => {
    const a = mockActions();
    applyConfig([f("a")], { langsOverride: { audio: [], subs: [] } }, a);
    expect(a.setBatchFileLangSel).toHaveBeenCalledWith(["a"], new Set(), new Set());
  });
  it("UND audio : pistes und/vides seulement, hors déjà corrigées", () => {
    const a = mockActions({ a: { 4: "eng" } });
    applyConfig([withStreams("a")], { undAudioLang: "fre" }, a);
    expect(a.setAudioOverride.mock.calls).toEqual([["a", 2, "fre"], ["a", 3, "fre"]]);
    expect(a.setSubOverride).not.toHaveBeenCalled();
  });
  it("UND subs", () => {
    const a = mockActions();
    applyConfig([withStreams("a")], { undSubsLang: "eng" }, a);
    expect(a.setSubOverride.mock.calls).toEqual([["a", 5, "eng"]]);
    expect(a.setAudioOverride).not.toHaveBeenCalled();
  });
  it("UND : index invalide ignoré sans erreur", () => {
    const a = mockActions();
    const bad = { ...f("a"), streams: [{ codec_type: "audio", language: "und" }, { index: -1, codec_type: "audio", language: "und" }] } as unknown as AppFile;
    const r = applyConfig([bad], { undAudioLang: "fre" }, a);
    expect(a.setAudioOverride).not.toHaveBeenCalled();
    expect(r.failed).toHaveLength(0);
  });
  it("ordre Type → Préréglage → Langues → UND", () => {
    const order: string[] = [];
    const a = { ...mockActions(),
      setContentKind: () => order.push("kind"), setAnimation: () => order.push("anim"), setFilePreset: () => order.push("preset"),
      setBatchFileLangSel: () => order.push("langs"), setAudioOverride: () => order.push("und") };
    applyConfig([withStreams("a")], { typeOverride: "movie", presetOverride: "x", langsOverride: { audio: ["fre"], subs: [] }, undAudioLang: "fre" }, a);
    expect(order).toEqual(["kind", "anim", "preset", "langs", "und", "und", "und"]);
  });
  it("erreur partielle : les autres fichiers continuent", () => {
    const a = mockActions();
    a.setFilePreset.mockImplementation((p: string[]) => { if (p[0] === "b") throw new Error("boom"); });
    const r = applyConfig([f("a"), f("b"), f("c")], { presetOverride: "x" }, a);
    expect(r.applied.map((x) => x.path)).toEqual(["a", "c"]);
    expect(r.failed).toHaveLength(1);
    expect(r.failed[0].file.path).toBe("b");
  });
});

describe("appliedFields", () => {
  it("liste les champs écrits", () => {
    expect(appliedFields({ typeOverride: "auto", langsOverride: { audio: [], subs: [] }, undSubsLang: "fre" }))
      .toEqual(["type", "langues", "langues indéterminées"]);
    expect(appliedFields({ presetOverride: null })).toEqual(["préréglage"]);
  });
});
