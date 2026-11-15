import { describe, it, expect, vi } from "vitest";
import { appliedFields, applyConfig, canApply, hasApplicableChanges, signatureOf, type ConfigApplyActions } from "#lib/inspector/configApply";
import type { AppFile } from "#lib/stores/types";

const f = (path: string, status: AppFile["status"] = "ready"): AppFile =>
  ({ path, filename: path, status, streams: [], audio_langs: [], sub_langs: [] }) as unknown as AppFile;

describe("hasApplicableChanges", () => {
  it("hasApplicableChanges", () => {
    // vide → false
    { expect(hasApplicableChanges({})).toBe(false); }
    // type seul / preset seul (même null) → true
    {
      expect(hasApplicableChanges({ typeOverride: "auto" })).toBe(true);
      expect(hasApplicableChanges({ presetOverride: null })).toBe(true);
    }
    // langues seules
    { expect(hasApplicableChanges({ langsOverride: { audio: ["fre"], subs: [] } })).toBe(true); }
    // langues vides {audio:[], subs:[]} → changement
    { expect(hasApplicableChanges({ langsOverride: { audio: [], subs: [] } })).toBe(true); }
    // UND audio seul / subs seul
    {
      expect(hasApplicableChanges({ undAudioLang: "fre" })).toBe(true);
      expect(hasApplicableChanges({ undSubsLang: "eng" })).toBe(true);
    }
    // UND null → pas de changement
    { expect(hasApplicableChanges({ undAudioLang: null, undSubsLang: null })).toBe(false); }
  });
});

