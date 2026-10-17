import { describe, it, expect } from "vitest";
import { trackWarnings, titleSaysForced, type WarnTrack } from "../encoding/trackWarnings";

const t = (index: number, lang: string, o: Partial<WarnTrack> = {}): WarnTrack => ({
  index, lang, title: "", isDefault: false, isForced: false, ...o,
});
const label = (c: string) => c.toUpperCase();
const codes = (w: ReturnType<typeof trackWarnings>) => w.map((x) => x.code);

describe("trackWarnings", () => {
  it("rien à signaler sur un fichier propre", () => {
    const w = trackWarnings("audio", [t(1, "jpn", { isDefault: true }), t(2, "fre")], label);
    expect(w).toEqual([]);
  });

  it("aucune piste par défaut (audio)", () => {
    expect(codes(trackWarnings("audio", [t(1, "jpn"), t(2, "fre")], label))).toEqual(["no_default"]);
  });

  it("pas d'alerte « aucune par défaut » si la règle automatique décide, ni sans piste, ni en sous-titres", () => {
    expect(trackWarnings("audio", [t(1, "jpn")], label, { defaultIsAutomatic: true })).toEqual([]);
    expect(trackWarnings("audio", [], label)).toEqual([]);
    expect(trackWarnings("subtitle", [t(3, "fre")], label)).toEqual([]);
  });

  it("deux pistes forcées dans la même langue", () => {
    const w = trackWarnings("subtitle", [t(3, "fre", { isForced: true }), t(4, "fre", { isForced: true }), t(5, "eng", { isForced: true })], label);
    expect(codes(w)).toEqual(["duplicate_forced"]);
    expect(w[0].indexes).toEqual([3, 4]);
  });

  it("piste « Indéfini » incluse (und, vide)", () => {
    const w = trackWarnings("subtitle", [t(3, "und"), t(4, "")], label);
    expect(codes(w)).toEqual(["undefined_language"]);
    expect(w[0].indexes).toEqual([3, 4]);
  });

  it("sous-titre intitulé « forcé » sans drapeau", () => {
    const w = trackWarnings("subtitle", [t(3, "fre", { title: "Français (forcé)" }), t(4, "eng", { title: "Forced", isForced: true })], label);
    expect(codes(w)).toEqual(["unmarked_forced"]);
    expect(w[0].indexes).toEqual([3]);
  });

  it("l'heuristique de titre ne se déclenche pas à tort", () => {
    expect(titleSaysForced("Enforced peace")).toBe(false);
    expect(titleSaysForced("Forcés")).toBe(true);
    expect(titleSaysForced("FORCED")).toBe(true);
    expect(titleSaysForced(undefined)).toBe(false);
  });
});
