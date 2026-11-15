import { describe, it, expect, vi, beforeEach } from "vitest";
import { DEFAULT_ENCODER_TAG, DEFAULT_TITLE_MODE, sanitizeEncoderTag, sanitizeTitleMode } from "../encoding/outputMetadata";


/**
 * Métadonnées de sortie : titre du fichier + mention « encodeur ».
 *  1. module pur `outputMetadata.ts` ;
 *  2. intégration au store de préférences : persistance, chargement d'anciennes
 *     configs, préréglages (surcharge par fichier).
 * Le côté Rust est couvert par `tests_build_ffmpeg_args.rs` / `tests_encode_job_contract.rs`.
 */

// ─── Mocks Tauri + localStorage (en mémoire) ──────────────────────────────────
const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => vi.fn()),
}));

function stubLocalStorage(seed: Record<string, string> = {}) {
  const mem = new Map<string, string>(Object.entries(seed));
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
  });
  return mem;
}

/** Store tout neuf (modules ré-importés) avec un localStorage initial donné. */
async function freshPrefs(seed: Record<string, string> = {}) {
  vi.resetModules();
  const mem = stubLocalStorage(seed);
  const { prefs } = await import("../prefs/prefs.store.svelte");
  return { prefs, mem };
}

beforeEach(() => {
  invokeMock.mockReset();
  invokeMock.mockResolvedValue(undefined);
});

// ═════════════════════════════════════════════════════════════════════════════
// Module pur
// ═════════════════════════════════════════════════════════════════════════════

describe("valeurs et défauts", () => {
  it("valeurs et défauts", () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
      invokeMock.mockResolvedValue(undefined);
    };
    // les défauts reproduisent le comportement historique
    {
      resetBeforeTest();
      expect(DEFAULT_TITLE_MODE).toBe("keep");
      expect(DEFAULT_ENCODER_TAG).toBe("ffmpeg");
    }
    // sanitize* : valeur inconnue → défaut sûr (jamais d'écriture surprise)
    {
      resetBeforeTest();
      expect(sanitizeTitleMode("clear")).toBe("clear");
      expect(sanitizeTitleMode("n'importe quoi")).toBe("keep");
      expect(sanitizeTitleMode(undefined)).toBe("keep");
      expect(sanitizeEncoderTag("none")).toBe("none");
      expect(sanitizeEncoderTag(42)).toBe("ffmpeg");
      expect(sanitizeEncoderTag(undefined)).toBe("ffmpeg");
    }
  });
});




// ═════════════════════════════════════════════════════════════════════════════
// Store de préférences
// ═════════════════════════════════════════════════════════════════════════════

describe("préférences globales", () => {
  it("préférences globales", async () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
      invokeMock.mockResolvedValue(undefined);
    };
    // acceptent les valeurs valides et refusent les inconnues (valeur précédente conservée)
    {
      resetBeforeTest();
      const { prefs } = await freshPrefs();
      prefs.setTitleMode("cleaned");
      prefs.setEncoderTag("rencodex");
      expect([prefs.titleMode, prefs.encoderTag]).toEqual(["cleaned", "rencodex"]);
  
      prefs.setTitleMode("bogus" as never);
      prefs.setEncoderTag("" as never);
      expect([prefs.titleMode, prefs.encoderTag]).toEqual(["cleaned", "rencodex"]);
    }
    // sont envoyées au backend avec les autres préférences (clés snake_case)
    {
      resetBeforeTest();
      const { prefs } = await freshPrefs();
      prefs.setTitleMode("clear");
      prefs.setEncoderTag("none");
      expect(await prefs.flush()).toBe(true);
  
      const call = invokeMock.mock.calls.find((c) => c[0] === "save_encoding_prefs")!;
      expect(call).toBeDefined();
      expect(call[1].prefs).toMatchObject({ title_mode: "clear", encoder_tag: "none" });
    }
    // ancienne config (champs absents) : comportement historique
    {
      resetBeforeTest();
      const { prefs } = await freshPrefs();
      prefs.setTitleMode("clear");
      prefs.setEncoderTag("none");
      invokeMock.mockImplementation(async (cmd: string) =>
        cmd === "load_encoding_prefs" ? { crf: 24 } : undefined,
      );
      await prefs.load();
      expect([prefs.titleMode, prefs.encoderTag]).toEqual(["keep", "ffmpeg"]);
    }
    // config abîmée (valeurs inconnues) : comportement historique
    {
      resetBeforeTest();
      const { prefs } = await freshPrefs();
      invokeMock.mockImplementation(async (cmd: string) =>
        cmd === "load_encoding_prefs" ? { title_mode: "CLEAR", encoder_tag: 7 } : undefined,
      );
      await prefs.load();
      expect([prefs.titleMode, prefs.encoderTag]).toEqual(["keep", "ffmpeg"]);
    }
  });

});

