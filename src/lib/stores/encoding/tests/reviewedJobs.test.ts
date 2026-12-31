import { describe, expect, it } from "vitest";
import { ReviewedJobs } from "../reviewedJobs";
import type { EncodeJob } from "../../types";

const job = (path: string, over: Partial<EncodeJob> = {}) =>
  ({ job_id: "1", input_path: path, output_path: `D:\\out\\${path}.mkv`, crf: 24, source_action: "keep", ...over }) as EncodeJob;

describe("relancer un fichier annulé sans rouvrir la revue (ALE-161)", () => {
  const seen = new ReviewedJobs();
  // À la revue, l'utilisateur a choisi un autre dossier pour ce lot.
  seen.remember([job("a"), job("b")], [job("a", { output_path: "E:\\a.mkv" }), job("b")], "skip", { summary: false });

  it("inchangé : repart avec les choix validés et le nouvel identifiant", () => {
    const r = seen.find([job("a", { job_id: "9" })], "skip");
    expect(r?.jobs[0]).toMatchObject({ job_id: "9", output_path: "E:\\a.mkv" });
    expect(r?.extras).toEqual({ summary: false });
  });
  it("réglage changé, fichier jamais vu ou autre politique : la revue s'ouvre", () => {
    expect(seen.find([job("a", { crf: 28 })], "skip")).toBeNull();
    expect(seen.find([job("a"), job("c")], "skip")).toBeNull();
    expect(seen.find([job("a")], "overwrite")).toBeNull();
    expect(seen.find([], "skip")).toBeNull();
  });
});
