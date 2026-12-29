import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Tauri simulé : config persistée en mémoire + commandes de la détection ─────────────────────
let disk: Record<string, any> = {};
const calls: { cmd: string; args: any }[] = [];
let failSave = false;
let cacheRows = 3;
let failDelete = false;

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args: any) => {
    calls.push({ cmd, args });
    switch (cmd) {
      case "load_config": return Promise.resolve(structuredClone(disk));
      case "save_config":
        if (failSave) return Promise.reject("disque plein");
        disk = structuredClone(args.config);
        return Promise.resolve();
      case "test_metadata_connection": return Promise.resolve({ ok: true, message: "Connexion à TMDB réussie, clé valide." });
      case "get_metadata_cache_stats": return Promise.resolve({ entries: cacheRows, oldest_fetched_at: cacheRows ? 1000 : null, size_bytes: cacheRows * 900 });
      case "clear_metadata_cache": { const n = cacheRows; cacheRows = 0; return Promise.resolve(n); }
      case "list_metadata_cache": return Promise.resolve(Array.from({ length: cacheRows }, (_, i) => ({ key: `k${i}` })));
      case "delete_metadata_cache_entries":
        if (failDelete) return Promise.reject("base verrouillée");
        cacheRows -= args.keys.length;
        return Promise.resolve(args.keys.length);
      default: return Promise.resolve(undefined);
    }
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));

import { detectionSettings as d } from "../detectionSettings.svelte";
import { filesStore } from "../../files/files.store.svelte";

beforeEach(async () => {
  calls.length = 0;
  failSave = false;
  cacheRows = 3;
  disk = { ffmpeg_path: "C:\\ff.exe", detection: { enabled: false, tmdb_api_key: "", ttl_found_days: 90, ttl_miss_days: 7 } };
  d.keyDraft = "";
  await d.load();
});

describe("detectionSettings", () => {
  it("detectionSettings", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      failSave = false;
      cacheRows = 3;
      disk = { ffmpeg_path: "C:\\ff.exe", detection: { enabled: false, tmdb_api_key: "", ttl_found_days: 90, ttl_miss_days: 7 } };
      d.keyDraft = "";
      await d.load();
    };
    // lit le bloc detection de la config persistée
    {
      await resetBeforeTest();
      disk.detection = { enabled: true, tmdb_api_key: "secret", ttl_found_days: 30, ttl_miss_days: 2 };
      await d.load();
      expect(d.enabled).toBe(true);
      expect(d.hasKey).toBe(true);
      expect(d.ttlFoundDays).toBe(30);
      expect(d.active).toBe(true);
      expect(d.keyDraft).toBe("secret");
    }
    // active = activée ET clé : l'interrupteur seul ne suffit pas
    {
      await resetBeforeTest();
      await d.setEnabled(true);
      expect(d.enabled).toBe(true);
      expect(d.active).toBe(false);
      d.keyDraft = "  k123  ";
      expect(d.keyDirty).toBe(true);
      expect(await d.saveKey()).toBe(true);
      expect(disk.detection).toMatchObject({ enabled: true, tmdb_api_key: "k123" });
      expect(d.active).toBe(true);
      expect(d.keyDirty).toBe(false);
    }
    // n'écrit que le bloc detection : le reste de la config est conservé
    {
      await resetBeforeTest();
      await d.setEnabled(true);
      expect(disk.ffmpeg_path).toBe("C:\\ff.exe");
    }
    // supprimer la clé la vide sur disque et désactive la détection effective
    {
      await resetBeforeTest();
      disk.detection = { enabled: true, tmdb_api_key: "k", ttl_found_days: 90, ttl_miss_days: 7 };
      await d.load();
      await d.removeKey();
      expect(disk.detection.tmdb_api_key).toBe("");
      expect(d.hasKey).toBe(false);
      expect(d.active).toBe(false);
    }
    // échec d'écriture : l'état affiché ne bouge pas
    {
      await resetBeforeTest();
      failSave = true;
      await d.setEnabled(true);
      expect(d.enabled).toBe(false);
    }
    // sonde de filesStore : init() la branche sur `active`, relue à chaque appel
    {
      await resetBeforeTest();
      let probe: (() => boolean) | null = null;
      const spy = vi.spyOn(filesStore, "setDetectionEnabledProbe").mockImplementation((fn) => { probe = fn; });
      await d.init();
      expect(probe).not.toBeNull();
      expect(probe!()).toBe(false);
      await d.setEnabled(true);
      d.keyDraft = "k";
      await d.saveKey();
      expect(probe!()).toBe(true);
      await d.setEnabled(false);
      expect(probe!()).toBe(false);
      spy.mockRestore();
    }
    // option cache : enregistrée seule, lue par la sonde du cache même détection coupée
    {
      await resetBeforeTest();
      let cacheProbe: (() => boolean) | null = null;
      const spy = vi.spyOn(filesStore, "setCacheLookupProbe").mockImplementation((fn) => { cacheProbe = fn; });
      await d.init();
      expect(d.enabled).toBe(false);
      expect(cacheProbe!()).toBe(true); // valeur d'usine
      await d.setUseCacheWhenDisabled(false);
      expect(disk.detection).toMatchObject({ enabled: false, use_cache_when_disabled: false });
      expect(d.useCacheWhenDisabled).toBe(false);
      expect(cacheProbe!()).toBe(false);
      spy.mockRestore();
    }
    // test de connexion : clé saisie envoyée, sinon null (clé enregistrée côté Rust)
    {
      await resetBeforeTest();
      d.keyDraft = "typed";
      await d.testConnection();
      expect(calls.find((c) => c.cmd === "test_metadata_connection")!.args).toEqual({ apiKey: "typed" });
      expect(d.testResult?.ok).toBe(true);
      calls.length = 0;
      d.keyDraft = "   ";
      await d.testConnection();
      expect(calls.find((c) => c.cmd === "test_metadata_connection")!.args).toEqual({ apiKey: null });
    }
    // cache : statistiques puis vidage
    {
      await resetBeforeTest();
      await d.refreshStats();
      expect(d.stats).toEqual({ entries: 3, oldest_fetched_at: 1000, size_bytes: 2700 });
      await d.clearCache();
      expect(calls.some((c) => c.cmd === "clear_metadata_cache")).toBe(true);
      expect(d.stats?.entries).toBe(0);
      expect(d.stats?.oldest_fetched_at).toBeNull();
      expect(d.kept).toBeNull(); // liste jamais ouverte : pas relue pour rien
    }
    // recherches gardées : suppression choisie, échec, puis vidage, la liste suit
    {
      await resetBeforeTest();
      await d.loadKept();
      expect(d.kept?.length).toBe(3);
      expect(await d.deleteKept([])).toBeNull();
      expect(await d.deleteKept(["k0", "k2"])).toBe(2);
      expect(calls.find((c) => c.cmd === "delete_metadata_cache_entries")!.args).toEqual({ keys: ["k0", "k2"] });
      expect(d.kept?.length).toBe(1);
      expect(d.stats?.entries).toBe(1);
      failDelete = true;
      expect(await d.deleteKept(["k0"])).toBeNull();
      failDelete = false;
      expect(d.kept?.length).toBe(1);
      expect(d.clearing).toBe(false);
      expect(await d.clearCache()).toBe(1);
      expect(d.kept).toEqual([]);
    }
  });
});