describe("préréglages : surcharge par fichier", () => {
  it("préréglages : surcharge par fichier", async () => {
    const resetBeforeTest = () => {
      invokeMock.mockReset();
      invokeMock.mockResolvedValue(undefined);
    };
    // settingsFor : le préréglage du fichier l'emporte sur les réglages globaux
    {
      resetBeforeTest();
      const { prefs } = await freshPrefs();
      prefs.setTitleMode("cleaned");
      prefs.setEncoderTag("rencodex");
      const p = prefs.saveEncodePreset("Meta", { includeMetadata: true })!;
  
      prefs.setTitleMode("keep");
      prefs.setEncoderTag("ffmpeg");
  
      expect(prefs.settingsFor(p.id)).toMatchObject({ titleMode: "cleaned", encoderTag: "rencodex" });
      // Sans préréglage propre : réglages globaux.
      expect(prefs.settingsFor(null)).toMatchObject({ titleMode: "keep", encoderTag: "ffmpeg" });
      // Préréglage supprimé / inconnu : réglages globaux.
      expect(prefs.settingsFor("disparu")).toMatchObject({ titleMode: "keep", encoderTag: "ffmpeg" });
    }
    // settingsFor : un préréglage sans métadonnées laisse les réglages globaux s'appliquer
    {
      resetBeforeTest();
      const { prefs } = await freshPrefs();
      const p = prefs.saveEncodePreset("Sans méta")!;
      prefs.setTitleMode("clear");
      prefs.setEncoderTag("none");
  
      expect(prefs.settingsFor(p.id)).toMatchObject({ titleMode: "clear", encoderTag: "none" });
    }
    // applyPreset ne touche aux réglages globaux que si le préréglage embarque les métadonnées
    {
      resetBeforeTest();
      const { prefs } = await freshPrefs();
      prefs.setTitleMode("cleaned");
      prefs.setEncoderTag("rencodex");
      const withMeta = prefs.saveEncodePreset("Meta", { includeMetadata: true })!;
      // L'id d'un préréglage créé vient de `Date.now()` : deux créations dans la même
      // milliseconde auraient le même id (impossible à la main, possible dans un test).
      await new Promise((r) => setTimeout(r, 5));
      const without = prefs.saveEncodePreset("Sans méta")!;
      expect(without.id).not.toBe(withMeta.id);
  
      prefs.setTitleMode("keep");
      prefs.setEncoderTag("ffmpeg");
      prefs.applyPreset(without.id);
      expect([prefs.titleMode, prefs.encoderTag]).toEqual(["keep", "ffmpeg"]);
  
      prefs.applyPreset(withMeta.id);
      expect([prefs.titleMode, prefs.encoderTag]).toEqual(["cleaned", "rencodex"]);
    }
    // préréglage importé / abîmé : les valeurs inconnues sont écartées, les valides gardées
    {
      resetBeforeTest();
      const bad = [{
        id: "enc_custom_2", label: "Abîmé", crf: 22, preset: "p5", videoMode: "encode",
        audioCodecRules: {}, audioBitrate: 192, spatialAq: false, temporalAq: false,
        aqStrength: 8, multipass: "disabled", titleMode: "bogus", encoderTag: "none",
      }];
      const { prefs } = await freshPrefs({ "rencodeX:encodePresets": JSON.stringify(bad) });
  
      const p = prefs.allEncodePresets().find((x) => x.id === "enc_custom_2")!;
      expect(p.titleMode).toBeUndefined();
      expect(p.encoderTag).toBe("none");
    }
  });
});
