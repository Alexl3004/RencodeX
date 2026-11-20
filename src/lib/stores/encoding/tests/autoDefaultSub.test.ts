import { describe, expect, it } from "vitest";
import {
  AUTO_DEFAULT_SUBS_ID, cloneDefaultSubRules, defaultDefaultSubRules, defaultSubRulesElement, defaultSubShadowedBy,
  pickDefaultSubLang, readDefaultSubRules, sanitizeDefaultSubRules, type DefaultSubRulesState,
} from "../autoDefaultSub";
import { sanitizeAutoRules, serializeAutoRules } from "../autoPreset";
import { readTrackRules, trackRulesElement, defaultTrackRules } from "../autoTracks";
import { criterionOptions, withCriterion, shadowedIndex } from "../ruleConditions";
import { sanitizeEncodePresets, sanitizePresetPatch } from "#lib/stores/prefs/persistence";
import type { StreamInfo } from "#lib/stores/types";

const streams: StreamInfo[] = [{ index: 0, codec_type: "video", codec_name: "hevc", language: "", width: 1920, height: 1080 }];
const state: DefaultSubRulesState = {
  enabled: true,
  rules: [
    { id: "a", enabled: true, conditions: [{ kind: "contentKind", value: "anime" }], lang: "fre" },
    { id: "s", enabled: true, conditions: [{ kind: "contentKind", value: "series" }], lang: "__none__" },
  ],
};

describe("sous-titres par défaut selon le type", () => {
  it("la première exception qui correspond fixe la valeur", () => {
    expect(pickDefaultSubLang(streams, "anime", state, "")).toEqual({ lang: "fre", ruleIndex: 0 });
    expect(pickDefaultSubLang(streams, "series", state, "eng")).toEqual({ lang: "__none__", ruleIndex: 1 });
  });

  it("sinon, la valeur commune (« Tous les autres »)", () => {
    expect(pickDefaultSubLang(streams, "movie", state, "eng")).toEqual({ lang: "eng", ruleIndex: -1 });
    expect(pickDefaultSubLang(streams, null, state, "")).toEqual({ lang: "", ruleIndex: -1 });
  });

  it("interrupteur coupé, exceptions absentes ou désactivées : valeur commune", () => {
    expect(pickDefaultSubLang(streams, "anime", { ...state, enabled: false }, "eng").lang).toBe("eng");
    expect(pickDefaultSubLang(streams, "anime", undefined, "eng").lang).toBe("eng");
    const off = cloneDefaultSubRules(state);
    off.rules[0].enabled = false;
    expect(pickDefaultSubLang(streams, "anime", off, "eng").ruleIndex).toBe(-1);
  });

  it("une exception peut demander « inchangé » ('') même si la valeur commune est une langue", () => {
    const keep: DefaultSubRulesState = { enabled: true, rules: [{ id: "k", enabled: true, conditions: [{ kind: "contentKind", value: "movie" }], lang: "" }] };
    expect(pickDefaultSubLang(streams, "movie", keep, "fre")).toEqual({ lang: "", ruleIndex: 0 });
  });

  it("toutes les conditions doivent être vraies", () => {
    const res: DefaultSubRulesState = {
      enabled: true,
      rules: [{ id: "r", enabled: true, conditions: [{ kind: "contentKind", value: "anime" }, { kind: "resolution", value: "720p" }], lang: "fre" }],
    };
    expect(pickDefaultSubLang(streams, "anime", res, "").ruleIndex).toBe(-1);
  });

  it("signale une exception masquée par une plus générale placée avant", () => {
    const list = [
      state.rules[0],
      { id: "b", enabled: true, conditions: [{ kind: "contentKind" as const, value: "anime" }, { kind: "codec" as const, value: "h265" }], lang: "eng" },
    ];
    expect(defaultSubShadowedBy(list, 1)).toBe(0);
    expect(defaultSubShadowedBy(list, 0)).toBe(-1);
  });

  it("exemple d'usine : animé → français, interrupteur coupé", () => {
    const d = defaultDefaultSubRules();
    expect(d.enabled).toBe(false);
    expect(d.rules[0]).toMatchObject({ conditions: [{ kind: "contentKind", value: "anime" }], lang: "fre" });
  });
});

