import { describe, expect, it } from "vitest";
import { addMeasure, findMeasure, parseMeasures } from "../measuredSize";
import { fileEstimate, type EstimateSettings } from "../outputEstimate";

const s: EstimateSettings = { videoMode: "encode", crf: 28, preset: "p5", videoCodec: "hevc" };
const average = { expected: 0.22, pessimistic: 0.4, sessions_used: 0, files_used: 1, exact_settings: true };

describe("tailles mesurées (ALE-148)", () => {
  it("l'essai remplace la moyenne pour ce fichier et ces réglages seulement", () => {
    const list = addMeasure([], "a.mkv", 200, s, 212, "sample");
    const e = fileEstimate(200, s, average, findMeasure(list, "a.mkv", 200, s));
    expect(e).toMatchObject({ kind: "encode", expectedMb: 212, measured: "sample" });
    expect(e?.kind === "encode" && Math.round(e.gainPct)).toBe(6);
    expect(findMeasure(list, "b.mkv", 200, s)).toBeNull();
    // Autre CQ : déduit de CE fichier (213 → ≈ 168), pas de la moyenne.
    expect(findMeasure(list, "a.mkv", 200, { ...s, crf: 30 })).toMatchObject({ from: "near", outMb: expect.closeTo(168.3, 0) });
    expect(findMeasure(list, "a.mkv", 200, { ...s, videoCodec: "h264" })).toBeNull();
    expect(findMeasure(list, "a.mkv", 150, s)).toBeNull(); // source remplacée depuis
  });
  it("l'encodage complet gagne sur l'essai, dans les deux ordres", () => {
    const first = addMeasure(addMeasure([], "a", 200, s, 212, "sample"), "a", 200, s, 176, "encode");
    expect(findMeasure(first, "a", 200, s)?.outMb).toBe(176);
    expect(findMeasure(addMeasure(first, "a", 200, s, 190, "sample"), "a", 200, s)?.outMb).toBe(176);
  });
  it("une mesure vaut aussi pour une source compacte, sans moyenne", () => {
    const m = { path: "a", sourceMb: 200, key: "", outMb: 150, from: "sample" as const };
    expect(fileEstimate(200, s, null, m)).toMatchObject({ kind: "encode", expectedMb: 150 });
  });
  it("une moyenne d'un seul fichier est un ordre de grandeur", () => {
    expect(fileEstimate(200, s, average)).toMatchObject({ rough: true });
    expect(fileEstimate(200, s, { ...average, files_used: 4 })).toMatchObject({ rough: false });
  });
  it("la copie et un stockage abîmé sont ignorés", () => {
    expect(addMeasure([], "a", 200, { ...s, videoMode: "copy" }, 200, "encode")).toEqual([]);
    expect(parseMeasures("{")).toEqual([]);
    expect(parseMeasures('[{"path":1}]')).toEqual([]);
  });
});
