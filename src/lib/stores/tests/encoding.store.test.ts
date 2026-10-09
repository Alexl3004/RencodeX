import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Mocks Tauri ──────────────────────────────────────────────────────────────
// encoding.store.svelte.ts appelle invoke()/listen() : on les remplace par des
// mocks contrôlables pour tester sans backend Tauri réel.
const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => vi.fn()),
}));

const { encodingStore } = await import("../encoding/encoding.store.svelte");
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