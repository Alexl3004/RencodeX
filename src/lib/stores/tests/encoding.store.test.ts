import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mocks Tauri ──────────────────────────────────────────────────────────────
// encoding.store.svelte.ts appelle invoke()/listen() : on les remplace par des
// mocks contrôlables pour tester sans backend Tauri réel.
const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
// `listen` mémorise les handlers par nom d'événement pour pouvoir les déclencher.
const handlers: Record<string, (e: { payload: any }) => void> = {};
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async (name: string, cb: (e: { payload: any }) => void) => {
    handlers[name] = cb;
    return vi.fn();
  }),
}));
// Vérification d'espace disque pilotable (true = le lot peut démarrer).
const preflightMock = vi.fn(async (..._a: unknown[]) => true);
vi.mock("../encoding/diskSpace", () => ({
  preflightDiskSpace: (...args: unknown[]) => preflightMock(...args),
}));

const { encodingStore, isRetryable } = await import("../encoding/encoding.store.svelte");
const { prefs } = await import("../prefs/prefs.store.svelte");
const { filesStore } = await import("../files/files.store.svelte");

import type { AppFile } from "../types";

function makeFile(overrides: Partial<AppFile> = {}): AppFile {
  return {
    path: "a",
    filename: "film.mkv",
    size_mb: 1000,
    duration_secs: 3600,
    fps: 24,
    audio_langs: ["fre"],
    sub_langs: [],
    streams: [],
    status: "ready",
    output_name: "film.mkv",
    output_ext: "mkv",
    sub_extract_status: "none",
    external_subs: [],
    ...overrides,
  };
}

beforeEach(() => {
  invokeMock.mockReset();
  preflightMock.mockReset();
  preflightMock.mockResolvedValue(true);
  filesStore.clearAll();
  encodingStore.clearLogs();
});

// ─── Logs ─────────────────────────────────────────────────────────────────────

describe("log / clearLogs", () => {
  it("ajoute un message horodaté avec son niveau", () => {
    encodingStore.log("Bonjour", "success");
    expect(encodingStore.logs).toHaveLength(1);
    expect(encodingStore.logs[0].level).toBe("success");
    expect(encodingStore.logs[0].msg).toMatch(/^\[\d{2}:\d{2}:\d{2}\] Bonjour$/);
  });

  it("utilise 'info' comme niveau par défaut", () => {
    encodingStore.log("Sans niveau précisé");
    expect(encodingStore.logs[0].level).toBe("info");
  });

  it("clearLogs vide la liste", () => {
    encodingStore.log("a");
    encodingStore.log("b");
    encodingStore.clearLogs();
    expect(encodingStore.logs).toEqual([]);
  });

  it("tronque à 400 entrées après avoir dépassé 500 lignes", () => {
    for (let i = 0; i < 501; i++) encodingStore.log(`ligne ${i}`);
    expect(encodingStore.logs.length).toBe(400);
    // Les entrées les plus récentes sont conservées.
    expect(encodingStore.logs.at(-1)!.msg).toContain("ligne 500");
  });
});

// ─── Garde-fous (aucun encodage en cours) ─────────────────────────────────────

