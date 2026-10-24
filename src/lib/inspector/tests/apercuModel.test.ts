import { describe, it, expect } from "vitest";
import {
  countOutcomes, deltaPercent, describeActualSize, describeSize, isRenamed, localDuplicates,
  nameIssues, outputFileName, renameRows, renameRowsToText, sortAlerts, summarizeBatch,
  type ApercuAlert,
} from "#lib/inspector/apercuModel";
import type { BatchEstimate } from "#lib/stores/encoding/diskSpace";
import type { AppFile } from "#lib/stores/types";

const file = (over: Partial<AppFile> = {}): AppFile => ({
  path: "D:\\Films\\Dune.2021.mkv", filename: "Dune.2021.mkv", size_mb: 2048, duration_secs: 3600, fps: 24,
  audio_langs: [], sub_langs: [], streams: [], status: "ready",
  output_name: "Dune.2021.MULTI.x265", output_ext: ".mkv", sub_extract_status: "none", external_subs: [],
  ...over,
});

const MB = 1_048_576;
const est = (over: Partial<BatchEstimate> = {}): BatchEstimate => ({
  source_bytes: 2048 * MB, expected_bytes: 1024 * MB, worst_bytes: 1200 * MB, ratio: null, time: null, ...over,
});

describe("nom de sortie", () => {
  it("outputFileName concatène nom et extension", () => {
    expect(outputFileName(file())).toBe("Dune.2021.MULTI.x265.mkv");
  });
  it("isRenamed : insensible à la casse", () => {
    expect(isRenamed(file())).toBe(true);
    expect(isRenamed(file({ output_name: "dune.2021", output_ext: ".MKV" }))).toBe(false);
  });
});

describe("localDuplicates", () => {
  it("repère deux fichiers prêts visant le même nom (casse ignorée)", () => {
    const a = file({ path: "a", output_name: "Film.x265" });
    const b = file({ path: "b", output_name: "film.X265" });
    const c = file({ path: "c", output_name: "Autre" });
    expect([...localDuplicates([a, b, c])].sort()).toEqual(["a", "b"]);
  });
  it("ignore les fichiers non prêts et les noms vides", () => {
    const a = file({ path: "a", output_name: "X" });
    const done = file({ path: "b", output_name: "X", status: "done" });
    const e1 = file({ path: "c", output_name: "" });
    const e2 = file({ path: "d", output_name: "" });
    expect(localDuplicates([a, done, e1, e2]).size).toBe(0);
  });
});

describe("nameIssues", () => {
  const base = { duplicates: new Set<string>(), collisions: null, policy: "skip" as const };
  it("rien à signaler → table vide", () => {
    expect(nameIssues(["a"], base).size).toBe(0);
  });
  it("doublon local : bloqué en mode ignorer, numéroté en mode numéroter", () => {
    const dup = new Set(["a"]);
    expect(nameIssues(["a"], { ...base, duplicates: dup }).get("a")?.outcome).toBe("blocked");
    expect(nameIssues(["a"], { ...base, duplicates: dup, policy: "number" }).get("a")?.outcome).toBe("renamed");
  });
  it("fichier existant : écrasé en mode écraser, ignoré (bloqué) en mode ignorer", () => {
    const collisions = [{ job_id: "a", duplicate: false, already_exists: true }];
    const over = nameIssues(["a"], { ...base, collisions, policy: "overwrite" }).get("a");
    expect(over?.outcome).toBe("overwritten");
    expect(over?.label).toMatch(/écrasé/);
    expect(nameIssues(["a"], { ...base, collisions }).get("a")?.outcome).toBe("blocked");
  });
  it("sortie == source : reste bloquée même en mode écraser", () => {
    const collisions = [{ job_id: "D:\\a.mkv", duplicate: false, already_exists: true }];
    const outputPaths = new Map([["D:\\a.mkv", "d:/A.mkv"]]);
    const i = nameIssues(["D:\\a.mkv"], { ...base, collisions, outputPaths, policy: "overwrite" }).get("D:\\a.mkv");
    expect(i).toMatchObject({ outcome: "blocked", reason: "source" });
  });
  it("countOutcomes", () => {
    const m = nameIssues(["a", "b"], {
      ...base, duplicates: new Set(["a", "b"]), collisions: [{ job_id: "b", duplicate: false, already_exists: true }], policy: "number",
    });
    expect(countOutcomes(m)).toEqual({ blocked: 0, overwritten: 0, renamed: 2 });
  });
});

