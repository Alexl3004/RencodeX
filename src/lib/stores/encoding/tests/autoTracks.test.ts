import { describe, expect, it } from "vitest";
import {
  AUTO_TRACKS_ID, cleanLangs, cloneTrackRulesState, defaultTrackRules, sanitizeTrackRulesState, trackRulesForPreset, moveTrackRule, pickTrackRule, previewTrackAssignments,
  readTrackRules, resolveTrackSelection, sameTrackRules, sanitizeTrackRules, trackRuleSelection,
  trackOriginSummary, trackRuleShadowedBy, trackRulesElement, type TrackPreviewFile, type TrackRule,
} from "../autoTracks";
import { sanitizeAutoFallback, sanitizeAutoRules, serializeAutoRules, sourceInfo } from "../autoPreset";
import type { ProfileKey } from "../contentProfiles";
import { sanitizeEncodePresets, sanitizePresetPatch } from "#lib/stores/prefs/persistence";
import type { StreamInfo } from "#lib/stores/types";

const video1080: StreamInfo = { index: 0, codec_type: "video", codec_name: "hevc", language: "", width: 1920, height: 1080 };
const streams: StreamInfo[] = [
  video1080,
  { index: 1, codec_type: "audio", codec_name: "aac", language: "jpn" },
  { index: 2, codec_type: "subtitle", codec_name: "ass", language: "fre" },
];

const rules = defaultTrackRules();

describe("règles de pistes : choix de la règle", () => {
  it("animé → audio japonais + sous-titres français ; série → audio anglais + français", () => {
    expect(trackRuleSelection(streams, "anime", rules, true)).toEqual({ ruleIndex: 0, audio: ["jpn"], subs: ["fre"] });
    expect(trackRuleSelection(streams, "series", rules, true)).toEqual({ ruleIndex: 1, audio: ["eng", "fre"], subs: ["fre"] });
  });

  it("type inconnu, type non couvert ou interrupteur coupé : aucune règle", () => {
    expect(trackRuleSelection(streams, null, rules, true).ruleIndex).toBe(-1);
    expect(trackRuleSelection(streams, "movie", rules, true).ruleIndex).toBe(-1);
    expect(trackRuleSelection(streams, "anime", rules, false)).toEqual({ ruleIndex: -1, audio: null, subs: null });
  });

  it("le type est exact : « Série d'animation » n'est pas « Série »", () => {
    expect(trackRuleSelection(streams, "animation_series", rules, true).ruleIndex).toBe(-1);
  });

  it("règle désactivée, sans effet ou sans condition : sautée", () => {
    const list: TrackRule[] = [
      { id: "off", enabled: false, conditions: [{ kind: "contentKind", value: "anime" }], audio: ["eng"], subs: null },
      { id: "noop", enabled: true, conditions: [{ kind: "contentKind", value: "anime" }], audio: null, subs: null },
      { id: "none", enabled: true, conditions: [], audio: ["ger"], subs: null },
      { id: "ok", enabled: true, conditions: [{ kind: "contentKind", value: "anime" }], audio: null, subs: ["eng"] },
    ];
    expect(pickTrackRule(sourceInfo(streams, "anime"), list)).toBe(3);
    // La règle ne fixe que les sous-titres : l'audio reste à la sélection globale.
    expect(trackRuleSelection(streams, "anime", list, true)).toEqual({ ruleIndex: 3, audio: null, subs: ["eng"] });
  });

  it("toutes les conditions doivent être vraies (type ET résolution)", () => {
    const list: TrackRule[] = [
      { id: "a", enabled: true, conditions: [{ kind: "contentKind", value: "movie" }, { kind: "resolution", value: "2160p" }], audio: ["eng"], subs: null },
      { id: "b", enabled: true, conditions: [{ kind: "contentKind", value: "movie" }, { kind: "resolution", value: "1080p" }], audio: ["fre"], subs: null },
    ];
    expect(trackRuleSelection(streams, "movie", list, true)).toMatchObject({ ruleIndex: 1, audio: ["fre"] });
  });

  it("le résultat est une copie : le modifier ne touche pas la règle", () => {
    const sel = trackRuleSelection(streams, "anime", rules, true);
    sel.audio!.push("eng");
    expect(rules[0].audio).toEqual(["jpn"]);
  });
});