describe("garde-fous sans encodage actif", () => {
  it("pauseEncoding ne fait rien et n'appelle pas invoke", async () => {
    await encodingStore.pauseEncoding();
    expect(invokeMock).not.toHaveBeenCalled();
    expect(encodingStore.paused).toBe(false);
  });

  it("resumeEncoding ne fait rien et n'appelle pas invoke", async () => {
    await encodingStore.resumeEncoding();
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("reorderQueue ne fait rien et n'appelle pas invoke", async () => {
    filesStore.files = [makeFile({ path: "a" }), makeFile({ path: "b" })];
    await encodingStore.reorderQueue("a", "b");
    expect(invokeMock).not.toHaveBeenCalled();
    // L'ordre des fichiers n'a pas changé.
    expect(filesStore.files.map((f) => f.path)).toEqual(["a", "b"]);
  });
});

// ─── cancelEncoding ────────────────────────────────────────────────────────────

describe("cancelEncoding", () => {
  it("appelle invoke('cancel_encoding') et repasse en état non-encodage", async () => {
    invokeMock.mockResolvedValue(undefined);
    await encodingStore.cancelEncoding();
    expect(invokeMock).toHaveBeenCalledWith("cancel_encoding");
    expect(encodingStore.encoding).toBe(false);
    expect(encodingStore.paused).toBe(false);
  });

  it("marque 'cancelled' les fichiers en attente ou en cours, laisse les autres intacts", async () => {
    invokeMock.mockResolvedValue(undefined);
    filesStore.files = [
      makeFile({ path: "a", status: "queued" }),
      makeFile({ path: "b", status: "encoding" }),
      makeFile({ path: "c", status: "done" }),
      makeFile({ path: "d", status: "pending" }),
    ];

    await encodingStore.cancelEncoding();

    const byPath = Object.fromEntries(filesStore.files.map((f) => [f.path, f.status]));
    expect(byPath.a).toBe("cancelled");
    expect(byPath.b).toBe("cancelled");
    expect(byPath.c).toBe("done");
    expect(byPath.d).toBe("pending");
  });

  it("journalise l'annulation", async () => {
    invokeMock.mockResolvedValue(undefined);
    await encodingStore.cancelEncoding();
    expect(encodingStore.logs.some((l) => l.msg.includes("Encodage annulé"))).toBe(true);
  });
});

// ─── Relance des fichiers en échec ────────────────────────────────────────────

const EMPTY_SUMMARY = { files: [], total_original_mb: 0, total_encoded_mb: 0, total_secs: 0 };

/** Simule `start_encoding` : renvoie les jobs reçus et une fonction pour terminer le lot. */
function mockStartEncoding() {
  const run: { jobs: any[]; finish: () => void } = { jobs: [], finish: () => {} };
  invokeMock.mockImplementation(async (cmd: string, args: any) => {
    if (cmd !== "start_encoding") return null;
    run.jobs = args.jobs;
    return new Promise((resolve) => { run.finish = () => resolve(EMPTY_SUMMARY); });
  });
  return run;
}

describe("encode-file-done : message d'erreur FFmpeg conservé sur le fichier", () => {
  it("stocke error_msg à l'échec et l'efface à la réussite", async () => {
    await encodingStore.listenEvents();
    filesStore.files = [makeFile({ path: "a" }), makeFile({ path: "b" })];
    const run = mockStartEncoding();

    const p = encodingStore.startEncoding("D:\\out");
    await vi.waitFor(() => expect(run.jobs.length).toBe(2));
    const [jobA, jobB] = run.jobs;

    handlers["encode-file-done"]({ payload: { job_id: jobA.job_id, status: "error", error_msg: "Invalid argument" } });
    handlers["encode-file-done"]({ payload: { job_id: jobB.job_id, status: "ok", original_mb: 10, encoded_mb: 5, duration_secs: 1, encode_secs: 1, name: "b" } });
    run.finish();
    await p;

    const byPath = Object.fromEntries(filesStore.files.map((f) => [f.path, f]));
    expect(byPath.a.status).toBe("error");
    expect(byPath.a.error_msg).toBe("Invalid argument");
    expect(byPath.b.status).toBe("done");
    expect(byPath.b.error_msg).toBeUndefined();
  });

  it("un échec sans sortie stderr reste rejouable (error_msg vide, pas undefined)", async () => {
    await encodingStore.listenEvents();
    filesStore.files = [makeFile({ path: "a" })];
    const run = mockStartEncoding();

    const p = encodingStore.startEncoding("D:\\out");
    await vi.waitFor(() => expect(run.jobs.length).toBe(1));
    handlers["encode-file-done"]({ payload: { job_id: run.jobs[0].job_id, status: "error", error_msg: null } });
    run.finish();
    await p;

    expect(filesStore.files[0].status).toBe("error");
    expect(filesStore.files[0].error_msg).toBe("");
  });
});

describe("journal d'un échec", () => {
  it("une ligne de résumé ; le stderr complet est rangé dans `detail`", async () => {
    await encodingStore.listenEvents();
    filesStore.files = [makeFile({ path: "a" })];
    const run = mockStartEncoding();
    const p = encodingStore.startEncoding("D:\\out");
    await vi.waitFor(() => expect(run.jobs.length).toBe(1));

    const stderr = [
      "ffmpeg version 7.0 Copyright (c) 2000-2024 the FFmpeg developers",
      "  built with gcc 13",
      "Error opening input files: No such file or directory",
    ].join("\n");
    handlers["encode-file-done"]({ payload: { job_id: run.jobs[0].job_id, status: "error", name: "film.mkv", error_msg: stderr } });
    run.finish();
    await p;

    const entry = encodingStore.logs.find((l) => l.level === "error" && l.msg.includes("film.mkv"))!;
    expect(entry.msg).toMatch(/✗ film\.mkv — échec : Error opening input files: No such file or directory$/);
    expect(entry.msg).not.toContain("ffmpeg version");
    expect(entry.detail).toBe(stderr);
  });

  it("chaque entrée de journal a un id unique", () => {
    encodingStore.log("a");
    encodingStore.log("b", "info", "détail");
    const [a, b] = encodingStore.logs;
    expect(a.id).not.toBe(b.id);
    expect(a.detail).toBeUndefined();
    expect(b.detail).toBe("détail");
  });
});

describe("copie vidéo : gain nul expliqué", () => {
  it("journalise « copie vidéo, pas de réencodage » au lieu de « gain 0.0% » et marque le fichier", async () => {
    await encodingStore.listenEvents();
    filesStore.files = [makeFile({ path: "a", preset_id: "remux" }), makeFile({ path: "b" })];
    const run = mockStartEncoding();
    const p = encodingStore.startEncoding("D:\\out");
    await vi.waitFor(() => expect(run.jobs.length).toBe(2));
    const jobA = run.jobs.find((j) => j.input_path === "a");
    const jobB = run.jobs.find((j) => j.input_path === "b");
    expect(jobA.video_mode).toBe("copy");

    const done = (job: any, name: string, encoded: number) =>
      handlers["encode-file-done"]({ payload: { job_id: job.job_id, status: "ok", name, original_mb: 685, encoded_mb: encoded, duration_secs: 1, encode_secs: 1 } });
    done(jobA, "copie.mkv", 685);
    done(jobB, "encode.mkv", 300);
    run.finish();
    await p;

    const logOf = (name: string) => encodingStore.logs.find((l) => l.msg.includes(name))!.msg;
    expect(logOf("copie.mkv")).toContain("copie vidéo, pas de réencodage");
    expect(logOf("copie.mkv")).not.toContain("gain 0.0%");
    expect(logOf("encode.mkv")).toContain("gain 56.2%");
    expect(logOf("encode.mkv")).not.toContain("copie vidéo");

    const byPath = Object.fromEntries(filesStore.files.map((f) => [f.path, f]));
    expect(byPath.a.video_copy).toBe(true);
    expect(byPath.b.video_copy).toBeUndefined();
  });

  it("copie avec un gain réel (pistes retirées) : le gain reste affiché", async () => {
    await encodingStore.listenEvents();
    filesStore.files = [makeFile({ path: "a", preset_id: "remux" })];
    const run = mockStartEncoding();
    const p = encodingStore.startEncoding("D:\\out");
    await vi.waitFor(() => expect(run.jobs.length).toBe(1));
    handlers["encode-file-done"]({ payload: { job_id: run.jobs[0].job_id, status: "ok", name: "x.mkv", original_mb: 1000, encoded_mb: 900, duration_secs: 1, encode_secs: 1 } });
    run.finish();
    await p;
    const msg = encodingStore.logs.find((l) => l.msg.includes("x.mkv"))!.msg;
    expect(msg).toContain("copie vidéo, pas de réencodage, gain 10.0%");
  });
});

describe("retryFailed", () => {
  it("ne fait rien (et n'appelle pas invoke) s'il n'y a aucun échec d'encodage", async () => {
    filesStore.files = [
      makeFile({ path: "ok", status: "done" }),
      makeFile({ path: "analyse", status: "error" }), // erreur d'analyse : pas d'error_msg
    ];
    await encodingStore.retryFailed("D:\\out");
    expect(invokeMock).not.toHaveBeenCalled();
    expect(filesStore.files.find((f) => f.path === "analyse")!.status).toBe("error");
  });

  it("relance uniquement les fichiers en échec d'encodage, et efface leur message", async () => {
    filesStore.files = [
      makeFile({ path: "fail1", status: "error", error_msg: "Invalid argument" }),
      makeFile({ path: "fail2", status: "error", error_msg: "" }),
      makeFile({ path: "analyse", status: "error" }),
      makeFile({ path: "done", status: "done" }),
      makeFile({ path: "ready", status: "ready" }), // prêt mais hors relance
    ];
    const run = mockStartEncoding();

    const p = encodingStore.retryFailed("D:\\out");
    await vi.waitFor(() => expect(run.jobs.length).toBe(2));

    expect(run.jobs.map((j) => j.input_path).sort()).toEqual(["fail1", "fail2"]);
    const byPath = Object.fromEntries(filesStore.files.map((f) => [f.path, f]));
    expect(byPath.fail1.status).toBe("queued");
    expect(byPath.fail1.error_msg).toBeUndefined();
    expect(byPath.analyse.status).toBe("error");
    expect(byPath.ready.status).toBe("ready");
    expect(encodingStore.logs.some((l) => l.msg.includes("Nouvelle tentative"))).toBe(true);

    run.finish();
    await p;
    // La sélection temporaire utilisée pour restreindre le lot est nettoyée.
    expect(filesStore.encodeSelectionMode).toBe(false);
    expect(filesStore.selectedForEncoding.size).toBe(0);
  });

  it("un fichier qui échoue de nouveau reçoit son nouveau message", async () => {
    await encodingStore.listenEvents();
    filesStore.files = [makeFile({ path: "a", status: "error", error_msg: "ancien message" })];
    const run = mockStartEncoding();

    const p = encodingStore.retryFailed("D:\\out");
    await vi.waitFor(() => expect(run.jobs.length).toBe(1));
    handlers["encode-file-done"]({ payload: { job_id: run.jobs[0].job_id, status: "error", error_msg: "nouveau message" } });
    run.finish();
    await p;

    expect(filesStore.files[0].status).toBe("error");
    expect(filesStore.files[0].error_msg).toBe("nouveau message");
  });

  it("avec une liste de chemins : ne relance que ces fichiers, les autres échecs restent intacts", async () => {
    filesStore.files = [
      makeFile({ path: "fail1", status: "error", error_msg: "Invalid argument" }),
      makeFile({ path: "fail2", status: "error", error_msg: "Cannot allocate memory" }),
    ];
    const run = mockStartEncoding();

    const p = encodingStore.retryFailed("D:\\out", ["fail2"]);
    await vi.waitFor(() => expect(run.jobs.length).toBe(1));

    expect(run.jobs.map((j) => j.input_path)).toEqual(["fail2"]);
    const byPath = Object.fromEntries(filesStore.files.map((f) => [f.path, f]));
    expect(byPath.fail1.status).toBe("error");
    expect(byPath.fail1.error_msg).toBe("Invalid argument");
    expect(byPath.fail2.status).toBe("queued");

    run.finish();
    await p;
  });

  it("un chemin qui n'est pas un échec d'encodage est ignoré (aucun lot lancé)", async () => {
    filesStore.files = [
      makeFile({ path: "done", status: "done" }),
      makeFile({ path: "analyse", status: "error" }),
    ];
    await encodingStore.retryFailed("D:\\out", ["done", "analyse"]);
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("lot non démarré (espace disque refusé) : l'état d'avant est rétabli", async () => {
    preflightMock.mockResolvedValue(false);
    filesStore.files = [
      makeFile({ path: "a", status: "error", error_msg: "Invalid argument" }),
      makeFile({ path: "b", status: "ready" }),
    ];
    filesStore.encodeSelectionMode = true;
    filesStore.selectedForEncoding = new Set(["b"]);

    await encodingStore.retryFailed("D:\\out");

    const byPath = Object.fromEntries(filesStore.files.map((f) => [f.path, f]));
    expect(byPath.a.status).toBe("error");
    expect(byPath.a.error_msg).toBe("Invalid argument");
    expect(byPath.b.status).toBe("ready");
    expect(filesStore.encodeSelectionMode).toBe(true);
    expect([...filesStore.selectedForEncoding]).toEqual(["b"]);
    expect(invokeMock).not.toHaveBeenCalledWith("start_encoding", expect.anything());
  });
});

// ─── Sortie déjà existante : politique + relance des fichiers ignorés ────────

describe("isRetryable", () => {
  it("échec d'encodage et fichier ignoré pour sortie existante : oui", () => {
    expect(isRetryable({ status: "error", error_msg: "x" })).toBe(true);
    expect(isRetryable({ status: "error", error_msg: "" })).toBe(true);
    expect(isRetryable({ status: "skipped", skip_reason: "Sortie déjà existante" })).toBe(true);
  });
  it("erreur d'analyse, fichier passé à la main, terminé ou prêt : non", () => {
    expect(isRetryable({ status: "error" })).toBe(false);
    expect(isRetryable({ status: "skipped" })).toBe(false);
    expect(isRetryable({ status: "done" })).toBe(false);
    expect(isRetryable({ status: "ready" })).toBe(false);
  });
});

describe("politique « sortie déjà existante »", () => {
  beforeEach(() => prefs.setOnOutputExists("skip"));

  it("est envoyée au backend à côté des jobs (défaut : skip)", async () => {
    filesStore.files = [makeFile({ path: "a" })];
    const run = mockStartEncoding();
    const p = encodingStore.startEncoding("D:\\out");
    await vi.waitFor(() => expect(run.jobs.length).toBe(1));
    expect(invokeMock).toHaveBeenCalledWith("start_encoding", expect.objectContaining({ onExists: "skip" }));
    run.finish();
    await p;
  });

  it.each(["number", "overwrite"] as const)("transmet le choix « %s »", async (policy) => {
    prefs.setOnOutputExists(policy);
    filesStore.files = [makeFile({ path: "a" })];
    const run = mockStartEncoding();
    const p = encodingStore.startEncoding("D:\\out");
    await vi.waitFor(() => expect(run.jobs.length).toBe(1));
    expect(invokeMock).toHaveBeenCalledWith("start_encoding", expect.objectContaining({ onExists: policy }));
    run.finish();
    await p;
  });

  it("refuse une valeur inconnue (le réglage précédent est conservé)", () => {
    prefs.setOnOutputExists("number");
    prefs.setOnOutputExists("n'importe quoi" as never);
    expect(prefs.onOutputExists).toBe("number");
  });

  it("output-renamed : journalise et met à jour le nom de sortie affiché", async () => {
    await encodingStore.listenEvents();
    prefs.setOnOutputExists("number");
    filesStore.files = [makeFile({ path: "a", output_name: "Film" })];
    const run = mockStartEncoding();
    const p = encodingStore.startEncoding("D:\\out");
    await vi.waitFor(() => expect(run.jobs.length).toBe(1));

    handlers["output-renamed"]({
      payload: { job_id: run.jobs[0].job_id, from_name: "Film.mkv", name: "Film (1).mkv", path: "D:\\out\\Film (1).mkv" },
    });
    run.finish();
    await p;

    expect(filesStore.files[0].output_name).toBe("Film (1)");
    expect(encodingStore.logs.some((l) => l.msg.includes("Film.mkv existe déjà") && l.msg.includes("Film (1).mkv"))).toBe(true);
  });
});

describe("retryFailed : fichiers ignorés car la sortie existait", () => {
  it("relance les ignorés avec skip_reason, pas ceux passés à la main", async () => {
    filesStore.files = [
      makeFile({ path: "exists", status: "skipped", skip_reason: "Sortie déjà existante" }),
      makeFile({ path: "manual", status: "skipped" }),
      makeFile({ path: "fail", status: "error", error_msg: "boom" }),
    ];
    const run = mockStartEncoding();

    const p = encodingStore.retryFailed("D:\\out");
    await vi.waitFor(() => expect(run.jobs.length).toBe(2));

    expect(run.jobs.map((j) => j.input_path).sort()).toEqual(["exists", "fail"]);
    const byPath = Object.fromEntries(filesStore.files.map((f) => [f.path, f]));
    expect(byPath.exists.status).toBe("queued");
    expect(byPath.exists.skip_reason).toBeUndefined();
    expect(byPath.manual.status).toBe("skipped");
    expect(encodingStore.logs.some((l) => l.msg.includes("dont 1 ignoré"))).toBe(true);

    run.finish();
    await p;
  });

  it("un lot composé uniquement d'ignorés le dit dans le journal", async () => {
    filesStore.files = [makeFile({ path: "a", status: "skipped", skip_reason: "Sortie déjà existante" })];
    const run = mockStartEncoding();
    const p = encodingStore.retryFailed("D:\\out");
    await vi.waitFor(() => expect(run.jobs.length).toBe(1));
    expect(encodingStore.logs.some((l) => l.msg.includes("1 fichier ignoré"))).toBe(true);
    run.finish();
    await p;
  });

  it("par chemin (menu contextuel) : relance un fichier ignoré précis", async () => {
    filesStore.files = [
      makeFile({ path: "a", status: "skipped", skip_reason: "Sortie déjà existante" }),
      makeFile({ path: "b", status: "skipped", skip_reason: "Sortie déjà existante" }),
    ];
    const run = mockStartEncoding();
    const p = encodingStore.retryFailed("D:\\out", ["b"]);
    await vi.waitFor(() => expect(run.jobs.length).toBe(1));
    expect(run.jobs[0].input_path).toBe("b");
    expect(filesStore.files.find((f) => f.path === "a")!.status).toBe("skipped");
    run.finish();
    await p;
  });

  it("lot non démarré : un fichier ignoré retrouve son statut et son motif", async () => {
    preflightMock.mockResolvedValue(false);
    filesStore.files = [makeFile({ path: "a", status: "skipped", skip_reason: "Sortie déjà existante" })];
    await encodingStore.retryFailed("D:\\out");
    expect(filesStore.files[0].status).toBe("skipped");
    expect(filesStore.files[0].skip_reason).toBe("Sortie déjà existante");
  });
});

// ─── Collision de sortie : « existe déjà » ≠ erreur critique ─────────────────

describe("output-collision", () => {
  async function runWithCollision(payloadExtra: Record<string, unknown>) {
    await encodingStore.listenEvents();
    filesStore.files = [makeFile({ path: "a" })];
    const run = mockStartEncoding();
    const p = encodingStore.startEncoding("D:\\out");
    await vi.waitFor(() => expect(run.jobs.length).toBe(1));
    handlers["output-collision"]({
      payload: { job_id: run.jobs[0].job_id, name: "film.mkv", message: "msg", ...payloadExtra },
    });
    run.finish();
    await p;
    return filesStore.files[0];
  }

  it("sortie déjà existante : fichier « ignoré » avec sa raison, sans error_msg", async () => {
    const f = await runWithCollision({ already_exists: true, duplicate: false });
    expect(f.status).toBe("skipped");
    expect(f.skip_reason).toBe("Sortie déjà existante");
    expect(f.error_msg).toBeUndefined();
    // Journal en avertissement (pas en erreur) ; relançable via « Réessayer » une fois la sortie supprimée.
    const line = encodingStore.logs.find((l) => l.msg.includes("film.mkv"));
    expect(line?.level).toBe("warn");
  });

  it("doublon dans le lot : reste une vraie erreur", async () => {
    const f = await runWithCollision({ already_exists: false, duplicate: true });
    expect(f.status).toBe("error");
    expect(f.error_msg).toBe("msg");
    const line = encodingStore.logs.find((l) => l.msg.includes("film.mkv"));
    expect(line?.level).toBe("error");
  });

  it("un fichier ignoré à la main (sans motif de sortie existante) n'est pas relancé par retryFailed", async () => {
    filesStore.files = [makeFile({ path: "a", status: "skipped" })];
    await encodingStore.retryFailed("D:\\out");
    expect(invokeMock).not.toHaveBeenCalled();
  });
});