describe("taille", () => {
  it("deltaPercent", () => {
    expect(deltaPercent(1000, 430)).toBe("−57 %");
    expect(deltaPercent(1000, 1030)).toBe("+3 %");
    expect(deltaPercent(1000, 1000)).toBe("≈ 0 %");
    expect(deltaPercent(0, 10)).toBeNull();
  });
  it("describeSize : estimation disponible", () => {
    const v = describeSize(2048, est());
    expect(v.sourceLabel).toBe("2.00 GB");
    expect(v.outputLabel).toBe("≈ 1.00 GB");
    expect(v.deltaLabel).toBe("−50 %");
    expect(v.smaller).toBe(true);
    expect(v.worstLabel).toBe("jusqu'à 1.17 GB");
    expect(v.timeLabel).toBeNull();
  });
  it("describeSize : pas d'historique → pas de taille, mais la durée si connue", () => {
    const time = { expected_secs: 2700, pessimistic_secs: 3600, files_used: 5, exact_settings: true, jobs_counted: 1, jobs_skipped: 0 };
    const v = describeSize(2048, est({ expected_bytes: null, worst_bytes: null, time }));
    expect(v.outputLabel).toBeNull();
    expect(v.deltaLabel).toBeNull();
    expect(v.timeLabel).toBe("≈ 45 min");
  });
  it("describeSize : pire cas identique → masqué ; estimation nulle → vue vide", () => {
    expect(describeSize(2048, est({ worst_bytes: 1024 * MB })).worstLabel).toBeNull();
    expect(describeSize(2048, null).outputLabel).toBeNull();
  });
  it("describeActualSize : taille réelle d'un fichier terminé", () => {
    const v = describeActualSize(1000, 600);
    expect(v.deltaLabel).toBe("−40 %");
    expect(v.smaller).toBe(true);
    expect(v.worstLabel).toBeNull();
  });
});

describe("lot", () => {
  it("summarizeBatch", () => {
    const files = [
      file({ path: "a", size_mb: 1000, duration_secs: 100 }),
      file({ path: "b", size_mb: 500, duration_secs: 50, output_name: "Dune.2021", output_ext: ".mkv", filename: "Dune.2021.mkv" }),
      file({ path: "c", size_mb: 250, duration_secs: -1, status: "done" }),
    ];
    expect(summarizeBatch(files)).toEqual({
      count: 3, readyCount: 2, otherCount: 1, totalMb: 1750, readyMb: 1500, totalDurationSecs: 150, renamedCount: 2,
    });
  });
  it("renameRows + renameRowsToText", () => {
    const a = file({ path: "a", filename: "a.mkv", output_name: "A.x265", output_ext: ".mkv" });
    const b = file({ path: "b", filename: "b.mkv", output_name: "b", output_ext: ".mkv" });
    const c = file({ path: "c", filename: "c.mkv", output_name: "", status: "analysing" });
    const issues = nameIssues(["a"], { duplicates: new Set(["a"]), collisions: null, policy: "skip" });
    const rows = renameRows([a, b, c], issues);
    expect(rows.map((r) => [r.renamed, r.pending, r.issue?.outcome ?? null])).toEqual([
      [true, false, "blocked"], [false, false, null], [true, true, null],
    ]);
    expect(renameRowsToText(rows)).toBe("a.mkv → A.x265.mkv\nb.mkv → b.mkv\nc.mkv → (en attente)");
  });
});

describe("alertes", () => {
  it("sortAlerts : erreurs, puis avertissements, puis infos (ordre stable)", () => {
    const a = (id: string, tone: ApercuAlert["tone"]): ApercuAlert => ({ id, tone, text: id });
    expect(sortAlerts([a("i", "info"), a("w1", "warn"), a("e", "error"), a("w2", "warn")]).map((x) => x.id))
      .toEqual(["e", "w1", "w2", "i"]);
  });
});
