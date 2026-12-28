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

// Récapitulatif de lancement : validé d'office (sa logique est testée dans startRecapFlow.test.ts).
const confirmMock = vi.fn(async (..._a: unknown[]) => true);
vi.mock("../encoding/startRecapFlow", () => ({
  confirmBatchStart: (...args: unknown[]) => confirmMock(...args),
}));

// Test NVENC avant le lot : réussi d'office (sa logique est testée dans encoding/tests/nvencPreflight.test.ts).
vi.mock("../encoding/nvencPreflight", () => ({
  preflightNvenc: async () => true,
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
  confirmMock.mockReset();
  confirmMock.mockResolvedValue(true);
  filesStore.clearAll();
  encodingStore.clearLogs();
});

// ─── Logs ─────────────────────────────────────────────────────────────────────

describe("log / clearLogs", () => {
  it("tronque à 400 entrées après avoir dépassé 500 lignes", () => {
    for (let i = 0; i < 501; i++) encodingStore.log(`ligne ${i}`);
    expect(encodingStore.logs.length).toBe(400);
    // Les entrées les plus récentes sont conservées.
    expect(encodingStore.logs.at(-1)!.msg).toContain("ligne 500");
  });
});

// ─── Garde-fous (aucun encodage en cours) ─────────────────────────────────────


// ─── cancelEncoding ────────────────────────────────────────────────────────────

describe("cancelEncoding", () => {
  it("cancelEncoding", async () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
      preflightMock.mockReset();
      preflightMock.mockResolvedValue(true);
      confirmMock.mockReset();
      confirmMock.mockResolvedValue(true);
      filesStore.clearAll();
      encodingStore.clearLogs();
    };
    // appelle invoke('cancel_encoding') et repasse en état non-encodage
    {
      resetBeforeTest();
      invokeMock.mockResolvedValue(undefined);
      await encodingStore.cancelEncoding();
      expect(invokeMock).toHaveBeenCalledWith("cancel_encoding");
      expect(encodingStore.encoding).toBe(false);
      expect(encodingStore.paused).toBe(false);
    }
    // marque 'cancelled' les fichiers en attente ou en cours, laisse les autres intacts
    {
      resetBeforeTest();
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
    }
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

describe("récapitulatif de lancement : file modifiée", () => {
  it("récapitulatif de lancement : file modifiée", async () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
      preflightMock.mockReset();
      preflightMock.mockResolvedValue(true);
      confirmMock.mockReset();
      confirmMock.mockResolvedValue(true);
      filesStore.clearAll();
      encodingStore.clearLogs();
    };
    // fichier retiré + ordre inversé : seul le reste part, dans cet ordre, et le retiré n'est pas mis en file
    {
      resetBeforeTest();
      await encodingStore.listenEvents();
      filesStore.files = [makeFile({ path: "a" }), makeFile({ path: "b" }), makeFile({ path: "c" })];
      // Le récap retire « b » et inverse « a » / « c » (en place dans `jobs`, comme confirmBatchStart).
      confirmMock.mockImplementation(async (jobs: any) => {
        const [a, , c] = jobs;
        jobs.splice(0, jobs.length, c, a);
        return true;
      });
      const run = mockStartEncoding();
  
      const p = encodingStore.startEncoding("D:\\out");
      await vi.waitFor(() => expect(run.jobs.length).toBe(2));
      expect(run.jobs.map((j) => j.input_path)).toEqual(["c", "a"]);
  
      const status = Object.fromEntries(filesStore.files.map((f) => [f.path, f.status]));
      expect(status.b).toBe("ready");
      expect(status.a).not.toBe("ready");
      expect(status.c).not.toBe("ready");
  
      // Les résultats sont bien rattachés aux fichiers restants (jobIdToPath reconstruit).
      handlers["encode-file-done"]({ payload: { job_id: run.jobs[0].job_id, status: "ok", original_mb: 10, encoded_mb: 5, duration_secs: 1, encode_secs: 1, name: "c" } });
      run.finish();
      await p;
      const after = Object.fromEntries(filesStore.files.map((f) => [f.path, f.status]));
      expect(after.c).toBe("done");
      expect(after.b).toBe("ready");
    }
    // le récap reçoit le préréglage de chaque fichier
    {
      resetBeforeTest();
      filesStore.files = [makeFile({ path: "a", preset_id: "unknown", preset_auto: false })];
      confirmMock.mockResolvedValue(false);
      await encodingStore.startEncoding("D:\\out");
      const ctx = confirmMock.mock.calls[0][1] as { presets: Map<string, { origin: string; label: string }> };
      expect(ctx.presets.get("a")).toMatchObject({ origin: "manual", label: "préréglage supprimé" });
    }
  });
});

describe("encode-file-done : message d'erreur FFmpeg conservé sur le fichier", () => {
  it("encode-file-done : message d'erreur FFmpeg conservé sur le fichier", async () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
      preflightMock.mockReset();
      preflightMock.mockResolvedValue(true);
      confirmMock.mockReset();
      confirmMock.mockResolvedValue(true);
      filesStore.clearAll();
      encodingStore.clearLogs();
    };
    // stocke error_msg à l'échec et l'efface à la réussite
    {
      resetBeforeTest();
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
    }
    // un échec sans sortie stderr reste rejouable (error_msg vide, pas undefined)
    {
      resetBeforeTest();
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
    }
  });
});