describe("canApply", () => {
  const p = { typeOverride: "movie" as const };
  it("canApply", () => {
    // ok si éligibles
    { expect(canApply([f("a"), f("b", "ready")], p).ok).toBe(true); }
    // brouillon vide prioritaire
    {
      const r = canApply([f("a", "encoding")], {});
      expect(r.ok).toBe(false);
      expect(r.reason).toBe("Aucune modification à appliquer");
    }
    // tous en cours / en file → refus
    {
      const r = canApply([f("a", "encoding"), f("b", "queued")], p);
      expect(r).toMatchObject({ ok: false, countEncoding: 2, countEligible: 0, reason: "2 fichiers en cours d'encodage — attendez la fin" });
    }
    // partiel : 2 éligibles sur 5 → ok + avertissement
    {
      const r = canApply([f("a"), f("b"), f("c", "encoding"), f("d", "queued"), f("e", "done")], p);
      expect(r).toMatchObject({ ok: true, countEligible: 2, countSkipped: 3, countEncoding: 2, countTerminated: 1, warning: "3 fichiers seront ignorés" });
    }
    // partiel : singulier
    { expect(canApply([f("a"), f("b", "done")], p).warning).toBe("1 fichier sera ignoré"); }
    // aucun avertissement si tous éligibles
    { expect(canApply([f("a")], p).warning).toBeUndefined(); }
    // non analysé : ignoré sauf si le brouillon ne contient que le préréglage
    {
      expect(canApply([f("a", "pending")], p)).toMatchObject({ ok: false, countInvalid: 1, reason: "1 fichier non analysé — attendez l'analyse" });
      expect(canApply([f("a", "analysing")], { presetOverride: "x" }).ok).toBe(true);
    }
    // terminés
    {
      const r = canApply([f("a", "done"), f("b", "done")], p);
      expect(r).toMatchObject({ ok: false, countTerminated: 2, reason: "2 fichiers terminés — non modifiables" });
    }
    // encodage prioritaire sur terminés dans le message
    { expect(canApply([f("a", "done"), f("b", "encoding")], p).reason).toMatch(/en cours d'encodage/); }
  });
});

describe("signatureOf", () => {
  it("stable à ordre identique, différente si l'ordre change", () => {
    expect(signatureOf([f("a"), f("b")])).toBe(signatureOf([f("a"), f("b")]));
    expect(signatureOf([f("a"), f("b")])).not.toBe(signatureOf([f("b"), f("a")]));
  });
});

const mockActions = (audioOverrides: ConfigApplyActions["audioOverrides"] = {}) => ({
  setContentKind: vi.fn(), setAnimation: vi.fn(), setFilePreset: vi.fn(), setFileOutputDir: vi.fn(),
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
  it("applyConfig", () => {
    // Type profil → 2 champs, par fichier
    {
      const a = mockActions();
      applyConfig([f("a"), f("b")], { typeOverride: "animation_movie" }, a);
      expect(a.setContentKind.mock.calls).toEqual([[["a"], "movie"], [["b"], "movie"]]);
      expect(a.setAnimation.mock.calls).toEqual([[["a"], true], [["b"], true]]);
      expect(a.setFilePreset).not.toHaveBeenCalled();
    }
    // Type auto → effacement
    {
      const a = mockActions();
      applyConfig([f("a")], { typeOverride: "auto" }, a);
      expect(a.setContentKind).toHaveBeenCalledWith(["a"], null);
      expect(a.setAnimation).toHaveBeenCalledWith(["a"], null);
    }
    // Préréglage id / null
    {
      const a = mockActions();
      applyConfig([f("a")], { presetOverride: "hevc1080" }, a);
      applyConfig([f("a")], { presetOverride: null }, a);
      expect(a.setFilePreset.mock.calls).toEqual([[["a"], "hevc1080"], [["a"], null]]);
      expect(a.setContentKind).not.toHaveBeenCalled();
    }
    // type écrit avant préréglage
    {
      const order: string[] = [];
      applyConfig([f("a")], { typeOverride: "movie", presetOverride: "x" }, {
        ...mockActions(),
        setContentKind: () => order.push("kind"), setAnimation: () => order.push("anim"), setFilePreset: () => order.push("preset"),
      });
      expect(order).toEqual(["kind", "anim", "preset"]);
    }
    // langues : remplace la sélection (audio + subs)
    {
      const a = mockActions();
      applyConfig([f("a"), f("b")], { langsOverride: { audio: ["fre", "eng"], subs: ["fre"] } }, a);
      expect(a.setBatchFileLangSel.mock.calls).toEqual([
        [["a"], new Set(["fre", "eng"]), new Set(["fre"])],
        [["b"], new Set(["fre", "eng"]), new Set(["fre"])],
      ]);
    }
    // langues vides : Set vides transmis (le store y voit un retour au global)
    {
      const a = mockActions();
      applyConfig([f("a")], { langsOverride: { audio: [], subs: [] } }, a);
      expect(a.setBatchFileLangSel).toHaveBeenCalledWith(["a"], new Set(), new Set());
    }
    // UND audio : pistes und/vides seulement, hors déjà corrigées
    {
      const a = mockActions({ a: { 4: "eng" } });
      applyConfig([withStreams("a")], { undAudioLang: "fre" }, a);
      expect(a.setAudioOverride.mock.calls).toEqual([["a", 2, "fre"], ["a", 3, "fre"]]);
      expect(a.setSubOverride).not.toHaveBeenCalled();
    }
    // UND subs
    {
      const a = mockActions();
      applyConfig([withStreams("a")], { undSubsLang: "eng" }, a);
      expect(a.setSubOverride.mock.calls).toEqual([["a", 5, "eng"]]);
      expect(a.setAudioOverride).not.toHaveBeenCalled();
    }
    // UND : index invalide ignoré sans erreur
    {
      const a = mockActions();
      const bad = { ...f("a"), streams: [{ codec_type: "audio", language: "und" }, { index: -1, codec_type: "audio", language: "und" }] } as unknown as AppFile;
      const r = applyConfig([bad], { undAudioLang: "fre" }, a);
      expect(a.setAudioOverride).not.toHaveBeenCalled();
      expect(r.failed).toHaveLength(0);
    }
    // ordre Type → Préréglage → Langues → UND
    {
      const order: string[] = [];
      const a = { ...mockActions(),
        setContentKind: () => order.push("kind"), setAnimation: () => order.push("anim"), setFilePreset: () => order.push("preset"),
        setBatchFileLangSel: () => order.push("langs"), setAudioOverride: () => order.push("und") };
      applyConfig([withStreams("a")], { typeOverride: "movie", presetOverride: "x", langsOverride: { audio: ["fre"], subs: [] }, undAudioLang: "fre" }, a);
      expect(order).toEqual(["kind", "anim", "preset", "langs", "und", "und", "und"]);
    }
    // ignorés : triés avant écriture, non touchés
    {
      const a = mockActions();
      const r = applyConfig([f("a"), f("b", "encoding"), f("c", "done"), f("d")], { presetOverride: "x" }, a);
      expect(r.applied.map((x) => x.path)).toEqual(["a", "d"]);
      expect(r.skipped.map((x) => [x.file.path, x.reason])).toEqual([["b", "encoding"], ["c", "terminated"]]);
      expect(a.setFilePreset.mock.calls.map((c) => c[0][0])).toEqual(["a", "d"]);
    }
    // UND doublon : assigné quand même (fre déjà présent)
    {
      const a = mockActions();
      const r = applyConfig([withStreams("a")], { undAudioLang: "fre" }, a); // piste 1 = fre, 2/3/4 = und
      expect(a.setAudioOverride).toHaveBeenCalledWith("a", 2, "fre");
      expect(r.failed).toHaveLength(0);
    }
    // erreur partielle : les autres fichiers continuent
    {
      const a = mockActions();
      a.setFilePreset.mockImplementation((p: string[]) => { if (p[0] === "b") throw new Error("boom"); });
      const r = applyConfig([f("a"), f("b"), f("c")], { presetOverride: "x" }, a);
      expect(r.applied.map((x) => x.path)).toEqual(["a", "c"]);
      expect(r.failed).toHaveLength(1);
      expect(r.failed[0].file.path).toBe("b");
      expect(r.failed[0].error).toBe("boom");
      expect(r.skipped).toHaveLength(0);
    }
  });
});

describe("appliedFields", () => {
  it("liste les champs écrits", () => {
    expect(appliedFields({ typeOverride: "auto", langsOverride: { audio: [], subs: [] }, undSubsLang: "fre" }))
      .toEqual(["type", "langues", "langues indéterminées"]);
    expect(appliedFields({ presetOverride: null })).toEqual(["préréglage"]);
  });
});
