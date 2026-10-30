import { describe, it, expect, vi, beforeEach } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));

import type { EncodeJob, EncodeSummary, FileResult } from "../types";
import { reviewBeforeBatch, finishLibraryBatch } from "../encoding/libraryReviewFlow";
import { libraryReviewUi } from "../encoding/libraryReviewUi.svelte";
import { defaultLibrarySortConfig } from "../encoding/librarySort";

const job = (n: string, review: "before" | "after" | "off" = "before", o: Record<string, unknown> = {}): EncodeJob => ({
  input_path: `D:\\in\\${n}.mkv`, output_path: `D:\\out\\${n}.mkv`,
  library_sort: { config: { ...defaultLibrarySortConfig(), enabled: true, root: "D:\\B", review }, profile: "series", title: n, year: "", season_episode: "S01E01", file_mode: "auto", custom_dir: "", ...o },
} as EncodeJob);

const res = (n: string, ls?: FileResult["library_sort"]): FileResult => ({
  job_id: n, path: `D:\\in\\${n}.mkv`, output_path: `D:\\out\\${n}.mkv`, name: `${n}.mkv`, status: "ok",
  original_mb: 1, encoded_mb: 1, duration_secs: 1, encode_secs: 1, ...(ls ? { library_sort: ls } : {}),
} as FileResult);

const summaryOf = (files: FileResult[]) => ({ files, total_original_mb: 0, total_encoded_mb: 0, total_secs: 0 }) as EncodeSummary;
const log = vi.fn();

beforeEach(() => { invoke.mockReset(); log.mockReset(); libraryReviewUi.close(); });

/** Laisse le tableau s'ouvrir, puis répond comme l'utilisateur. */
async function answer(fn: (ui: NonNullable<typeof libraryReviewUi.current>) => void) {
  await vi.waitFor(() => expect(libraryReviewUi.current).not.toBeNull());
  fn(libraryReviewUi.current!);
}

describe("reviewBeforeBatch", () => {
  it("rien à trier : pas de tableau, le lot démarre", async () => {
    const off = job("a", "before", { file_mode: "off" });
    expect(await reviewBeforeBatch([off], log)).toBe(true);
    expect(invoke).not.toHaveBeenCalled();
    expect(libraryReviewUi.current).toBeNull();

    const disabled = job("b");
    disabled.library_sort.config.enabled = false;
    expect(await reviewBeforeBatch([disabled], log)).toBe(true);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("aperçu « off » pour tous : pas de tableau", async () => {
    invoke.mockResolvedValue({ status: "off" });
    expect(await reviewBeforeBatch([job("a")], log)).toBe(true);
    expect(libraryReviewUi.current).toBeNull();
  });

  it("valider : les cases décochées passent en « off », les autres gardent « auto »", async () => {
    invoke.mockImplementation(async (_c: string, { fileName }: { fileName: string }) => ({ status: "ok", dir: `D:\\B\\${fileName}` }));
    const jobs = [job("a"), job("b")];
    const p = reviewBeforeBatch(jobs, log);
    await answer((ui) => { expect(ui.phase).toBe("before"); expect(ui.rows).toHaveLength(2); ui.settle([jobs[0].input_path]); });
    expect(await p).toBe(true);
    expect(jobs.map((j) => j.library_sort.file_mode)).toEqual(["auto", "off"]);
    expect(libraryReviewUi.current).toBeNull();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("1 fichier exclu"), "info");
  });

  it("l'aperçu reçoit le job de tri et le nom du fichier de sortie", async () => {
    invoke.mockResolvedValue({ status: "ok", dir: "D:\\B" });
    const j = job("a");
    const sent = j.library_sort; // le job de tri est remplacé (et non muté) si la case est décochée
    const p = reviewBeforeBatch([j], log);
    await answer((ui) => ui.settle([]));
    await p;
    expect(invoke).toHaveBeenCalledWith("preview_library_path", { job: sent, fileName: "a.mkv" });
    expect(sent.file_mode).toBe("auto");
    expect(j.library_sort.file_mode).toBe("off");
  });

  it("annuler : le lot ne démarre pas, aucun job modifié", async () => {
    invoke.mockResolvedValue({ status: "ok", dir: "D:\\B" });
    const jobs = [job("a")];
    const p = reviewBeforeBatch(jobs, log);
    await answer((ui) => ui.settle(null));
    expect(await p).toBe(false);
    expect(jobs[0].library_sort.file_mode).toBe("auto");
  });

  it("aperçu en erreur : le lot démarre quand même, avec un avertissement", async () => {
    invoke.mockRejectedValue("boom");
    expect(await reviewBeforeBatch([job("a")], log)).toBe(true);
    expect(libraryReviewUi.current).toBeNull();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("boom"), "warn");
  });

  it("un dossier imposé est aussi proposé, même si le tri global est désactivé", async () => {
    invoke.mockResolvedValue({ status: "ok", dir: "D:\\Perso" });
    const j = job("a", "before", { file_mode: "custom", custom_dir: "D:\\Perso" });
    j.library_sort.config.enabled = false;
    const p = reviewBeforeBatch([j], log);
    await answer((ui) => ui.settle([j.input_path]));
    expect(await p).toBe(true);
    expect(invoke).toHaveBeenCalled();
  });
});