describe("sous-titres par défaut : relecture et enregistrement", () => {
  it("écarte les entrées invalides, normalise la langue, rend les ids uniques", () => {
    expect(sanitizeDefaultSubRules({
      enabled: true,
      rules: [
        { id: "x", conditions: [], lang: "fre" },
        { id: "y", conditions: [{ kind: "contentKind", value: "anime" }], lang: " FRE " },
        { id: "y", enabled: false, conditions: [{ kind: "resolution", value: "720p" }], lang: "" },
        { id: "z", conditions: [{ kind: "contentKind", value: "anime" }] },
      ],
    })).toEqual({
      enabled: true,
      rules: [
        { id: "y", enabled: true, conditions: [{ kind: "contentKind", value: "anime" }], lang: "fre" },
        { id: "y_", enabled: false, conditions: [{ kind: "resolution", value: "720p" }], lang: "" },
      ],
    });
    expect(sanitizeDefaultSubRules(undefined)).toBeUndefined();
    expect(sanitizeDefaultSubRules([])).toBeUndefined();
  });

  it("voyage dans auto_preset_rules à côté des règles de préréglage et de pistes", () => {
    const presetRules = sanitizeAutoRules([{ id: "p", enabled: true, conditions: [{ kind: "codec", value: "hevc" }], presetId: "remux" }])!;
    const json = JSON.parse(JSON.stringify([
      ...serializeAutoRules(presetRules, null),
      trackRulesElement({ enabled: true, rules: defaultTrackRules() }),
      defaultSubRulesElement(state),
    ]));
    expect(sanitizeAutoRules(json)).toEqual(presetRules);
    expect(readTrackRules(json)?.rules).toEqual(defaultTrackRules());
    expect(readDefaultSubRules(json)).toEqual(state);
    expect(json.at(-1).id).toBe(AUTO_DEFAULT_SUBS_ID);
    expect(readDefaultSubRules(serializeAutoRules(presetRules, null))).toBeNull();
  });

  it("survit à l'enregistrement d'un préréglage créé et d'un patch d'intégré", () => {
    const base = { id: "enc_custom_1", label: "Animés", crf: 22, preset: "p5", videoMode: "encode" };
    expect(sanitizeEncodePresets([{ ...base, defaultSubRules: state }])[0].defaultSubRules).toEqual(state);
    expect(sanitizeEncodePresets([base])[0].defaultSubRules).toBeUndefined();
    expect(sanitizePresetPatch({ defaultSubRules: state }).defaultSubRules).toEqual(state);
  });
});

describe("critères d'une exception", () => {
  const conds = [{ kind: "contentKind" as const, value: "anime" }];

  it("« Tous » est impossible pour le seul critère", () => {
    expect(criterionOptions(conds, "contentKind")[0]).toMatchObject({ label: "Tous les types", disabled: true });
    expect(criterionOptions(conds, "resolution")[0]).toMatchObject({ label: "Tous", disabled: false });
  });

  it("ajoute, modifie et retire un critère ; null quand rien ne change", () => {
    const withRes = withCriterion(conds, "resolution", "1080p")!;
    expect(withRes).toEqual([...conds, { kind: "resolution", value: "1080p" }]);
    expect(withCriterion(withRes, "resolution", "720p")).toEqual([...conds, { kind: "resolution", value: "720p" }]);
    expect(withCriterion(withRes, "resolution", "")).toEqual(conds);
    expect(withCriterion(conds, "contentKind", "")).toBeNull();
    expect(withCriterion(conds, "contentKind", "anime")).toBeNull();
    expect(withCriterion(conds, "codec", null)).toBeNull();
  });

  it("une règle qui ne compte pas ne masque rien", () => {
    const rules = [
      { id: "a", enabled: true, conditions: conds, useful: false },
      { id: "b", enabled: true, conditions: conds, useful: true },
    ];
    expect(shadowedIndex(rules, 1)).toBe(0);
    expect(shadowedIndex(rules, 1, (r) => r.useful)).toBe(-1);
  });
});
