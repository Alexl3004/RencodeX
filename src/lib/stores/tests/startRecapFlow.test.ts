import { describe, it, expect, vi, beforeEach } from "vitest";

const invoke = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invoke(...a) }));

import type { EncodeJob, SourceAction } from "../types";
import { confirmBatchStart } from "../encoding/startRecapFlow";
import { startRecapUi } from "../encoding/startRecapUi.svelte";
import { defaultLibrarySortConfig } from "../encoding/librarySort";

const job = (n: string, review: "before" | "after" | "off" = "before", o: Record<string, unknown> = {}): EncodeJob => ({
  job_id: n, input_path: `D:\\in\\${n}.mkv`, output_path: `D:\\out\\${n}.mkv`,
  video_mode: "encode", video_codec: "hevc", crf: 19, preset: "p6", container: "mkv", duration_secs: 100,
  verify_enabled: false, source_action: "keep", source_move_dir: "", quality_metric: "none", size_guard_mode: "off",
  library_sort: { config: { ...defaultLibrarySortConfig(), enabled: true, root: "D:\\B", review }, profile: "series", title: n, year: "", season_episode: "S01E01", file_mode: "auto", custom_dir: "" },
  ...o,
} as unknown as EncodeJob);

const ctx = (jobs: EncodeJob[]) => ({ sizes: new Map(jobs.map((j) => [j.input_path, 700])), policy: "skip" as const });
const log = vi.fn();

/** Commandes Tauri simulées : tout est indisponible sauf ce que le test précise. */
function backend(over: Record<string, (a: any) => unknown> = {}) {
  invoke.mockImplementation(async (cmd: string, args: any) => {
    if (over[cmd]) return over[cmd](args);
    if (cmd === "preview_library_path") return { status: "ok", dir: `D:\\B\\${args.fileName}` };
    throw new Error("indisponible");
  });
}

beforeEach(() => { invoke.mockReset(); log.mockReset(); startRecapUi.close(); });

/** Laisse le récap s'ouvrir, puis répond comme l'utilisateur. */
async function answer(fn: (ui: NonNullable<typeof startRecapUi.current>) => void) {
  await vi.waitFor(() => expect(startRecapUi.current).not.toBeNull());
  fn(startRecapUi.current!);
}

