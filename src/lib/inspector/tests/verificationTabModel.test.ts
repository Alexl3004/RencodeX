import { describe, expect, it } from "vitest";
import type { AppFile, FileResult, VerifyCheck, VerifyReport } from "#lib/stores/types";
import { problems, problemText, resultFacts, verdict, verifyBatch } from "../verificationTabModel";

const ok: VerifyCheck = { id: "video_codec", status: "ok", expected: "hevc", actual: "hevc", message: "Codec conforme" };
const chapters: VerifyCheck = { id: "chapters", status: "failed", expected: "6", actual: "0", message: "Chapitres perdus" };
const quality: VerifyCheck = { id: "quality", status: "warning", expected: "≥ 90", actual: "VMAF 84.1", message: "Score bas" };
const rep = (...checks: VerifyCheck[]): VerifyReport => ({
  status: checks.some((c) => c.status === "failed") ? "failed" : checks.some((c) => c.status === "warning") ? "warning" : "ok", checks,
});
const file = (ep: string, verify: VerifyReport | null, title = "Monster") => ({
  path: `C:\\V\\${title}.${ep}.mkv`, filename: `${title}.${ep}.mkv`, cleaned: { title, season_episode: ep, year: "" }, result: verify ? { verify } : null,
}) as unknown as AppFile;

describe("onglet Vérification", () => {
  it("donne le verdict et les points à vérifier, échecs d'abord", () => {
    expect(verdict(rep(ok))).toEqual({ title: "Tout est conforme", note: "1 contrôle réussi sur 1" });
    const r = rep(ok, quality, chapters);
    expect(verdict(r)).toEqual({ title: "2 points à vérifier", note: "1 contrôle réussi sur 3" });
    expect(problems(r).map((c) => c.id)).toEqual(["chapters", "quality"]);
  });
  it("met la valeur attendue dans la phrase", () => {
    expect(problemText(chapters)).toBe("0, attendu 6");
    expect(problemText({ ...chapters, actual: "" })).toBe("Chapitres perdus");
  });
  it("résume le résultat en trois valeurs", () => {
    const r = { original_mb: 1000, encoded_mb: 460, encode_secs: 192, quality_metric: "vmaf", quality_score: 96.2, verify: rep(ok) } as unknown as FileResult;
    expect(resultFacts(r, 1440).map((f) => f.label)).toEqual(["54 % de moins", "Excellent", "Durée d'encodage"]);
    const heavy = resultFacts({ ...r, encoded_mb: 1200, quality_metric: undefined, quality_score: undefined } as unknown as FileResult, 0);
    expect(heavy.map((f) => [f.label, !!f.warn])).toEqual([["20 % de plus", true], ["Durée d'encodage", false]]);
  });
  it("range une saison : à vérifier, conformes, sans rapport", () => {
    const b = verifyBatch([file("S01E01", rep(ok)), file("S01E02", rep(ok, quality)), file("S01E03", rep(chapters)), file("S01E04", null)]);
    expect(b.title).toBe("2 fichiers à vérifier sur 4");
    expect(b.note).toBe("1 conforme, 1 sans rapport");
    expect(b.bad.map((l) => [l.name, l.text])).toEqual([
      ["S01E03", "1 échec : chapitres différents, 0, attendu 6"],
      ["S01E02", "1 avertissement : qualité trop basse, VMAF 84.1, attendu ≥ 90"],
    ]);
    expect(verifyBatch([file("S01E01", rep(ok)), file("S01E01", rep(ok), "Soul")]).good[1].name).toBe("Soul.S01E01.mkv");
  });
});