describe("règles de pistes : priorité manuel > règle > global", () => {
  const global = new Set(["fre", "eng"]);

  it("un choix manuel l'emporte sur la règle", () => {
    expect(resolveTrackSelection(new Set(["eng"]), ["jpn"], global)).toEqual({ langs: new Set(["eng"]), origin: "manual" });
  });
  it("sans choix manuel, la règle l'emporte sur la sélection globale", () => {
    expect(resolveTrackSelection(undefined, ["jpn"], global)).toEqual({ langs: new Set(["jpn"]), origin: "rule" });
  });
  it("une règle qui ne garde aucune langue s'applique quand même (liste vide ≠ pas de règle)", () => {
    expect(resolveTrackSelection(undefined, [], global)).toEqual({ langs: new Set(), origin: "rule" });
  });
  it("ni choix manuel ni règle : sélection globale", () => {
    expect(resolveTrackSelection(undefined, null, global)).toEqual({ langs: global, origin: "global" });
  });
});

describe("règles de pistes : aperçu", () => {
  const files: TrackPreviewFile[] = [
    { path: "anime.mkv", filename: "anime.mkv", streams },
    { path: "serie.mkv", filename: "serie.mkv", streams },
    { path: "film.mkv", filename: "film.mkv", streams },
  ];
  const kinds: Record<string, ProfileKey> = { "anime.mkv": "anime", "serie.mkv": "series", "film.mkv": "movie" };
  const keyOf = (f: TrackPreviewFile) => kinds[f.path];

  it("donne la règle et l'origine de chaque type de piste", () => {
    const manual = (path: string, kind: string) => path === "serie.mkv" && kind === "subs";
    const out = previewTrackAssignments(files, rules, keyOf, manual, true);
    expect(out.map(({ ruleIndex, audio, subs }) => ({ ruleIndex, audio, subs }))).toEqual([
      { ruleIndex: 0, audio: "rule", subs: "rule" },
      { ruleIndex: 1, audio: "rule", subs: "manual" },
      { ruleIndex: -1, audio: "global", subs: "global" },
    ]);
  });

  it("interrupteur coupé : seules les sélections manuelles et globales", () => {
    const out = previewTrackAssignments(files, rules, keyOf, (p) => p === "anime.mkv", false);
    expect(out.map((o) => [o.ruleIndex, o.audio, o.subs])).toEqual([
      [-1, "manual", "manual"], [-1, "global", "global"], [-1, "global", "global"],
    ]);
  });
});

describe("règles de pistes : édition", () => {
  it("signale une règle masquée par une règle plus générale placée avant", () => {
    const list: TrackRule[] = [
      { id: "a", enabled: true, conditions: [{ kind: "contentKind", value: "anime" }], audio: ["jpn"], subs: null },
      { id: "b", enabled: true, conditions: [{ kind: "contentKind", value: "anime" }, { kind: "resolution", value: "1080p" }], audio: ["fre"], subs: null },
    ];
    expect(trackRuleShadowedBy(list, 1)).toBe(0);
    expect(trackRuleShadowedBy(moveTrackRule(list, 1, 0), 1)).toBe(-1);
    expect(trackRuleShadowedBy([{ ...list[0], enabled: false }, list[1]], 1)).toBe(-1);
  });

  it("déplace une règle (indices hors bornes ignorés)", () => {
    expect(moveTrackRule(rules, 0, 1).map((r) => r.id)).toEqual(["tracks-series", "tracks-anime"]);
    expect(moveTrackRule(rules, 0, 5).map((r) => r.id)).toEqual(["tracks-anime", "tracks-series"]);
  });

  it("compare deux listes, null et [] distincts", () => {
    expect(sameTrackRules(defaultTrackRules(), defaultTrackRules())).toBe(true);
    const changed = defaultTrackRules();
    changed[0].subs = null;
    expect(sameTrackRules(changed, defaultTrackRules())).toBe(false);
    changed[0].subs = [];
    expect(sameTrackRules(changed, [{ ...changed[0], subs: null }, changed[1]])).toBe(false);
  });

  it("nettoie les langues : minuscules, sans doublon ni vide", () => {
    expect(cleanLangs([" JPN", "jpn", "", 3, "fre"])).toEqual(["jpn", "fre"]);
    expect(cleanLangs("jpn")).toBeNull();
    expect(cleanLangs([])).toEqual([]);
  });
});