describe("destination et nom modifiés pendant la revue", () => {
  const preview = { preview_library_path: ({ job: ls, fileName }: any) =>
    ls.file_mode === "custom" ? { status: "ok", dir: ls.custom_dir } : ls.config.enabled ? { status: "ok", dir: `D:\\B\\${fileName}` } : { status: "off" } };

  it("le lot part avec le dossier imposé et le nouveau nom, sans toucher l'autre fichier", async () => {
    backend(preview);
    const jobs = [job("a"), job("b")];
    let fresh = [job("a"), job("b")];
    const p = confirmBatchStart(jobs, { ...ctx(jobs), liveJobs: () => fresh }, log);
    const key = jobs[0].input_path;
    await answer((ui) => {
      const before = ui.liveEncode!().get(key)!;
      fresh = [job("a", "before", { output_path: "D:\\out\\Renommé.mkv" }), job("b")];
      fresh[0].library_sort = { ...fresh[0].library_sort, file_mode: "custom", custom_dir: "E:\\Perso" };
      const now = ui.liveEncode!().get(key)!;
      expect(now).toMatchObject({ outputName: "Renommé.mkv", outputDir: "D:\\out", libraryDir: "E:\\Perso" });
      expect(now.key).not.toBe(before.key);
      ui.settle({ libraryKept: new Set(jobs.map((j) => j.input_path)), sources: new Map() });
    });
    expect(await p).not.toBeNull();
    expect(jobs[0].output_path).toBe("D:\\out\\Renommé.mkv");
    expect(jobs[0].library_sort).toMatchObject({ file_mode: "custom", custom_dir: "E:\\Perso" });
    expect(jobs[1].library_sort.file_mode).toBe("auto");
    expect(jobs[1].output_path).toBe("D:\\out\\b.mkv");
  });

  it("un nom changé seul est repris, et le contrôle rend le rangement recalculé", async () => {
    backend(preview);
    const jobs = [job("a")];
    let fresh = [job("a")];
    const p = confirmBatchStart(jobs, { ...ctx(jobs), liveJobs: () => fresh }, log);
    await vi.waitFor(() => expect(startRecapUi.current).not.toBeNull());
    const ui = startRecapUi.current!;
    fresh = [job("a", "before", { output_path: "D:\\out\\Neuf.mkv" })];
    const res = await ui.recheck!("skip");
    startRecapUi.setRecheck(res);
    expect(startRecapUi.current!.library?.get(jobs[0].input_path)?.to).toBe("D:\\B\\Neuf.mkv");
    ui.settle({ libraryKept: new Set([jobs[0].input_path]), sources: new Map() });
    await p;
    expect(jobs[0].output_path).toBe("D:\\out\\Neuf.mkv");
  });

  it("un fichier non rangé peut recevoir un dossier de bibliothèque", async () => {
    backend(preview);
    const off = () => { const j = job("a"); j.library_sort.config.enabled = false; return j; };
    const jobs = [off()];
    const fresh = [off()];
    fresh[0].library_sort = { ...fresh[0].library_sort, file_mode: "custom", custom_dir: "E:\\Perso" };
    const p = confirmBatchStart(jobs, { ...ctx(jobs), liveJobs: () => fresh }, log);
    await answer((ui) => ui.settle({ libraryKept: new Set([jobs[0].input_path]), sources: new Map() }));
    await p;
    expect(jobs[0].library_sort.file_mode).toBe("custom");
  });
});

describe("dossier de sortie changé pendant la revue", () => {
  it("les noms sont revérifiés dans le dossier choisi, contre toutes les vidéos de la file", async () => {
    const jobs = [job("clip")];
    jobs[0].output_path = "D:\\out\\clip.mp4";
    jobs[0].library_sort.file_mode = "off";
    backend({ check_output_collisions: (a: any) => a.jobs
      .filter((j: any) => j.output_path === "D:\\in\\clip.mp4")
      .map((j: any) => ({ job_id: j.job_id, duplicate: false, already_exists: true })) });
    const p = confirmBatchStart(jobs, { ...ctx(jobs), policy: "overwrite", queuePaths: ["D:\\in\\clip.mkv", "D:\\in\\clip.mp4"] }, log);
    await vi.waitFor(() => expect(startRecapUi.current).not.toBeNull());
    const ui = startRecapUi.current!;
    expect(ui.preflight?.items).toEqual([]);
    startRecapUi.setOutputItems((await ui.outputsFor!({ libraryKept: new Set(), outputDir: "D:\\in" }, "overwrite"))!);
    expect(startRecapUi.current!.preflight?.items).toMatchObject([{ id: "renamed", lines: ["clip.mp4"] }]);
    ui.settle(null);
    await p;
  });
});

