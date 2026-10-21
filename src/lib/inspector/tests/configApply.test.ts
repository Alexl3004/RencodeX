import { describe, it, expect, vi } from "vitest";
import { applyConfig, canApply, hasApplicableChanges, type ConfigApplyActions } from "$lib/inspector/configApply";
import type { AppFile } from "$lib/stores/types";

const f = (path: string, status: AppFile["status"] = "ready"): AppFile =>
  ({ path, filename: path, status, streams: [], audio_langs: [], sub_langs: [] }) as unknown as AppFile;

describe("hasApplicableChanges", () => {
  it("vide → false", () => expect(hasApplicableChanges({})).toBe(false));
  it("type seul / preset seul (même null) → true", () => {
    expect(hasApplicableChanges({ typeOverride: "auto" })).toBe(true);
    expect(hasApplicableChanges({ presetOverride: null })).toBe(true);
  });
  it("langues / UND ignorés en C4c-1", () => {
    expect(hasApplicableChanges({ langsOverride: { audio: ["fre"], subs: [] } })).toBe(false);
    expect(hasApplicableChanges({ undAudioLang: "fre", undSubsLang: "eng" })).toBe(false);
  });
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

const mockActions = () =>
  ({ setContentKind: vi.fn(), setAnimation: vi.fn(), setFilePreset: vi.fn() }) satisfies ConfigApplyActions;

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
      setContentKind: () => order.push("kind"), setAnimation: () => order.push("anim"), setFilePreset: () => order.push("preset"),
    });
    expect(order).toEqual(["kind", "anim", "preset"]);
  });
  it("langues / UND jamais écrits", () => {
    const a = mockActions();
    applyConfig([f("a")], { langsOverride: { audio: ["fre"], subs: [] }, undAudioLang: "fre" }, a);
    expect(a.setContentKind).not.toHaveBeenCalled();
    expect(a.setFilePreset).not.toHaveBeenCalled();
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
