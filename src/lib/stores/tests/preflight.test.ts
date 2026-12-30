import { describe, it, expect } from "vitest";
import {
  buildPreflight, collisionItems, collisionOutcome, worstLevel, needsAttention, attentionCount, MAX_LINES,
  type PreflightJob, type OutputCollisionReport,
} from "#lib/stores/encoding/preflight";
import type { DiskCheckReport } from "#lib/stores/encoding/diskSpace";

const job = (id: string, input: string, output: string): PreflightJob => ({ job_id: id, input_path: input, output_path: output });
const col = (id: string, duplicate: boolean, already_exists: boolean): OutputCollisionReport => ({ job_id: id, duplicate, already_exists });

const disk = (level: DiskCheckReport["level"], extra: Partial<DiskCheckReport> = {}): DiskCheckReport => ({
  level, ratio: null, margin_bytes: 0, unreadable_inputs: 0, time: null,
  volumes: [{ volume: "D:", dir: "D:\\Out", free_bytes: 10, jobs: 1, source_bytes: 5, expected_bytes: 4, worst_bytes: 5, level }],
  ...extra,
});

describe("collisionOutcome (miroir de effective_collision)", () => {
  it("collisionOutcome (miroir de effective_collision)", () => {
    // sans collision : rien
    {
      expect(collisionOutcome("skip", col("a", false, false), false)).toBeNull();
    }
    // ignorer : tout bloque
    {
      expect(collisionOutcome("skip", col("a", false, true), false)?.outcome).toBe("blocked");
      expect(collisionOutcome("skip", col("a", true, false), false)?.outcome).toBe("blocked");
    }
    // numéroter : rien ne bloque
    {
      expect(collisionOutcome("number", col("a", true, true), true)?.outcome).toBe("renamed");
    }
    // écraser : l'existant est remplacé, un doublon du lot reste refusé, une vidéo d'origine est gardée (numéroté)
    {
      expect(collisionOutcome("overwrite", col("a", false, true), false)?.outcome).toBe("overwritten");
      expect(collisionOutcome("overwrite", col("a", true, false), false)).toEqual({ outcome: "blocked", reason: "duplicate" });
      expect(collisionOutcome("overwrite", col("a", false, true), true)).toEqual({ outcome: "renamed", reason: "source" });
      expect(collisionOutcome("overwrite", col("a", true, true), true)).toEqual({ outcome: "renamed", reason: "source" });
    }
  });
});