describe("finishLibraryBatch", () => {
  const pending = (n: string) => res(n, { outcome: "pending", dir: `D:\\B\\${n}`, message: "attente" });

  it("« before » : rien (le tri a déjà eu lieu)", async () => {
    const jobs = [job("a", "before")];
    const u = await finishLibraryBatch(summaryOf([res("a", { outcome: "moved", message: "m" })]), jobs, log);
    expect(u.size).toBe(0);
    expect(libraryReviewUi.current).toBeNull();
  });

  it("« off » : récapitulatif en lecture seule, rien d'appelé", async () => {
    const jobs = [job("a", "off")];
    const u = await finishLibraryBatch(summaryOf([res("a", { outcome: "moved", dir: "D:\\B", target: "D:\\B\\a.mkv", message: "m" })]), jobs, log);
    expect(u.size).toBe(0);
    expect(libraryReviewUi.current?.phase).toBe("recap");
    expect(libraryReviewUi.current?.rows).toHaveLength(1);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("« off » après un récap de lancement : pas de second récap si tout s'est bien passé", async () => {
    const jobs = [job("a", "off")];
    const ok = summaryOf([res("a", { outcome: "moved", dir: "D:\\B", target: "D:\\B\\a.mkv", message: "m" })]);
    await finishLibraryBatch(ok, jobs, log, { startRecapShown: true });
    expect(libraryReviewUi.current).toBeNull();
  });

  it("« off » après un récap de lancement : un échec reste montré", async () => {
    const jobs = [job("a", "off")];
    const ko = summaryOf([res("a", { outcome: "failed", message: "rangement impossible" })]);
    await finishLibraryBatch(ko, jobs, log, { startRecapShown: true });
    expect(libraryReviewUi.current?.phase).toBe("recap");
  });

  it("« off » sans aucun tri : pas de fenêtre", async () => {
    await finishLibraryBatch(summaryOf([res("a")]), [job("a", "off")], log);
    expect(libraryReviewUi.current).toBeNull();
  });

  it("« after » : déplace seulement les lignes cochées, via la commande Rust", async () => {
    const jobs = [job("a", "after"), job("b", "after")];
    const summary = summaryOf([pending("a"), pending("b")]);
    invoke.mockResolvedValue([{ key: jobs[0].input_path, result: { outcome: "moved", dir: "D:\\B\\a", target: "D:\\B\\a\\a.mkv", message: "a : rangé." } }]);
    const p = finishLibraryBatch(summary, jobs, log);
    await answer((ui) => { expect(ui.phase).toBe("after"); ui.settle([jobs[0].input_path]); });
    const u = await p;

    expect(invoke).toHaveBeenCalledTimes(1);
    const [cmd, args] = invoke.mock.calls[0];
    expect(cmd).toBe("apply_library_sort");
    expect(args.moves).toHaveLength(1);
    expect(args.moves[0]).toMatchObject({ key: jobs[0].input_path, output_path: "D:\\out\\a.mkv", name: "a.mkv" });
    // jamais de dossier de destination envoyé : Rust le recalcule
    expect(JSON.stringify(args)).not.toContain("D:\\\\B\\\\a\\\\");

    expect(u.get(jobs[0].input_path)?.outcome).toBe("moved");
    expect(u.get(jobs[1].input_path)?.outcome).toBe("kept");
  });

  it("« after » : fermer sans valider laisse tout dans le dossier de sortie", async () => {
    const jobs = [job("a", "after")];
    const p = finishLibraryBatch(summaryOf([pending("a")]), jobs, log);
    await answer((ui) => ui.settle(null));
    const u = await p;
    expect(invoke).not.toHaveBeenCalled();
    expect(u.get(jobs[0].input_path)?.outcome).toBe("kept");
  });

  it("« after » : erreur de la commande = rien n'a bougé, signalé en échec", async () => {
    const jobs = [job("a", "after")];
    invoke.mockRejectedValue("disque plein");
    const p = finishLibraryBatch(summaryOf([pending("a")]), jobs, log);
    await answer((ui) => ui.settle([jobs[0].input_path]));
    const u = await p;
    expect(u.get(jobs[0].input_path)?.outcome).toBe("failed");
    expect(log).toHaveBeenCalledWith(expect.stringContaining("disque plein"), "error");
  });

  it("« after » sans fichier en attente : pas de fenêtre", async () => {
    const u = await finishLibraryBatch(summaryOf([res("a")]), [job("a", "after")], log);
    expect(u.size).toBe(0);
    expect(libraryReviewUi.current).toBeNull();
  });
});