describe("règles de pistes : enregistrement dans auto_preset_rules", () => {
  it("aller-retour, sans gêner les règles de préréglage ni le « Sinon »", () => {
    const presetRules = sanitizeAutoRules([{ id: "p", enabled: true, conditions: [{ kind: "codec", value: "hevc" }], presetId: "remux" }])!;
    const json = [...serializeAutoRules(presetRules, "quality"), trackRulesElement({ enabled: true, rules })];
    const roundTrip = JSON.parse(JSON.stringify(json));
    expect(sanitizeAutoRules(roundTrip)).toEqual(presetRules);
    expect(sanitizeAutoFallback(roundTrip)).toBe("quality");
    expect(readTrackRules(roundTrip)).toEqual({ enabled: true, rules });
    expect((json.at(-1) as { id: string }).id).toBe(AUTO_TRACKS_ID);
  });

  it("préférences d'avant la fonctionnalité : null (l'appelant prend les règles par défaut)", () => {
    expect(readTrackRules([{ id: "p", enabled: true, conditions: [{ kind: "codec", value: "hevc" }], presetId: "remux" }])).toBeNull();
    expect(readTrackRules(undefined)).toBeNull();
  });

  it("écarte les entrées invalides et rend les ids uniques", () => {
    const out = sanitizeTrackRules([
      null,
      { id: "x", conditions: [{ kind: "contentKind", value: "pas-un-type" }], audio: ["jpn"] },
      { id: "y", conditions: [{ kind: "contentKind", value: "anime" }], audio: "jpn", subs: ["FRE"] },
      { id: "y", enabled: false, conditions: [{ kind: "resolution", value: "720p" }], audio: [], subs: null },
    ]);
    expect(out).toEqual([
      { id: "y", enabled: true, conditions: [{ kind: "contentKind", value: "anime" }], audio: null, subs: ["fre"] },
      { id: "y_", enabled: false, conditions: [{ kind: "resolution", value: "720p" }], audio: [], subs: null },
    ]);
  });

  it("interrupteur absent ou non booléen : coupé", () => {
    expect(readTrackRules([{ tracks: true, rules: [] }])).toEqual({ enabled: false, rules: [] });
  });
});

describe("règles de pistes : origine affichée", () => {
  it("un seul fichier, ou tous pareils : libellé long", () => {
    expect(trackOriginSummary([{ origin: "rule", ruleIndex: 0 }])).toBe("Règle de pistes 1");
    expect(trackOriginSummary([{ origin: "manual", ruleIndex: 2 }, { origin: "manual", ruleIndex: -1 }])).toBe("Choisie à la main");
    expect(trackOriginSummary([{ origin: "global", ruleIndex: -1 }])).toBe("Sélection globale");
  });
  it("plusieurs origines : comptées, règles d'abord", () => {
    expect(trackOriginSummary([
      { origin: "global", ruleIndex: -1 },
      { origin: "rule", ruleIndex: 1 },
      { origin: "manual", ruleIndex: 0 },
      { origin: "rule", ruleIndex: 0 },
      { origin: "rule", ruleIndex: 1 },
    ])).toBe("Règle 1 (1) · règle 2 (2) · à la main (1) · globale (1)");
  });
  it("aucun fichier : vide", () => {
    expect(trackOriginSummary([])).toBe("");
  });
});

describe("règles de pistes propres à un préréglage", () => {
  const global = { enabled: true, rules: defaultTrackRules() };
  const own = { enabled: true, rules: [{ id: "f", enabled: true, conditions: [{ kind: "contentKind" as const, value: "movie" }], audio: ["eng"], subs: null }] };

  it("un fichier suit les règles de son préréglage s'il en embarque, sinon les globales", () => {
    expect(trackRulesForPreset({ trackRules: own }, global)).toBe(own);
    expect(trackRulesForPreset({}, global)).toBe(global);
    expect(trackRulesForPreset(null, global)).toBe(global);
  });

  it("des règles de préréglage coupées l'emportent aussi (le préréglage dit « pas de règles »)", () => {
    const off = { enabled: false, rules: defaultTrackRules() };
    const t = trackRulesForPreset({ trackRules: off }, global);
    expect(trackRuleSelection(streams, "anime", t.rules, t.enabled).ruleIndex).toBe(-1);
  });

  it("relit les règles d'un préréglage ; invalide → absent", () => {
    expect(sanitizeTrackRulesState(JSON.parse(JSON.stringify(own)))).toEqual(own);
    expect(sanitizeTrackRulesState({ rules: "x" })).toEqual({ enabled: false, rules: [] });
    expect(sanitizeTrackRulesState(undefined)).toBeUndefined();
    expect(sanitizeTrackRulesState([])).toBeUndefined();
  });

  it("copie profonde", () => {
    const c = cloneTrackRulesState(own);
    c.rules[0].audio!.push("fre");
    expect(own.rules[0].audio).toEqual(["eng"]);
  });

  it("survit à l'enregistrement d'un préréglage créé et d'un patch d'intégré", () => {
    const base = { id: "enc_custom_1", label: "Animés", crf: 22, preset: "p5", videoMode: "encode" };
    const [p] = sanitizeEncodePresets([{ ...base, trackRules: own }]);
    expect(p.trackRules).toEqual(own);
    expect(sanitizeEncodePresets([base])[0].trackRules).toBeUndefined();
    expect(sanitizePresetPatch({ trackRules: own }).trackRules).toEqual(own);
    expect("trackRules" in sanitizePresetPatch({ crf: 20 })).toBe(false);
  });
});
