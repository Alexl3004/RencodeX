import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  DEFAULT_ENCODER_TAG,
  DEFAULT_TITLE_MODE,
  ENCODER_BRAND,
  ENCODER_OPTIONS,
  TITLE_OPTIONS,
  cleanedTitleOf,
  encoderTagLabel,
  isEncoderTagMode,
  isTitleMode,
  metadataSummary,
  sanitizeEncoderTag,
  sanitizeTitleMode,
  titleModeLabel,
} from "../encoding/outputMetadata";
import { ENCODER_TAG_MODES, TITLE_MODES } from "../types";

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
  it("les défauts reproduisent le comportement historique", () => {
    expect(DEFAULT_TITLE_MODE).toBe("keep");
    expect(DEFAULT_ENCODER_TAG).toBe("ffmpeg");
  });

  it("les modes sont exactement ceux du contrat Rust", () => {
    expect([...TITLE_MODES]).toEqual(["keep", "clear", "cleaned"]);
    expect([...ENCODER_TAG_MODES]).toEqual(["ffmpeg", "rencodex", "none"]);
  });

  it("isTitleMode / isEncoderTagMode : seules les valeurs exactes passent", () => {
    for (const m of TITLE_MODES) expect(isTitleMode(m)).toBe(true);
    for (const m of ENCODER_TAG_MODES) expect(isEncoderTagMode(m)).toBe(true);

    for (const bad of ["", "KEEP", "Clear", "none", " keep", null, undefined, 1, {}, []]) {
      expect(isTitleMode(bad)).toBe(false);
    }
    for (const bad of ["", "FFmpeg", "RenCodeX", "keep", null, undefined, 0, {}]) {
      expect(isEncoderTagMode(bad)).toBe(false);
    }
  });

  it("sanitize* : valeur inconnue → défaut sûr (jamais d'écriture surprise)", () => {
    expect(sanitizeTitleMode("clear")).toBe("clear");
    expect(sanitizeTitleMode("n'importe quoi")).toBe("keep");
    expect(sanitizeTitleMode(undefined)).toBe("keep");
    expect(sanitizeEncoderTag("none")).toBe("none");
    expect(sanitizeEncoderTag(42)).toBe("ffmpeg");
    expect(sanitizeEncoderTag(undefined)).toBe("ffmpeg");
  });
});

describe("options affichées dans l'onglet Conteneur", () => {
  it("proposent exactement un choix par mode, dans l'ordre du contrat", () => {
    expect(TITLE_OPTIONS.map((o) => o.id)).toEqual([...TITLE_MODES]);
    expect(ENCODER_OPTIONS.map((o) => o.id)).toEqual([...ENCODER_TAG_MODES]);
  });

  it("seule l'option par défaut porte le badge « Par défaut »", () => {
    expect(TITLE_OPTIONS.filter((o) => o.badge).map((o) => o.id)).toEqual([DEFAULT_TITLE_MODE]);
    expect(ENCODER_OPTIONS.filter((o) => o.badge).map((o) => o.id)).toEqual([DEFAULT_ENCODER_TAG]);
  });

  it("libellés et descriptions sont renseignés", () => {
    for (const o of [...TITLE_OPTIONS, ...ENCODER_OPTIONS]) {
      expect(o.label.length).toBeGreaterThan(0);
      expect(o.desc.length).toBeGreaterThan(10);
    }
  });

  it("l'option RenCodeX nomme la marque et avertit de la limite du tag fichier", () => {
    const o = ENCODER_OPTIONS.find((x) => x.id === "rencodex")!;
    expect(o.label).toContain(ENCODER_BRAND);
    expect(o.desc).toContain("Lavf");
  });

  it("l'option « Supprimer » ne promet pas une suppression totale", () => {
    const o = ENCODER_OPTIONS.find((x) => x.id === "none")!;
    expect(o.desc).toMatch(/subsiste/);
  });
});

describe("résumés", () => {
  it("libellés courts de chaque mode", () => {
    expect(titleModeLabel("keep")).toBe("Titre conservé");
    expect(titleModeLabel("clear")).toBe("Titre vidé");
    expect(titleModeLabel("cleaned")).toBe("Titre = nom nettoyé");
    expect(encoderTagLabel("ffmpeg")).toBe("Encodeur FFmpeg");
    expect(encoderTagLabel("rencodex")).toBe("Encodeur RenCodeX");
    expect(encoderTagLabel("none")).toBe("Encodeur sans version");
  });

  it("metadataSummary : « Inchangé » quand le préréglage n'embarque rien", () => {
    expect(metadataSummary(undefined, undefined)).toBe("Inchangé");
  });

  it("metadataSummary : un champ manquant est complété par son défaut", () => {
    expect(metadataSummary("clear", undefined)).toBe("Titre vidé · Encodeur FFmpeg");
    expect(metadataSummary(undefined, "none")).toBe("Titre conservé · Encodeur sans version");
    expect(metadataSummary("cleaned", "rencodex")).toBe("Titre = nom nettoyé · Encodeur RenCodeX");
  });
});

