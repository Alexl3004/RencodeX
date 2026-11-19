import { describe, expect, it } from "vitest";
import { defaultAudioShadowedBy, factoryDefaultAudioRules, type DefaultAudioRule } from "../defaultAudio";

const r = (id: string, lang: string, when: DefaultAudioRule["when"] = {}, extra: Partial<DefaultAudioRule> = {}): DefaultAudioRule =>
  ({ id, enabled: true, when, pick: { lang }, ...extra });

describe("audio par défaut : règle rendue inutile", () => {
  it("les règles d'usine (chaîne de repli) n'ont aucune règle inutile", () => {
    const rules = factoryDefaultAudioRules();
    expect(rules.map((_, i) => defaultAudioShadowedBy(rules, i))).toEqual(rules.map(() => -1));
  });

  it("même piste visée, conditions plus larges avant : inutile", () => {
    const rules = [r("a", "jpn"), r("b", "jpn", { kind: "anime" })];
    expect(defaultAudioShadowedBy(rules, 1)).toBe(0);
  });

  it("doublon exact (listes de langues dans un autre ordre)", () => {
    const rules = [r("a", "fre", { audioInclude: ["eng", "fre"] }), r("b", "fre", { audioInclude: ["fre", "eng"] })];
    expect(defaultAudioShadowedBy(rules, 1)).toBe(0);
  });

  it("autre langue, autre région, conditions plus étroites avant, ou règle désactivée : utile", () => {
    expect(defaultAudioShadowedBy([r("a", "jpn"), r("b", "eng", { kind: "anime" })], 1)).toBe(-1);
    expect(defaultAudioShadowedBy([r("a", "fre", {}, { pick: { lang: "fre", region: "CA" } }), r("b", "fre")], 1)).toBe(-1);
    expect(defaultAudioShadowedBy([r("a", "jpn", { kind: "anime" }), r("b", "jpn")], 1)).toBe(-1);
    expect(defaultAudioShadowedBy([r("a", "jpn", {}, { enabled: false }), r("b", "jpn", { kind: "anime" })], 1)).toBe(-1);
  });
});