describe("copie vidéo : gain nul expliqué", () => {
  it("journalise « copie vidéo, pas de réencodage » au lieu de « gain 0,0 % » et marque le fichier", async () => {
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
    expect(logOf("copie.mkv")).not.toContain("gain 0,0 %");
    expect(logOf("encode.mkv")).toContain("gain 56,2 %");
    expect(logOf("encode.mkv")).not.toContain("copie vidéo");

    const byPath = Object.fromEntries(filesStore.files.map((f) => [f.path, f]));
    expect(byPath.a.video_copy).toBe(true);
    expect(byPath.b.video_copy).toBeUndefined();
  });

});

describe("retryFailed", () => {
  it("retryFailed", async () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
      preflightMock.mockReset();
      preflightMock.mockResolvedValue(true);
      confirmMock.mockReset();
      confirmMock.mockResolvedValue(true);
      filesStore.clearAll();
      encodingStore.clearLogs();
    };
    // relance uniquement les fichiers en échec d'encodage, et efface leur message
    {
      resetBeforeTest();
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
      // Lot de plusieurs fichiers terminé : la revue de fin de lot s'ouvre.
      const { batchSummaryUi } = await import("../encoding/batchSummaryUi.svelte");
      expect(batchSummaryUi.opened).toBe(true);
      batchSummaryUi.close();
      // La sélection temporaire utilisée pour restreindre le lot est nettoyée.
      expect(filesStore.encodeSelectionMode).toBe(false);
      expect(filesStore.selectedForEncoding.size).toBe(0);
    }
    // avec une liste de chemins : ne relance que ces fichiers, les autres échecs restent intacts
    {
      resetBeforeTest();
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
    }
    // un chemin qui n'est pas un échec d'encodage est ignoré (aucun lot lancé)
    {
      resetBeforeTest();
      filesStore.files = [
        makeFile({ path: "done", status: "done" }),
        makeFile({ path: "analyse", status: "error" }),
      ];
      await encodingStore.retryFailed("D:\\out", ["done", "analyse"]);
      expect(invokeMock).not.toHaveBeenCalled();
    }
    // lot non démarré (revue annulée) : l'état d'avant est rétabli. Avec la revue, l'espace disque n'ouvre plus de
    // fenêtre à part (c'est l'un de ses points d'attention) : le préflight disque n'est pas appelé.
    {
      resetBeforeTest();
      confirmMock.mockResolvedValue(null as never);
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
      expect(preflightMock).not.toHaveBeenCalled();
      expect(filesStore.encodeSelectionMode).toBe(true);
      expect([...filesStore.selectedForEncoding]).toEqual(["b"]);
      expect(invokeMock).not.toHaveBeenCalledWith("start_encoding", expect.anything());
    }
    // récapitulatif de lancement annulé : l'état d'avant est rétabli, rien n'est lancé
    {
      resetBeforeTest();
      confirmMock.mockResolvedValue(false);
      filesStore.files = [
        makeFile({ path: "a", status: "error", error_msg: "Invalid argument" }),
        makeFile({ path: "b", status: "ready" }),
      ];
  
      await encodingStore.retryFailed("D:\\out");
  
      const byPath = Object.fromEntries(filesStore.files.map((f) => [f.path, f]));
      expect(byPath.a.status).toBe("error");
      expect(byPath.b.status).toBe("ready");
      expect(invokeMock).not.toHaveBeenCalledWith("start_encoding", expect.anything());
      // Le récap reçoit les tailles des sources et la politique « sortie existante ».
      const ctx = confirmMock.mock.calls[0][1] as { sizes: Map<string, number>; policy: string };
      expect(ctx.sizes.get("a")).toBe(1000);   // retryFailed ne relance que le fichier en échec
      expect(typeof ctx.policy).toBe("string");
    }
    // réglage « récapitulatif avant encodage » désactivé : le récap n'est pas ouvert
    {
      resetBeforeTest();
      prefs.setStartRecapAuto(false);
      try {
        filesStore.files = [makeFile({ path: "a", status: "error", error_msg: "Invalid argument" })];
        await encodingStore.retryFailed("D:\\out");
        expect(confirmMock).not.toHaveBeenCalled();
      } finally {
        prefs.setStartRecapAuto(true);
      }
    }
    // réglage activé (défaut) : le récap est ouvert une fois par lot
    {
      resetBeforeTest();
      filesStore.files = [makeFile({ path: "a", status: "error", error_msg: "Invalid argument" })];
      await encodingStore.retryFailed("D:\\out");
      expect(confirmMock).toHaveBeenCalledTimes(1);
    }
  });
});