describe("cleanedTitleOf", () => {
  it("renvoie le nom de sortie tel quel quand il est propre", () => {
    expect(cleanedTitleOf("Film (2020) FRENCH 1080p")).toBe("Film (2020) FRENCH 1080p");
  });

  it("retire les caractères de contrôle et les espaces de bord, garde l'espace interne et l'unicode", () => {
    expect(cleanedTitleOf("  Amélie\n — 2001\t ")).toBe("Amélie — 2001");
    expect(cleanedTitleOf("a\u0000b\u007fc\u0085d")).toBe("abcd");
  });

  it("tolère l'absence de nom", () => {
    expect(cleanedTitleOf("")).toBe("");
    expect(cleanedTitleOf(undefined)).toBe("");
    expect(cleanedTitleOf(null)).toBe("");
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Store de préférences
// ═════════════════════════════════════════════════════════════════════════════

describe("préférences globales", () => {
  it("valent par défaut le comportement historique", async () => {
    const { prefs } = await freshPrefs();
    expect(prefs.titleMode).toBe("keep");
    expect(prefs.encoderTag).toBe("ffmpeg");
  });

  it("acceptent les valeurs valides et refusent les inconnues (valeur précédente conservée)", async () => {
    const { prefs } = await freshPrefs();
    prefs.setTitleMode("cleaned");
    prefs.setEncoderTag("rencodex");
    expect([prefs.titleMode, prefs.encoderTag]).toEqual(["cleaned", "rencodex"]);

    prefs.setTitleMode("bogus" as never);
    prefs.setEncoderTag("" as never);
    expect([prefs.titleMode, prefs.encoderTag]).toEqual(["cleaned", "rencodex"]);
  });

  it("sont envoyées au backend avec les autres préférences (clés snake_case)", async () => {
    const { prefs } = await freshPrefs();
    prefs.setTitleMode("clear");
    prefs.setEncoderTag("none");
    expect(await prefs.flush()).toBe(true);

    const call = invokeMock.mock.calls.find((c) => c[0] === "save_encoding_prefs")!;
    expect(call).toBeDefined();
    expect(call[1].prefs).toMatchObject({ title_mode: "clear", encoder_tag: "none" });
  });

  it("sont relues depuis le backend", async () => {
    const { prefs } = await freshPrefs();
    invokeMock.mockImplementation(async (cmd: string) =>
      cmd === "load_encoding_prefs" ? { title_mode: "cleaned", encoder_tag: "none" } : undefined,
    );
    await prefs.load();
    expect([prefs.titleMode, prefs.encoderTag]).toEqual(["cleaned", "none"]);
  });

  it("ancienne config (champs absents) : comportement historique", async () => {
    const { prefs } = await freshPrefs();
    prefs.setTitleMode("clear");
    prefs.setEncoderTag("none");
    invokeMock.mockImplementation(async (cmd: string) =>
      cmd === "load_encoding_prefs" ? { crf: 24 } : undefined,
    );
    await prefs.load();
    expect([prefs.titleMode, prefs.encoderTag]).toEqual(["keep", "ffmpeg"]);
  });

  it("config abîmée (valeurs inconnues) : comportement historique", async () => {
    const { prefs } = await freshPrefs();
    invokeMock.mockImplementation(async (cmd: string) =>
      cmd === "load_encoding_prefs" ? { title_mode: "CLEAR", encoder_tag: 7 } : undefined,
    );
    await prefs.load();
    expect([prefs.titleMode, prefs.encoderTag]).toEqual(["keep", "ffmpeg"]);
  });

  it("resetToDefault les remet aux défauts", async () => {
    const { prefs } = await freshPrefs();
    prefs.setTitleMode("clear");
    prefs.setEncoderTag("rencodex");
    prefs.resetToDefault();
    expect([prefs.titleMode, prefs.encoderTag]).toEqual(["keep", "ffmpeg"]);
  });
});

describe("préréglages : surcharge par fichier", () => {
  it("un préréglage créé AVEC l'option embarque les deux réglages", async () => {
    const { prefs } = await freshPrefs();
    prefs.setTitleMode("clear");
    prefs.setEncoderTag("none");
    const p = prefs.saveEncodePreset("Archive propre", { includeMetadata: true })!;
    expect(p.titleMode).toBe("clear");
    expect(p.encoderTag).toBe("none");
  });

  it("un préréglage créé SANS l'option n'embarque rien", async () => {
    const { prefs } = await freshPrefs();
    prefs.setTitleMode("clear");
    const p = prefs.saveEncodePreset("Sans méta")!;
    expect(p.titleMode).toBeUndefined();
    expect(p.encoderTag).toBeUndefined();
  });

  it("settingsFor : le préréglage du fichier l'emporte sur les réglages globaux", async () => {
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
  });

  it("settingsFor : un préréglage sans métadonnées laisse les réglages globaux s'appliquer", async () => {
    const { prefs } = await freshPrefs();
    const p = prefs.saveEncodePreset("Sans méta")!;
    prefs.setTitleMode("clear");
    prefs.setEncoderTag("none");

    expect(prefs.settingsFor(p.id)).toMatchObject({ titleMode: "clear", encoderTag: "none" });
  });

  it("applyPreset ne touche aux réglages globaux que si le préréglage embarque les métadonnées", async () => {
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
  });

  it("overwriteEncodePreset : sans option explicite, conserve la présence des métadonnées et les met à jour", async () => {
    const { prefs } = await freshPrefs();
    prefs.setTitleMode("clear");
    const p = prefs.saveEncodePreset("Meta", { includeMetadata: true })!;

    prefs.setTitleMode("cleaned");
    prefs.setEncoderTag("none");
    prefs.overwriteEncodePreset(p.id);

    const after = prefs.allEncodePresets().find((x) => x.id === p.id)!;
    expect([after.titleMode, after.encoderTag]).toEqual(["cleaned", "none"]);
  });

  it("overwriteEncodePreset : décocher l'option retire les métadonnées du préréglage", async () => {
    const { prefs } = await freshPrefs();
    const p = prefs.saveEncodePreset("Meta", { includeMetadata: true })!;
    prefs.overwriteEncodePreset(p.id, { includeMetadata: false });

    const after = prefs.allEncodePresets().find((x) => x.id === p.id)!;
    expect(after.titleMode).toBeUndefined();
    expect(after.encoderTag).toBeUndefined();
  });

  it("persiste dans le localStorage et se relit au redémarrage", async () => {
    const first = await freshPrefs();
    first.prefs.setTitleMode("clear");
    first.prefs.setEncoderTag("rencodex");
    const p = first.prefs.saveEncodePreset("Meta", { includeMetadata: true })!;

    // « Redémarrage » : nouveau store, même localStorage.
    const second = await freshPrefs(Object.fromEntries(first.mem));
    const reloaded = second.prefs.allEncodePresets().find((x) => x.id === p.id)!;
    expect([reloaded.titleMode, reloaded.encoderTag]).toEqual(["clear", "rencodex"]);
  });

  it("anciens préréglages (sans les champs) : relus tels quels, sans métadonnées", async () => {
    const legacy = [{
      id: "enc_custom_1", label: "Ancien", crf: 22, preset: "p5", videoMode: "encode",
      audioCodecRules: {}, audioBitrate: 192, spatialAq: false, temporalAq: false,
      aqStrength: 8, multipass: "disabled", container: "mp4",
    }];
    const { prefs } = await freshPrefs({ "rencodeX:encodePresets": JSON.stringify(legacy) });

    const p = prefs.allEncodePresets().find((x) => x.id === "enc_custom_1")!;
    expect(p).toBeDefined();
    expect(p.container).toBe("mp4");
    expect(p.titleMode).toBeUndefined();
    expect(p.encoderTag).toBeUndefined();
  });

  it("préréglage importé / abîmé : les valeurs inconnues sont écartées, les valides gardées", async () => {
    const bad = [{
      id: "enc_custom_2", label: "Abîmé", crf: 22, preset: "p5", videoMode: "encode",
      audioCodecRules: {}, audioBitrate: 192, spatialAq: false, temporalAq: false,
      aqStrength: 8, multipass: "disabled", titleMode: "bogus", encoderTag: "none",
    }];
    const { prefs } = await freshPrefs({ "rencodeX:encodePresets": JSON.stringify(bad) });

    const p = prefs.allEncodePresets().find((x) => x.id === "enc_custom_2")!;
    expect(p.titleMode).toBeUndefined();
    expect(p.encoderTag).toBe("none");
  });
});
