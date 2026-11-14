// Dossier de sortie par fichier : logique pure, construction du job, brouillon multi-sélection.
import { describe, expect, it } from "vitest";
import { assignFileOutputDir, canSetFileOutputDir, cleanDir, effectiveOutputDir } from "../files/outputDir";
import { buildEncodeJob } from "../encoding/jobBuilder";
import { aggregateOutputDirs, hasPending } from "#lib/inspector/configModel";
import { appliedFields, applyConfig, canApply, hasApplicableChanges, type ConfigApplyActions } from "#lib/inspector/configApply";
import type { AppFile } from "../types";

const file = (o: Partial<AppFile> = {}): AppFile => ({
  path: "C:\\v\\a.mkv", filename: "a.mkv", size_mb: 1, duration_secs: 60, fps: 24,
  audio_langs: [], sub_langs: [], streams: [], status: "ready", output_name: "a", output_ext: ".mkv",
  sub_extract_status: "none", external_subs: [], ...o,
});

describe("outputDir (pur)", () => {
  it("outputDir (pur)", () => {
    // cleanDir : espaces retirés, vide = null
    {
      expect(cleanDir("  D:\\out  ")).toBe("D:\\out");
      expect(cleanDir("   ")).toBeNull();
      expect(cleanDir(undefined)).toBeNull();
    }
    // effectiveOutputDir : le sien sinon le global
    {
      expect(effectiveOutputDir(file({ output_dir: "E:\\x" }), "D:\\g")).toBe("E:\\x");
      expect(effectiveOutputDir(file(), "D:\\g")).toBe("D:\\g");
      expect(effectiveOutputDir(file({ output_dir: " " }), "D:\\g")).toBe("D:\\g");
    }
    // assignFileOutputDir : pose, retire, ignore les fichiers non éligibles et compte les changements
    {
      const a = file({ path: "a" }), b = file({ path: "b", status: "done" }), c = file({ path: "c", output_dir: "E:\\x" });
      const set = assignFileOutputDir([a, b, c], ["a", "b", "c"], "F:\\y");
      expect(set.changed).toBe(2); // b (terminé) ignoré
      expect(set.files.map((f) => f.output_dir ?? null)).toEqual(["F:\\y", null, "F:\\y"]);
      const reset = assignFileOutputDir(set.files, ["a", "c"], null);
      expect(reset.changed).toBe(2);
      expect(reset.files.every((f) => !("output_dir" in f))).toBe(true);
      expect(assignFileOutputDir([a], ["a"], null).changed).toBe(0); // déjà par défaut
    }
    // même règle d'éligibilité que le préréglage
    {
      for (const s of ["pending", "ready", "analysing"] as const) expect(canSetFileOutputDir(file({ status: s }))).toBe(true);
      for (const s of ["encoding", "queued", "done"] as const) expect(canSetFileOutputDir(file({ status: s }))).toBe(false);
    }
  });
});

describe("buildEncodeJob : dossier propre au fichier", () => {
  const eff: any = { crf: 20, container: "mkv", audioCodecRules: {}, defaultAudioRules: { movie: [], series: [], anime: [] } };
  const build = (f: AppFile) => buildEncodeJob({
    file: f, jobId: "j", outputDir: "D:\\out\\", eff, subtitleCodecRules: {} as any,
    selections: { audioLangs: [], subLangs: [], audioOverrides: {}, subOverrides: {}, trackEdits: undefined }, global: {} as any,
  });
  it("buildEncodeJob : dossier propre au fichier", () => {
    // sans dossier propre : le dossier global
    { expect(build(file()).output_path).toBe("D:\\out\\a.mkv"); }
    // avec dossier propre : il l'emporte (séparateur final toléré), le nom reste celui du fichier
    {
      expect(build(file({ output_dir: "E:\\films\\" })).output_path).toBe("E:\\films\\a.mkv");
    }
    // dossier propre vide : retour au global
    { expect(build(file({ output_dir: "  " })).output_path).toBe("D:\\out\\a.mkv"); }
  });
});

describe("Configuration multi : dossier de sortie dans le brouillon", () => {
  it("Configuration multi : dossier de sortie dans le brouillon", () => {
    // brouillon : un dossier ou null (global) compte comme modification
    {
      expect(hasPending({})).toBe(false);
      expect(hasPending({ outputDirOverride: "E:\\x" })).toBe(true);
      expect(hasPending({ outputDirOverride: null })).toBe(true);
      expect(hasApplicableChanges({ outputDirOverride: null })).toBe(true);
      expect(appliedFields({ outputDirOverride: "E:\\x" })).toEqual(["dossier de sortie"]);
    }
    // valeurs actuelles agrégées : « distincts » si les dossiers diffèrent
    {
      const agg = aggregateOutputDirs([file({ path: "a" }), file({ path: "b", output_dir: "E:\\x" }), file({ path: "c" })], (d) => d ?? "Par défaut");
      expect(agg.values).toEqual([null, "E:\\x"]);
      expect(agg.isDistinct).toBe(true);
    }
    // applyConfig écrit le dossier fichier par fichier ; un fichier en cours est ignoré
    {
      const calls: [string[], string | null][] = [];
      const actions = { setFileOutputDir: (p: string[], d: string | null) => calls.push([p, d]) } as unknown as ConfigApplyActions;
      const files = [file({ path: "a" }), file({ path: "b", status: "encoding" })];
      const r = applyConfig(files, { outputDirOverride: "E:\\x" }, actions);
      expect(calls).toEqual([[["a"], "E:\\x"]]);
      expect(r.applied).toHaveLength(1);
      expect(r.skipped).toHaveLength(1);
      expect(canApply(files, { outputDirOverride: "E:\\x" }).ok).toBe(true);
    }
  });
});
