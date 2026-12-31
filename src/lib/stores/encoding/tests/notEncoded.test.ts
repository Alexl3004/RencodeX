import { describe, expect, it } from "vitest";
import { collisionItems, notEncodedPaths, type PreflightJob } from "#lib/stores/encoding/preflight";

const job = (n: string) => ({ job_id: n, input_path: `D:\\in\\${n}.mp4`, output_path: `D:\\out\\${n}.mkv` }) as PreflightJob;
const taken = [{ job_id: "a", duplicate: false, already_exists: true }] as Parameters<typeof collisionItems>[0];

describe("fichiers que le lot n'encodera pas (ALE-158)", () => {
  it("sortie déjà là : hors du compte avec « Ignorer », comptée avec « Numéroter » et « Écraser »", () => {
    const jobs = [job("a"), job("b")];
    expect([...notEncodedPaths(collisionItems(taken, jobs, "skip"))]).toEqual(["D:\\in\\a.mp4"]);
    expect(notEncodedPaths(collisionItems(taken, jobs, "number")).size).toBe(0);
    expect(notEncodedPaths(collisionItems(taken, jobs, "overwrite")).size).toBe(0);
  });
  it("dossier inutilisable : ses fichiers ne comptent pas", () => {
    expect([...notEncodedPaths([{ id: "output_dir", severity: "error", title: "", lines: [], more: 0, paths: ["x"] }])]).toEqual(["x"]);
  });
});