describe("confirmBatchStart", () => {
  it("confirmBatchStart", async () => {
    const resetBeforeTest = () => {
      invoke.mockReset(); log.mockReset(); startRecapUi.close();
    };
    // aucun job : pas de récap, le lot démarre
    {
      resetBeforeTest();
      expect(await confirmBatchStart([], ctx([]), log)).toEqual({});
      expect(startRecapUi.current).toBeNull();
    }
    // le récap s'ouvre même sans tri en bibliothèque, avec les lignes et les réglages
    {
      resetBeforeTest();
      backend();
      const jobs = [job("a")];
      jobs[0].library_sort.file_mode = "off";
      const p = confirmBatchStart(jobs, ctx(jobs), log);
      await answer((ui) => {
        expect(ui.rows).toHaveLength(1);
        expect(ui.rows[0]).toMatchObject({ outputName: "a.mkv", sizeMb: 700, library: null });
        expect(ui.options.map((o) => o.id)).toEqual(["verify", "quality", "sizeGuard", "exists"]);
        ui.settle({ libraryKept: new Set(), sources: new Map() });
      });
      expect(await p).not.toBeNull();
      expect(invoke).not.toHaveBeenCalledWith("preview_library_path", expect.anything());
    }
    // notifications et synthèse de la revue : rendues à l'appelant telles quelles (rien dans les jobs)
    {
      resetBeforeTest();
      backend();
      const jobs = [job("a")];
      jobs[0].library_sort.file_mode = "off";
      const p = confirmBatchStart(jobs, ctx(jobs), log);
      await answer((ui) => ui.settle({ libraryKept: new Set(), sources: new Map(), notify: { native: false, discord: false }, summary: true }));
      expect(await p).toEqual({ notify: { native: false, discord: false }, summary: true, nvencAcknowledged: [] });
    }
    // pistes modifiées pendant la revue : la colonne les lit en direct, le lot part avec elles
    {
      resetBeforeTest();
      backend();
      const streams = [{ index: 0, codec_type: "video", language: "und", codec_name: "h264" }, { index: 1, codec_type: "audio", language: "und", codec_name: "aac" }];
      // Piste décochée à la main au départ (sans ça, le repli du backend la garderait de toute façon).
      const jobs = [job("a", "before", { streams, audio_langs: [], track_edits: { "1": { included: false } } })];
      jobs[0].library_sort.file_mode = "off";
      let langs: string[] = [];
      let edits: Record<string, unknown> = { "1": { included: false } };
      const liveJobs = () => [job("a", "before", { streams, audio_langs: langs, track_edits: edits, source_action: "trash" })];
      const p = confirmBatchStart(jobs, { ...ctx(jobs), liveJobs }, log);
      await answer((ui) => {
        expect(ui.rows[0].tracks.audioKept).toBe(0);
        langs = ["und"];
        edits = {};
        expect(ui.liveTracks?.().get(jobs[0].input_path)?.audioKept).toBe(1);
        ui.settle({ libraryKept: new Set(), sources: new Map() });
      });
      expect(await p).not.toBeNull();
      expect(jobs[0].audio_langs).toEqual(["und"]);
      expect(jobs[0].source_action).toBe("keep"); // seuls les champs de pistes sont repris
    }
    // annuler : le lot ne démarre pas, aucun job modifié
    {
      resetBeforeTest();
      backend();
      const jobs = [job("a")];
      const p = confirmBatchStart(jobs, ctx(jobs), log);
      await answer((ui) => ui.settle(null));
      expect(await p).toBeNull();
      expect(jobs[0].library_sort.file_mode).toBe("auto");
      expect(jobs[0].source_action).toBe("keep");
      expect(log).toHaveBeenCalledWith(expect.stringContaining("Lot annulé"), "info");
    }
    // valider : cases décochées exclues du tri, sort des sources appliqué, vérification activée
    {
      resetBeforeTest();
      backend();
      const jobs = [job("a"), job("b")];
      const p = confirmBatchStart(jobs, ctx(jobs), log);
      await answer((ui) => {
        expect(ui.rows.every((r) => r.library?.selectable && r.libraryEditable)).toBe(true);
        ui.settle({
          libraryKept: new Set([jobs[0].input_path]),
          sources: new Map<string, SourceAction>([[jobs[1].input_path, "trash"]]),
        });
      });
      expect(await p).not.toBeNull();
      expect(jobs.map((j) => j.library_sort.file_mode)).toEqual(["auto", "off"]);
      expect(jobs.map((j) => j.source_action)).toEqual(["keep", "trash"]);
      expect(jobs.map((j) => j.verify_enabled)).toEqual([false, true]);
      expect(log).toHaveBeenCalledWith(expect.stringContaining("1 fichier exclu"), "info");
      expect(log).toHaveBeenCalledWith(expect.stringContaining("Sort de la source modifié pour 1 fichier"), "info");
      expect(log).toHaveBeenCalledWith(expect.stringContaining("Vérification activée pour 1 fichier"), "info");
    }
    // espace disque en direct : les choix en cours sont appliqués à une copie, les jobs du lot ne bougent pas
    {
      resetBeforeTest();
      const sent: any[][] = [];
      const report = (insufficient: boolean) => ({
        level: insufficient ? "insufficient" : "ok", ratio: null, margin_bytes: 0, unreadable_inputs: 0, unreadable_names: [], time: null,
        volumes: [{ volume: "D:", dir: "D:\out", jobs: 1, source_bytes: 1e9, expected_bytes: 5e8, worst_bytes: 6e8,
          free_bytes: insufficient ? 1e6 : 1e12, level: insufficient ? "insufficient" : "ok" }],
      });
      let insufficient = false;
      backend({ check_disk_space: (a: any) => { sent.push(a.jobs); return report(insufficient); } });
      const jobs = [job("a"), job("b")];
      const p = confirmBatchStart(jobs, ctx(jobs), log);
      await vi.waitFor(() => expect(startRecapUi.current).not.toBeNull());
      const ui = startRecapUi.current!;
      insufficient = true;
      const items = await ui.diskFor!({ libraryKept: new Set([jobs[0].input_path]), excluded: new Set([jobs[1].input_path]) });
      expect(sent.at(-1)!.map((j) => [j.input_path, j.library_sort.file_mode])).toEqual([[jobs[0].input_path, "auto"]]);
      expect(items?.map((i) => [i.id, i.severity])).toEqual([["disk", "error"]]);
      expect(jobs.map((j) => j.library_sort.file_mode)).toEqual(["auto", "auto"]);
      // case décochée : le fichier part en `file_mode: "off"` dans la copie envoyée au contrôle
      await ui.diskFor!({ libraryKept: new Set() });
      expect(sent.at(-1)!.map((j) => j.library_sort.file_mode)).toEqual(["off", "off"]);
      // le constat remplace l'ancien à sa place, et disparaît quand tout va bien
      startRecapUi.setDiskItems(items!);
      expect(startRecapUi.current!.preflight?.items[0]).toMatchObject({ id: "disk", severity: "error" });
      expect(startRecapUi.current!.preflight?.level).toBe("error");
      startRecapUi.setDiskItems([]);
      expect(startRecapUi.current!.preflight?.items.some((i) => i.id === "disk")).toBe(false);
      ui.settle({ libraryKept: new Set(), sources: new Map() });
      expect(await p).not.toBeNull();
      expect(sent).toHaveLength(3); // ouverture + deux recalculs, aucun contrôle après « Lancer »
    }
    // contrôle impossible pendant la revue : `null`, le constat affiché reste
    {
      resetBeforeTest();
      backend();
      const jobs = [job("a")];
      const p = confirmBatchStart(jobs, ctx(jobs), log);
      await vi.waitFor(() => expect(startRecapUi.current).not.toBeNull());
      expect(await startRecapUi.current!.diskFor!({ libraryKept: new Set() })).toBeNull();
      startRecapUi.current!.settle(null);
      await p;
    }
    // tri en réglage « après » : destination affichée mais non décochable
    {
      resetBeforeTest();
      backend();
      const jobs = [job("a", "after")];
      const p = confirmBatchStart(jobs, ctx(jobs), log);
      await answer((ui) => {
        expect(ui.rows[0].library?.to).toBe("D:\\B\\a.mkv");
        expect(ui.rows[0].libraryEditable).toBe(false);
        ui.settle({ libraryKept: new Set(), sources: new Map() });
      });
      await p;
      expect(jobs[0].library_sort.file_mode).toBe("auto");
    }
    // aperçu du tri en erreur : le récap s'ouvre quand même, avec un avertissement
    {
      resetBeforeTest();
      backend({ preview_library_path: () => { throw new Error("boom"); } });
      const jobs = [job("a")];
      const p = confirmBatchStart(jobs, ctx(jobs), log);
      await answer((ui) => { expect(ui.rows[0].library).toBeNull(); ui.settle({ libraryKept: new Set(), sources: new Map() }); });
      expect(await p).not.toBeNull();
      expect(log).toHaveBeenCalledWith(expect.stringContaining("boom"), "warn");
    }
    // contrôles et estimation indisponibles : le récap s'ouvre sans eux
    {
      resetBeforeTest();
      backend();
      const jobs = [job("a")];
      const p = confirmBatchStart(jobs, ctx(jobs), log);
      await answer((ui) => { expect(ui.estimate).toBeNull(); ui.settle({ libraryKept: new Set(), sources: new Map() }); });
      expect(await p).not.toBeNull();
    }
    // estimation et contrôles disponibles : ils sont transmis au récap
    {
      resetBeforeTest();
      backend({
        estimate_batch: () => ({ source_bytes: 1e9, expected_bytes: 5e8, worst_bytes: 6e8, ratio: null, time: null }),
        check_output_collisions: (a: any) => [{ job_id: a.jobs[0].job_id, duplicate: false, already_exists: true }],
      });
      const jobs = [job("a")];
      jobs[0].library_sort.file_mode = "off";
      const p = confirmBatchStart(jobs, ctx(jobs), log);
      await answer((ui) => {
        expect(ui.estimate?.sizeLabel).toMatch(/^≈ /);
        expect(ui.preflight?.items.map((i) => i.id)).toContain("blocked");
        ui.settle({ libraryKept: new Set(), sources: new Map() });
      });
      await p;
      expect(invoke).toHaveBeenCalledWith("estimate_batch", { jobs: [expect.objectContaining({ size_mb: 700, video_codec: "hevc" })] });
    }
    // file réordonnée et fichier retiré : les jobs sont modifiés en place, journalisé
    {
      resetBeforeTest();
      backend();
      const jobs = [job("a"), job("b"), job("c")];
      const p = confirmBatchStart(jobs, ctx(jobs), log);
      await answer((ui) => ui.settle({
        libraryKept: new Set(jobs.map((j) => j.input_path)), sources: new Map(),
        order: [jobs[2].input_path, jobs[1].input_path, jobs[0].input_path], excluded: new Set([jobs[1].input_path]),
      }));
      expect(await p).not.toBeNull();
      expect(jobs.map((j) => j.job_id)).toEqual(["c", "a"]);
      expect(log).toHaveBeenCalledWith(expect.stringContaining("1 fichier retiré"), "info");
      expect(log).toHaveBeenCalledWith(expect.stringContaining("Ordre de la file modifié"), "info");
    }
    // tous les fichiers retirés : lot annulé
    {
      resetBeforeTest();
      backend();
      const jobs = [job("a")];
      const p = confirmBatchStart(jobs, ctx(jobs), log);
      await answer((ui) => ui.settle({ libraryKept: new Set(), sources: new Map(), excluded: new Set([jobs[0].input_path]) }));
      expect(await p).toBeNull();
      expect(log).toHaveBeenCalledWith(expect.stringContaining("Aucun fichier dans le lot"), "info");
    }
    // les préréglages du contexte arrivent aux lignes
    {
      resetBeforeTest();
      backend();
      const jobs = [job("a")];
      const info = { label: "Anime", origin: "auto" as const, expectedLabel: "Anime", mismatch: false };
      const p = confirmBatchStart(jobs, { ...ctx(jobs), presets: new Map([[jobs[0].input_path, info]]) }, log);
      await answer((ui) => { expect(ui.rows[0].preset).toBe(info); expect(ui.rows[0].tracks.audioTotal).toBe(0); ui.settle({ libraryKept: new Set(), sources: new Map() }); });
      await p;
    }
  });
});