// ─── Sortie déjà existante : politique + relance des fichiers ignorés ────────

describe("isRetryable", () => {
  it("échec d'encodage et fichier ignoré pour sortie existante : oui", () => {
    expect(isRetryable({ status: "error", error_msg: "x" })).toBe(true);
    expect(isRetryable({ status: "error", error_msg: "" })).toBe(true);
    expect(isRetryable({ status: "skipped", skip_reason: "Sortie déjà existante" })).toBe(true);
  });
});

describe("politique « sortie déjà existante »", () => {
  beforeEach(() => prefs.setOnOutputExists("skip"));

  it("refuse une valeur inconnue (le réglage précédent est conservé)", () => {
    prefs.setOnOutputExists("number");
    prefs.setOnOutputExists("n'importe quoi" as never);
    expect(prefs.onOutputExists).toBe("number");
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

  it("output-collision", async () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
      preflightMock.mockReset();
      preflightMock.mockResolvedValue(true);
      confirmMock.mockReset();
      confirmMock.mockResolvedValue(true);
      filesStore.clearAll();
      encodingStore.clearLogs();
    };
    // sortie déjà existante : fichier « ignoré » avec sa raison, sans error_msg
    {
      resetBeforeTest();
      const f = await runWithCollision({ already_exists: true, duplicate: false });
      expect(f.status).toBe("skipped");
      expect(f.skip_reason).toBe("Sortie déjà existante");
      expect(f.error_msg).toBeUndefined();
      // Journal en avertissement (pas en erreur) ; relançable via « Réessayer » une fois la sortie supprimée.
      const line = encodingStore.logs.find((l) => l.msg.includes("film.mkv"));
      expect(line?.level).toBe("warn");
    }
    // doublon dans le lot : reste une vraie erreur
    {
      resetBeforeTest();
      const f = await runWithCollision({ already_exists: false, duplicate: true });
      expect(f.status).toBe("error");
      expect(f.error_msg).toBe("msg");
      const line = encodingStore.logs.find((l) => l.msg.includes("film.mkv"));
      expect(line?.level).toBe("error");
    }
    // un fichier ignoré à la main (sans motif de sortie existante) n'est pas relancé par retryFailed
    {
      resetBeforeTest();
      filesStore.files = [makeFile({ path: "a", status: "skipped" })];
      await encodingStore.retryFailed("D:\\out");
      expect(invokeMock).not.toHaveBeenCalled();
    }
  });
});