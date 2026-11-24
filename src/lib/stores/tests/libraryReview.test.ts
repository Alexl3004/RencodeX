import { describe, it, expect } from "vitest";
import type { EncodeJob, EncodeSummary, FileResult, LibraryPreview } from "../types";
import {
  afterRows, baseName, beforeRows, dirName, excludeUnchecked, leftInPlace, movesFor, patchResult, patchSummary,
  recapCounts, recapRows, withOutputPaths,
} from "../encoding/libraryReview";
import { defaultLibrarySortConfig } from "../encoding/librarySort";

const job = (n: string, o: Partial<EncodeJob> = {}): EncodeJob => ({
  input_path: `D:\\in\\${n}.mkv`, output_path: `D:\\out\\${n}.mkv`,
  library_sort: { config: { ...defaultLibrarySortConfig(), enabled: true, root: "D:\\Biblio" }, profile: "series", title: n, year: "", season_episode: "S01E01", file_mode: "auto", custom_dir: "" },
  ...o,
} as EncodeJob);

const result = (n: string, o: Partial<FileResult> = {}): FileResult => ({
  job_id: n, path: `D:\\in\\${n}.mkv`, output_path: `D:\\out\\${n}.mkv`, name: `${n}.mkv`, status: "ok",
  original_mb: 1, encoded_mb: 1, duration_secs: 1, encode_secs: 1, ...o,
} as FileResult);

const ok = (dir: string): LibraryPreview => ({ status: "ok", dir, path: `${dir}\\x.mkv` });

describe("chemins", () => {
  it("baseName / dirName, séparateurs Windows et POSIX", () => {
    expect(baseName("D:\\out\\a.mkv")).toBe("a.mkv");
    expect(baseName("/out/a.mkv")).toBe("a.mkv");
    expect(dirName("D:\\out\\a.mkv")).toBe("D:\\out");
    expect(dirName("/out/a.mkv")).toBe("/out");
    expect(dirName("a.mkv")).toBe("");
  });
});

describe("beforeRows", () => {
  it("prêt = coché et sélectionnable ; bloqué = non coché, non sélectionnable, avec la raison ; off = absent", () => {
    const rows = beforeRows([
      { job: job("a"), preview: ok("D:\\Biblio\\Séries\\A") },
      { job: job("b"), preview: { status: "kept", reason: "aucune racine" } },
      { job: job("c"), preview: { status: "off" } },
    ]);
    expect(rows.map((r) => r.key)).toEqual(["D:\\in\\a.mkv", "D:\\in\\b.mkv"]);
    expect(rows[0]).toMatchObject({ name: "a.mkv", from: "D:\\out", to: "D:\\Biblio\\Séries\\A", state: "ready", checked: true, selectable: true });
    expect(rows[1]).toMatchObject({ state: "blocked", checked: false, selectable: false, note: "aucune racine", to: "" });
  });
});

describe("excludeUnchecked", () => {
  it("excludeUnchecked", () => {
    // passe en « off » les jobs décochés, pour ce lot seulement
    {
      const jobs = [job("a"), job("b"), job("c")];
      const rows = beforeRows(jobs.map((j) => ({ job: j, preview: ok("D:\\B") })));
      const n = excludeUnchecked(jobs, rows, new Set([jobs[0].input_path]));
      expect(n).toBe(2);
      expect(jobs.map((j) => j.library_sort.file_mode)).toEqual(["auto", "off", "off"]);
      // le reste du job de tri est intact
      expect(jobs[1].library_sort.config.enabled).toBe(true);
      expect(jobs[1].library_sort.title).toBe("b");
    }
    // tout coché : rien ne change ; ligne bloquée jamais touchée ; jobs hors tableau ignorés
    {
      const jobs = [job("a"), job("b")];
      const rows = beforeRows([
        { job: jobs[0], preview: ok("D:\\B") },
        { job: jobs[1], preview: { status: "kept", reason: "x" } },
      ]);
      expect(excludeUnchecked(jobs, rows, new Set([jobs[0].input_path]))).toBe(0);
      expect(jobs.every((j) => j.library_sort.file_mode === "auto")).toBe(true);
    }
  });
});

