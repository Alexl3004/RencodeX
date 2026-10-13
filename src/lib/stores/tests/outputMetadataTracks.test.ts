import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  CHAPTERS_OPTIONS,
  DEFAULT_CHAPTERS_MODE,
  DEFAULT_TRACK_TITLE_MODE,
  TRACK_TITLE_OPTIONS,
  chaptersModeLabel,
  hasMetadataSettings,
  isChaptersMode,
  isTrackTitleMode,
  metadataSummary,
  sanitizeChaptersMode,
  sanitizeTrackTitleMode,
  trackTitleModeLabel,
} from "../encoding/outputMetadata";
import { CHAPTERS_MODES, TRACK_TITLE_MODES } from "../types";

/**
 * Titres des pistes audio (Conserver / Effacer / Normaliser) et chapitres (Conserver / Supprimer).
 *  1. module pur `outputMetadata.ts` ;
 *  2. store de préférences : persistance, anciennes configs, préréglages (surcharge par fichier).
 * Le côté Rust (arguments FFmpeg) est couvert par `tests_build_ffmpeg_args.rs`,
 * le contrat front ↔ back par `encodeJobContract.test.ts` / `tests_encode_job_contract.rs`.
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
    expect(DEFAULT_TRACK_TITLE_MODE).toBe("keep");
    expect(DEFAULT_CHAPTERS_MODE).toBe("keep");
  });

  it("les modes sont exactement ceux du contrat Rust", () => {
    expect([...TRACK_TITLE_MODES]).toEqual(["keep", "clear", "normalize"]);
    expect([...CHAPTERS_MODES]).toEqual(["keep", "remove"]);
  });

  it("isTrackTitleMode / isChaptersMode : seules les valeurs exactes passent", () => {
    for (const m of TRACK_TITLE_MODES) expect(isTrackTitleMode(m)).toBe(true);
    for (const m of CHAPTERS_MODES) expect(isChaptersMode(m)).toBe(true);

    for (const bad of ["", "KEEP", "Normalize", "cleaned", " keep", null, undefined, 1, {}, []]) {
      expect(isTrackTitleMode(bad)).toBe(false);
    }
    for (const bad of ["", "REMOVE", "Remove", "clear", "none", null, undefined, 0, {}]) {
      expect(isChaptersMode(bad)).toBe(false);
    }
  });

  it("sanitize* : valeur inconnue → défaut sûr (jamais d'effacement surprise)", () => {
    expect(sanitizeTrackTitleMode("normalize")).toBe("normalize");
    expect(sanitizeTrackTitleMode("clear")).toBe("clear");
    expect(sanitizeTrackTitleMode("n'importe quoi")).toBe("keep");
    expect(sanitizeTrackTitleMode(undefined)).toBe("keep");
    expect(sanitizeChaptersMode("remove")).toBe("remove");
    expect(sanitizeChaptersMode("REMOVE")).toBe("keep");
    expect(sanitizeChaptersMode(7)).toBe("keep");
    expect(sanitizeChaptersMode(undefined)).toBe("keep");
  });
});

describe("options affichées dans l'onglet Conteneur", () => {
  it("proposent exactement un choix par mode, dans l'ordre du contrat", () => {
    expect(TRACK_TITLE_OPTIONS.map((o) => o.id)).toEqual([...TRACK_TITLE_MODES]);
    expect(CHAPTERS_OPTIONS.map((o) => o.id)).toEqual([...CHAPTERS_MODES]);
  });

  it("seule l'option par défaut porte le badge « Par défaut »", () => {
    expect(TRACK_TITLE_OPTIONS.filter((o) => o.badge).map((o) => o.id)).toEqual([DEFAULT_TRACK_TITLE_MODE]);
    expect(CHAPTERS_OPTIONS.filter((o) => o.badge).map((o) => o.id)).toEqual([DEFAULT_CHAPTERS_MODE]);
  });

  it("libellés (Conserver / Effacer / Normaliser · Conserver / Supprimer) et descriptions renseignés", () => {
    expect(TRACK_TITLE_OPTIONS.map((o) => o.label)).toEqual(["Conserver", "Effacer", "Normaliser"]);
    expect(CHAPTERS_OPTIONS.map((o) => o.label)).toEqual(["Conserver", "Supprimer"]);
    for (const o of [...TRACK_TITLE_OPTIONS, ...CHAPTERS_OPTIONS]) {
      expect(o.desc.length).toBeGreaterThan(10);
    }
  });

  it("l'option « Normaliser » donne l'exemple attendu", () => {
    const o = TRACK_TITLE_OPTIONS.find((x) => x.id === "normalize")!;
    expect(o.desc).toContain("Français 5.1");
  });
});

describe("résumés", () => {
  it("libellés courts de chaque mode", () => {
    expect(trackTitleModeLabel("keep")).toBe("Titres pistes conservés");
    expect(trackTitleModeLabel("clear")).toBe("Titres pistes effacés");
    expect(trackTitleModeLabel("normalize")).toBe("Titres pistes normalisés");
    expect(chaptersModeLabel("keep")).toBe("Chapitres conservés");
    expect(chaptersModeLabel("remove")).toBe("Chapitres supprimés");
  });

  it("metadataSummary : « Inchangé » seulement si RIEN n'est embarqué", () => {
    expect(metadataSummary(undefined, undefined, undefined, undefined)).toBe("Inchangé");
    expect(metadataSummary(undefined, undefined, "clear", undefined)).not.toBe("Inchangé");
    expect(metadataSummary(undefined, undefined, undefined, "remove")).not.toBe("Inchangé");
  });

  it("metadataSummary : un ancien préréglage (titre + encodeur) garde exactement son résumé", () => {
    expect(metadataSummary("clear", "none")).toBe("Titre vidé · Encodeur sans version");
    expect(metadataSummary("clear", "none", undefined, undefined)).toBe("Titre vidé · Encodeur sans version");
  });

  it("metadataSummary : ajoute titres de pistes et chapitres quand ils sont embarqués", () => {
    expect(metadataSummary("keep", "ffmpeg", "normalize", "remove")).toBe(
      "Titre conservé · Encodeur FFmpeg · Titres pistes normalisés · Chapitres supprimés",
    );
    expect(metadataSummary(undefined, undefined, "clear", undefined)).toBe(
      "Titre conservé · Encodeur FFmpeg · Titres pistes effacés",
    );
  });

  it("hasMetadataSettings : vrai dès qu'un des quatre réglages est embarqué", () => {
    expect(hasMetadataSettings({})).toBe(false);
    expect(hasMetadataSettings({ titleMode: "keep" })).toBe(true);
    expect(hasMetadataSettings({ encoderTag: "none" })).toBe(true);
    expect(hasMetadataSettings({ trackTitleMode: "keep" })).toBe(true);
    expect(hasMetadataSettings({ chaptersMode: "keep" })).toBe(true);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Store de préférences
// ═════════════════════════════════════════════════════════════════════════════

describe("préférences globales", () => {
  it("valent par défaut le comportement historique", async () => {
    const { prefs } = await freshPrefs();
    expect(prefs.trackTitleMode).toBe("keep");
    expect(prefs.chaptersMode).toBe("keep");
  });

  it("acceptent les valeurs valides et refusent les inconnues (valeur précédente conservée)", async () => {
    const { prefs } = await freshPrefs();
    prefs.setTrackTitleMode("normalize");
    prefs.setChaptersMode("remove");
    expect([prefs.trackTitleMode, prefs.chaptersMode]).toEqual(["normalize", "remove"]);

    prefs.setTrackTitleMode("bogus" as never);
    prefs.setChaptersMode("" as never);
    expect([prefs.trackTitleMode, prefs.chaptersMode]).toEqual(["normalize", "remove"]);
  });

  it("sont envoyées au backend avec les autres préférences (clés snake_case)", async () => {
    const { prefs } = await freshPrefs();
    prefs.setTrackTitleMode("clear");
    prefs.setChaptersMode("remove");
    expect(await prefs.flush()).toBe(true);

    const call = invokeMock.mock.calls.find((c) => c[0] === "save_encoding_prefs")!;
    expect(call).toBeDefined();
    expect(call[1].prefs).toMatchObject({ track_title_mode: "clear", chapters_mode: "remove" });
  });

  it("par défaut, le backend reçoit « keep » / « keep »", async () => {
    const { prefs } = await freshPrefs();
    prefs.setCrf(24); // déclenche une sauvegarde sans toucher aux nouveaux réglages
    expect(await prefs.flush()).toBe(true);

    const call = invokeMock.mock.calls.find((c) => c[0] === "save_encoding_prefs")!;
    expect(call[1].prefs).toMatchObject({ track_title_mode: "keep", chapters_mode: "keep" });
  });

  it("sont relues depuis le backend", async () => {
    const { prefs } = await freshPrefs();
    invokeMock.mockImplementation(async (cmd: string) =>
      cmd === "load_encoding_prefs" ? { track_title_mode: "normalize", chapters_mode: "remove" } : undefined,
    );
    await prefs.load();
    expect([prefs.trackTitleMode, prefs.chaptersMode]).toEqual(["normalize", "remove"]);
  });

  it("ancienne config (champs absents) : comportement historique", async () => {
    const { prefs } = await freshPrefs();
    prefs.setTrackTitleMode("clear");
    prefs.setChaptersMode("remove");
    invokeMock.mockImplementation(async (cmd: string) =>
      cmd === "load_encoding_prefs" ? { crf: 24 } : undefined,
    );
    await prefs.load();
    expect([prefs.trackTitleMode, prefs.chaptersMode]).toEqual(["keep", "keep"]);
  });

  it("config abîmée (valeurs inconnues) : comportement historique", async () => {
    const { prefs } = await freshPrefs();
    invokeMock.mockImplementation(async (cmd: string) =>
      cmd === "load_encoding_prefs" ? { track_title_mode: "CLEAR", chapters_mode: 7 } : undefined,
    );
    await prefs.load();
    expect([prefs.trackTitleMode, prefs.chaptersMode]).toEqual(["keep", "keep"]);
  });

  it("resetToDefault les remet aux défauts", async () => {
    const { prefs } = await freshPrefs();
    prefs.setTrackTitleMode("normalize");
    prefs.setChaptersMode("remove");
    prefs.resetToDefault();
    expect([prefs.trackTitleMode, prefs.chaptersMode]).toEqual(["keep", "keep"]);
  });
});

describe("préréglages : surcharge par fichier", () => {
  it("un préréglage créé AVEC l'option embarque les quatre réglages de métadonnées", async () => {
    const { prefs } = await freshPrefs();
    prefs.setTitleMode("clear");
    prefs.setTrackTitleMode("normalize");
    prefs.setChaptersMode("remove");
    const p = prefs.saveEncodePreset("Archive propre", { includeMetadata: true })!;
    expect(p.titleMode).toBe("clear");
    expect(p.encoderTag).toBe("ffmpeg");
    expect(p.trackTitleMode).toBe("normalize");
    expect(p.chaptersMode).toBe("remove");
  });

  it("un préréglage créé SANS l'option n'embarque rien", async () => {
    const { prefs } = await freshPrefs();
    prefs.setTrackTitleMode("clear");
    prefs.setChaptersMode("remove");
    const p = prefs.saveEncodePreset("Sans méta")!;
    expect(p.trackTitleMode).toBeUndefined();
    expect(p.chaptersMode).toBeUndefined();
  });

  it("settingsFor : le préréglage du fichier l'emporte sur les réglages globaux", async () => {
    const { prefs } = await freshPrefs();
    prefs.setTrackTitleMode("normalize");
    prefs.setChaptersMode("remove");
    const p = prefs.saveEncodePreset("Pistes", { includeMetadata: true })!;

    prefs.setTrackTitleMode("keep");
    prefs.setChaptersMode("keep");

    expect(prefs.settingsFor(p.id)).toMatchObject({ trackTitleMode: "normalize", chaptersMode: "remove" });
    // Sans préréglage propre, ou préréglage disparu : réglages globaux.
    expect(prefs.settingsFor(null)).toMatchObject({ trackTitleMode: "keep", chaptersMode: "keep" });
    expect(prefs.settingsFor("disparu")).toMatchObject({ trackTitleMode: "keep", chaptersMode: "keep" });
  });

  it("settingsFor : un préréglage sans métadonnées laisse les réglages globaux s'appliquer", async () => {
    const { prefs } = await freshPrefs();
    const p = prefs.saveEncodePreset("Sans méta")!;
    prefs.setTrackTitleMode("clear");
    prefs.setChaptersMode("remove");

    expect(prefs.settingsFor(p.id)).toMatchObject({ trackTitleMode: "clear", chaptersMode: "remove" });
  });

  it("applyPreset ne touche aux réglages globaux que si le préréglage les embarque", async () => {
    const { prefs } = await freshPrefs();
    prefs.setTrackTitleMode("normalize");
    prefs.setChaptersMode("remove");
    const withMeta = prefs.saveEncodePreset("Meta", { includeMetadata: true })!;
    // L'id d'un préréglage créé vient de `Date.now()` : voir outputMetadata.test.ts.
    await new Promise((r) => setTimeout(r, 5));
    const without = prefs.saveEncodePreset("Sans méta")!;

    prefs.setTrackTitleMode("keep");
    prefs.setChaptersMode("keep");
    prefs.applyPreset(without.id);
    expect([prefs.trackTitleMode, prefs.chaptersMode]).toEqual(["keep", "keep"]);

    prefs.applyPreset(withMeta.id);
    expect([prefs.trackTitleMode, prefs.chaptersMode]).toEqual(["normalize", "remove"]);
  });

  it("overwriteEncodePreset : sans option explicite, met à jour les métadonnées embarquées", async () => {
    const { prefs } = await freshPrefs();
    const p = prefs.saveEncodePreset("Meta", { includeMetadata: true })!;

    prefs.setTrackTitleMode("clear");
    prefs.setChaptersMode("remove");
    prefs.overwriteEncodePreset(p.id);

    const after = prefs.allEncodePresets().find((x) => x.id === p.id)!;
    expect([after.trackTitleMode, after.chaptersMode]).toEqual(["clear", "remove"]);
  });

  it("overwriteEncodePreset : décocher l'option retire aussi titres de pistes et chapitres", async () => {
    const { prefs } = await freshPrefs();
    const p = prefs.saveEncodePreset("Meta", { includeMetadata: true })!;
    prefs.overwriteEncodePreset(p.id, { includeMetadata: false });

    const after = prefs.allEncodePresets().find((x) => x.id === p.id)!;
    expect(after.trackTitleMode).toBeUndefined();
    expect(after.chaptersMode).toBeUndefined();
  });

  it("persiste dans le localStorage et se relit au redémarrage", async () => {
    const first = await freshPrefs();
    first.prefs.setTrackTitleMode("normalize");
    first.prefs.setChaptersMode("remove");
    const p = first.prefs.saveEncodePreset("Meta", { includeMetadata: true })!;

    const second = await freshPrefs(Object.fromEntries(first.mem));
    const reloaded = second.prefs.allEncodePresets().find((x) => x.id === p.id)!;
    expect([reloaded.trackTitleMode, reloaded.chaptersMode]).toEqual(["normalize", "remove"]);
  });

  it("préréglage « métadonnées » d'avant ces réglages : relu tel quel, globaux inchangés à l'application", async () => {
    const legacy = [{
      id: "enc_custom_1", label: "Ancien", crf: 22, preset: "p5", videoMode: "encode",
      audioCodecRules: {}, audioBitrate: 192, spatialAq: false, temporalAq: false,
      aqStrength: 8, multipass: "disabled", titleMode: "clear", encoderTag: "none",
    }];
    const { prefs } = await freshPrefs({ "rencodeX:encodePresets": JSON.stringify(legacy) });

    const p = prefs.allEncodePresets().find((x) => x.id === "enc_custom_1")!;
    expect(p.titleMode).toBe("clear");
    expect(p.trackTitleMode).toBeUndefined();
    expect(p.chaptersMode).toBeUndefined();

    prefs.setTrackTitleMode("normalize");
    prefs.setChaptersMode("remove");
    prefs.applyPreset(p.id);
    expect([prefs.titleMode, prefs.trackTitleMode, prefs.chaptersMode]).toEqual(["clear", "normalize", "remove"]);
  });

  it("préréglage importé / abîmé : les valeurs inconnues sont écartées, les valides gardées", async () => {
    const bad = [{
      id: "enc_custom_2", label: "Abîmé", crf: 22, preset: "p5", videoMode: "encode",
      audioCodecRules: {}, audioBitrate: 192, spatialAq: false, temporalAq: false,
      aqStrength: 8, multipass: "disabled", trackTitleMode: "bogus", chaptersMode: "remove",
    }];
    const { prefs } = await freshPrefs({ "rencodeX:encodePresets": JSON.stringify(bad) });

    const p = prefs.allEncodePresets().find((x) => x.id === "enc_custom_2")!;
    expect(p.trackTitleMode).toBeUndefined();
    expect(p.chaptersMode).toBe("remove");
  });
});
