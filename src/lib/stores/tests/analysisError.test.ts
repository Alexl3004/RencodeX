import { describe, it, expect, vi, beforeEach } from "vitest";

const answers = new Map<string, unknown>();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args: Record<string, unknown>) => {
    if (cmd === "analyze_file") {
      const a = answers.get(args.path as string);
      return a instanceof Error ? Promise.reject(a.message) : Promise.resolve(a);
    }
    if (cmd === "clean_filename") {
      return Promise.resolve({ title: "T", year: "", season_episode: "", edition: "", resolution: "", source: "", hdr: "", provider: "", audio_tags: "", suggested: "" });
    }
    return Promise.resolve(undefined);
  }),
}));

import { filesStore } from "../files/files.store.svelte";
import { explainAnalysisError, fileFailure, isUnreadable, unreadableNotice } from "../encoding/analysisError";
import { fileStateActions } from "#lib/fileTable/contextActions";

const ctx = { encoding: false, paused: false, canMoveFirst: false };
const good = (path: string) => ({ path, filename: path.split("/").pop(), size_mb: 100, duration_secs: 60, fps: 24, audio_langs: ["fre"], sub_langs: [], streams: [], hdr_format: "" });

describe("explainAnalysisError", () => {
  it("traduit les causes connues et garde le message d'origine", () => {
    const of = (raw: string, path?: string) => explainAnalysisError(raw, path).message;
    expect(of("ffprobe n'a pas pu lire le fichier : [mov] moov atom not found")).toContain("incomplète");
    expect(of("ffprobe n'a pas pu lire le fichier : x.mkv: Invalid data found when processing input")).toContain("abîmé");
    expect(of("ffprobe n'a pas pu lire le fichier : x.mkv: Permission denied")).toContain("refuse l'accès");
    expect(of("ffprobe n'a pas pu lire le fichier : x.mkv: No such file or directory")).toContain("introuvable");
    expect(of("ffprobe error: program not found")).toContain("ffprobe");
    expect(explainAnalysisError("bizarre").raw).toBe("bizarre");
  });

  it("ne prend pas le nom du dossier pour la cause", () => {
    const path = "D:\\corrupt\\x.mkv";
    expect(explainAnalysisError(`ffprobe n'a pas pu lire le fichier : ${path}: Permission denied`, path).message).toContain("refuse l'accès");
    expect(explainAnalysisError(`lecture impossible : ${path}`, path).message).toBe("Cette vidéo n'a pas pu être lue.");
  });

  it("reste distinct d'un encodage raté", () => {
    expect(isUnreadable({ status: "error" })).toBe(true);
    expect(isUnreadable({ status: "error", error_msg: "" })).toBe(false);
    expect(fileFailure({ path: "a", status: "ready" })).toBeNull();
    expect(fileStateActions({ status: "error" }, ctx).map((a) => a.id)).toEqual(["retry-analysis", "error-view"]);
    expect(fileStateActions({ status: "error", error_msg: "x" }, ctx).map((a) => a.id)).toEqual(["retry", "error-view", "error-copy"]);
  });

  it("annonce les fichiers écartés du lot", () => {
    expect(unreadableNotice(0)).toBe("");
    expect(unreadableNotice(1)).toBe("1 fichier illisible ne sera pas encodé");
    expect(unreadableNotice(3)).toBe("3 fichiers illisibles ne seront pas encodés");
  });
});

describe("retryAnalysis", () => {
  beforeEach(() => { answers.clear(); filesStore.clearSession(); });

  it("relit le fichier à sa place, ou lui rend son erreur", async () => {
    answers.set("/v/a.mkv", new Error("moov atom not found"));
    answers.set("/v/b.mkv", good("/v/b.mkv"));
    await filesStore.addFiles(["/v/a.mkv", "/v/b.mkv"]);
    expect(filesStore.files[0]).toMatchObject({ status: "error", analysis_error: "moov atom not found" });

    await filesStore.retryAnalysis(["/v/a.mkv", "/v/b.mkv"]);
    expect(filesStore.files.map((f) => f.status)).toEqual(["error", "ready"]);

    answers.set("/v/a.mkv", good("/v/a.mkv"));
    await filesStore.retryAnalysis(["/v/a.mkv"]);
    expect(filesStore.files.map((f) => [f.path, f.status])).toEqual([["/v/a.mkv", "ready"], ["/v/b.mkv", "ready"]]);
    expect(filesStore.files[0].analysis_error).toBeUndefined();
  });
});