describe("fin de lot", () => {
  const pending = (n: string, dir = `D:\\Biblio\\${n}`) => result(n, { library_sort: { outcome: "pending", dir, message: "attente" } });

  it("fin de lot", () => {
    // afterRows : uniquement les « pending », cochées par défaut
    {
      const rows = afterRows([pending("a"), result("b"), result("c", { library_sort: { outcome: "moved", message: "ok" } })]);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ key: "D:\\in\\a.mkv", name: "a.mkv", from: "D:\\out", to: "D:\\Biblio\\a", checked: true, selectable: true });
    }
    // movesFor : seulement pending ET cochés, avec le job de tri d'origine
    {
      const jobs = [job("a"), job("b"), job("c")];
      const results = [pending("a"), pending("b"), result("c", { library_sort: { outcome: "moved", message: "m" } })];
      const moves = movesFor(jobs, results, new Set([jobs[0].input_path, jobs[2].input_path]));
      expect(moves).toHaveLength(1);
      expect(moves[0]).toMatchObject({ key: jobs[0].input_path, output_path: "D:\\out\\a.mkv", name: "a.mkv" });
      expect(moves[0].job).toBe(jobs[0].library_sort);
    }
    // movesFor : résultat sans job correspondant ignoré
    {
      expect(movesFor([], [pending("a")], new Set(["D:\\in\\a.mkv"]))).toEqual([]);
    }
    // recapRows : rangé / laissé / échec, jamais les « pending »
    {
      const rows = recapRows([
        result("a", { library_sort: { outcome: "moved", dir: "D:\\B\\A", target: "D:\\B\\A\\a.mkv", message: "m" } }),
        result("b", { library_sort: { outcome: "kept", message: "b : non rangé (racine)." } }),
        result("c", { library_sort: { outcome: "failed", message: "c : impossible." } }),
        pending("d"),
        result("e"),
      ]);
      expect(rows.map((r) => [r.name, r.state])).toEqual([["a.mkv", "moved"], ["b.mkv", "kept"], ["c.mkv", "failed"]]);
      expect(rows.every((r) => !r.selectable && !r.checked)).toBe(true);
      expect(rows[0].to).toBe("D:\\B\\A");
      expect(rows[1].note).toContain("racine");
      expect(recapCounts(rows)).toEqual({ moved: 1, kept: 1, failed: 1 });
    }
    // recapRows : signale un fichier renuméroté
    {
      const [r] = recapRows([result("a", { library_sort: { outcome: "moved", dir: "D:\\B", target: "D:\\B\\a (1).mkv", message: "m" } })]);
      expect(r.note).toContain("a (1).mkv");
    }
    // leftInPlace : résultat « kept » avec le nom du fichier
    {
      const r = leftInPlace(result("a"), "non validé");
      expect(r.outcome).toBe("kept");
      expect(r.message).toContain("a.mkv");
    }
  });
});

describe("patchSummary / patchResult", () => {
  it("patchSummary / patchResult", () => {
    // remplace le résultat de tri et suit le fichier déplacé, sans muter l'original
    {
      const a = pendingResult();
      const summary = { files: [a, result("b")], total_original_mb: 0, total_encoded_mb: 0, total_secs: 0 } as EncodeSummary;
      const next = patchSummary(summary, new Map([[a.path, { outcome: "moved" as const, target: "D:\\B\\a.mkv", message: "ok" }]]));
      expect(next.files[0].library_sort?.outcome).toBe("moved");
      expect(next.files[0].output_path).toBe("D:\\B\\a.mkv");
      expect(next.files[1]).toBe(summary.files[1]);
      expect(summary.files[0].library_sort?.outcome).toBe("pending");
      expect(summary.files[0].output_path).toBe("D:\\out\\a.mkv");
    }
    // non rangé : output_path inchangé
    {
      const a = pendingResult();
      const r = patchResult(a, new Map([[a.path, { outcome: "kept" as const, message: "k" }]]));
      expect(r.output_path).toBe("D:\\out\\a.mkv");
      expect(r.library_sort?.outcome).toBe("kept");
    }
    // clé inconnue : même objet
    {
      const a = pendingResult();
      expect(patchResult(a, new Map())).toBe(a);
    }
  });

  function pendingResult() {
    return result("a", { library_sort: { outcome: "pending", dir: "D:\\B", message: "p" } });
  }
});

describe("withOutputPaths", () => {
  it("recopie le chemin de sortie absent du résumé Rust, sans écraser un chemin déjà connu", () => {
    const a = result("a", { output_path: undefined });
    const b = result("b");
    const c = result("c", { output_path: undefined });
    const out = withOutputPaths({ files: [a, b, c] } as EncodeSummary, new Map([[a.path, "E:/lib/a.mkv"], [b.path, "E:/autre.mkv"]]));
    expect(out.files.map((r) => r.output_path)).toEqual(["E:/lib/a.mkv", b.output_path, undefined]);
  });
});