describe("collisionItems (revue : changement de politique)", () => {
  it("recalcule l'avis pour la nouvelle politique", () => {
    const jobs = [job("a", "D:/in/A.mkv", "D:/out/A.mkv")];
    const cols = [col("a", false, true)];
    expect(collisionItems(cols, jobs, "number").map((i) => i.id)).toEqual(["renamed"]);
    expect(collisionItems(cols, jobs, "overwrite")).toMatchObject([{ id: "overwrite", severity: "warn", lines: ["A.mkv"] }]);
    expect(collisionItems(cols, jobs, "skip").map((i) => i.id)).toEqual(["blocked"]);
    expect(collisionItems(null, jobs, "overwrite")).toEqual([]);
    // Ré-encodage relancé : l'ancienne copie est remplacée même si le lot « ignore » les sorties existantes.
    const again = jobs.map((j) => ({ ...j, replace_output: true }));
    expect(collisionItems(cols, again, "skip")).toMatchObject([{ id: "replace_copy", lines: ["A.mkv"] }]);
    expect(collisionItems(cols, again, "skip")[0].note).toMatch(/pas l'original/);
  });

  it("« Écraser » ne remplace jamais une vidéo d'origine de la file, et ne dit plus « pas l'original » sans le savoir", () => {
    // clip.mkv vise clip.mp4, qui est la source d'un autre fichier du lot, puis d'un fichier hors du lot.
    const mkv = job("a", "D:\\v\\clip.mkv", "D:\\v\\clip.mp4");
    const mp4 = job("b", "D:\\v\\clip.mp4", "D:\\v\\clip (1).mp4");
    const cols = [col("a", false, true)];
    for (const items of [collisionItems(cols, [mkv, mp4], "overwrite"), collisionItems(cols, [mkv], "overwrite", ["d:/v/CLIP.mp4"])]) {
      expect(items).toMatchObject([{ id: "renamed", lines: ["clip.mp4"] }]);
      expect(items[0].note).toMatch(/vidéo d'origine/);
    }
    // Fichier inconnu : remplacé, mais annoncé à la Corbeille et sans prétendre que ce n'est pas un original.
    expect(collisionItems(cols, [mkv], "overwrite")).toMatchObject([{ id: "overwrite", note: expect.stringContaining("Corbeille") }]);
    expect(collisionItems(cols, [mkv], "overwrite")[0].note).not.toMatch(/original/);
  });
});

describe("buildPreflight", () => {
  const jobs = [job("a", "D:\\in\\A.mkv", "D:\\out\\A.mkv"), job("b", "D:\\in\\B.mkv", "D:\\out\\B.mkv")];

  it("buildPreflight", () => {
    // tout va bien (ou rien n'a pu être vérifié) : niveau ok, aucun constat
    {
      expect(buildPreflight({ disk: disk("ok"), collisions: [], jobs, policy: "skip" })).toEqual({ level: "ok", items: [] });
      expect(buildPreflight({ disk: null, collisions: null, jobs, policy: "skip" }).level).toBe("ok");
    }
    // disque insuffisant = erreur ; juste ou illisible = avertissement
    {
      expect(buildPreflight({ disk: disk("insufficient"), collisions: [], jobs, policy: "skip" }).level).toBe("error");
      expect(buildPreflight({ disk: disk("tight"), collisions: [], jobs, policy: "skip" }).level).toBe("warn");
      expect(buildPreflight({ disk: disk("unknown"), collisions: [], jobs, policy: "skip" }).level).toBe("warn");
    }
    // sources illisibles : avertissement avec les noms
    {
      const r = buildPreflight({ disk: disk("ok", { unreadable_inputs: 2, unreadable_names: ["x.mkv", "y.mkv"] }), collisions: [], jobs, policy: "skip" });
      expect(r.items[0]).toMatchObject({ id: "unreadable", severity: "warn", lines: ["x.mkv", "y.mkv"] });
    }
    // ignorer + sortie existante : le fichier n'est pas encodé (erreur)
    {
      const r = buildPreflight({ disk: null, collisions: [col("a", false, true)], jobs, policy: "skip" });
      expect(r.level).toBe("error");
      expect(r.items[0].title).toBe("1 fichier ne sera pas encodé");
      expect(r.items[0].lines[0]).toContain("A.mkv");
    }
    // écraser + sortie existante : avertissement (remplacement)
    {
      const r = buildPreflight({ disk: null, collisions: [col("a", false, true)], jobs, policy: "overwrite" });
      expect(r.level).toBe("warn");
      expect(r.items[0]).toMatchObject({ id: "overwrite", lines: ["A.mkv"] });
    }
    // numéroter : simple information, pas d'alerte
    {
      const r = buildPreflight({ disk: null, collisions: [col("a", false, true)], jobs, policy: "number" });
      expect(r.level).toBe("info");
      expect(needsAttention(r.level)).toBe(false);
    }
    // sortie identique à la source : numérotée même en mode écraser
    {
      const same = [job("a", "D:/media/A.mkv", "d:\\MEDIA\\a.mkv")];
      const r = buildPreflight({ disk: null, collisions: [col("a", false, true)], jobs: same, policy: "overwrite" });
      expect(r.items[0]).toMatchObject({ id: "renamed", severity: "info" });
      expect(r.items[0].note).toContain("vidéo d'origine");
    }
    // limite les lignes et compte le reste
    {
      const many = Array.from({ length: 7 }, (_, i) => job(`j${i}`, `D:\\in\\${i}.mkv`, `D:\\out\\${i}.mkv`));
      const r = buildPreflight({ disk: null, collisions: many.map((j) => col(j.job_id, false, true)), jobs: many, policy: "skip" });
      expect(r.items[0].lines).toHaveLength(MAX_LINES);
      expect(r.items[0].more).toBe(7 - MAX_LINES);
      expect(r.items[0].title).toBe("7 fichiers ne seront pas encodés");
    }
    // ignore une collision dont le job est inconnu
    {
      expect(buildPreflight({ disk: null, collisions: [col("zzz", true, false)], jobs, policy: "skip" }).items).toEqual([]);
    }
  });
});

describe("niveaux", () => {
  it("worstLevel / attentionCount", () => {
    expect(worstLevel([])).toBe("ok");
    expect(worstLevel(["info", "error", "warn"])).toBe("error");
    const r = buildPreflight({
      disk: disk("tight"), collisions: [col("a", false, true)],
      jobs: [job("a", "D:\\i\\A.mkv", "D:\\o\\A.mkv")], policy: "number",
    });
    expect(attentionCount(r)).toBe(1); // disque ; la numérotation n'est qu'une info
  });
});

describe("outputDirItems (dossiers de sortie)", () => {
  const dirReport = (dir: string, status: string, blocks: boolean) => ({ dir, status, message: `msg ${status}`, blocks });
  it("dossier inutilisable → erreur avec les fichiers concernés ; absent → information", () => {
    const jobs = [
      job("a", "D:/in/A.mkv", "Q:/bad|dir/A.mkv"),
      job("b", "D:/in/B.mkv", "Q:/bad|dir/B.mkv"),
      job("c", "D:/in/C.mkv", "E:/neuf/C.mkv"),
      job("d", "D:/in/D.mkv", "E:/ok/D.mkv"),
    ];
    const r = buildPreflight({
      disk: null, collisions: [], jobs, policy: "skip",
      outputDirs: [dirReport("Q:/bad|dir", "invalid_name", true), dirReport("E:/neuf", "missing", false), dirReport("E:/ok", "ok", false)],
    });
    expect(r.level).toBe("error");
    expect(r.items[0]).toMatchObject({
      id: "output_dir", severity: "error",
      title: "2 fichiers ne pourront pas être écrits : dossier de sortie inutilisable",
      lines: ["Q:/bad|dir — msg invalid_name"], paths: ["D:/in/A.mkv", "D:/in/B.mkv"],
    });
    expect(r.items[1]).toMatchObject({ id: "output_dir_create", severity: "info", lines: ["E:/neuf"], paths: ["D:/in/C.mkv"] });
    expect(r.items).toHaveLength(2);
  });
  it("non vérifié ou tout va bien → aucun constat", () => {
    const jobs = [job("a", "D:/in/A.mkv", "E:/ok/A.mkv")];
    expect(buildPreflight({ disk: null, collisions: [], jobs, policy: "skip", outputDirs: null }).items).toEqual([]);
    expect(buildPreflight({ disk: null, collisions: [], jobs, policy: "skip", outputDirs: [dirReport("E:/ok", "ok", false)] }).items).toEqual([]);
  });
});
