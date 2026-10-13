import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  ATTACHMENTS_OPTIONS,
  DEFAULT_ATTACHMENTS_MODE,
  DEFAULT_METADATA_MODE,
  METADATA_OPTIONS,
  attachmentsModeLabel,
  hasMetadataSettings,
  isAttachmentsMode,
  isMetadataMode,
  metadataModeLabel,
  metadataSummary,
  sanitizeAttachmentsMode,
  sanitizeMetadataMode,
  sourceTitleOf,
} from "../encoding/outputMetadata";
import { ATTACHMENTS_MODES, METADATA_MODES } from "../types";

/**
 * Tags globaux (Tout conserver / Tout effacer / Garder le titre seul) et pièces jointes
 * (Conserver / Supprimer).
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

describe("modes et défauts", () => {
  it("les défauts sont le comportement historique (tags conservés, pièces jointes non reprises)", () => {
    expect(DEFAULT_METADATA_MODE).toBe("keep");
    expect(DEFAULT_ATTACHMENTS_MODE).toBe("remove");
  });

  it("valeurs exactes du contrat", () => {
    expect([...METADATA_MODES]).toEqual(["keep", "clear", "title_only"]);
    expect([...ATTACHMENTS_MODES]).toEqual(["keep", "remove"]);
  });

  it("isMetadataMode / isAttachmentsMode : seules les valeurs exactes passent", () => {
    for (const m of METADATA_MODES) expect(isMetadataMode(m)).toBe(true);
    for (const m of ATTACHMENTS_MODES) expect(isAttachmentsMode(m)).toBe(true);
    for (const bad of ["", "KEEP", "title-only", "none", 1, null, undefined, {}]) {
      expect(isMetadataMode(bad)).toBe(false);
      expect(isAttachmentsMode(bad)).toBe(false);
    }
  });

  it("sanitize* : valeur valide conservée, sinon défaut sûr", () => {
    expect(sanitizeMetadataMode("title_only")).toBe("title_only");
    expect(sanitizeMetadataMode("CLEAR")).toBe("keep");
    expect(sanitizeMetadataMode(undefined)).toBe("keep");
    expect(sanitizeAttachmentsMode("keep")).toBe("keep");
    expect(sanitizeAttachmentsMode("KEEP")).toBe("remove");
    expect(sanitizeAttachmentsMode(7)).toBe("remove");
    expect(sanitizeAttachmentsMode(undefined)).toBe("remove");
  });
});

describe("options d'interface", () => {
  it("une option par mode (le défaut est listé en premier dans l'interface)", () => {
    expect(METADATA_OPTIONS.map((o) => o.id)).toEqual([...METADATA_MODES]);
    expect(ATTACHMENTS_OPTIONS.map((o) => o.id).sort()).toEqual([...ATTACHMENTS_MODES].sort());
    expect(ATTACHMENTS_OPTIONS[0].id).toBe(DEFAULT_ATTACHMENTS_MODE);
  });

  it("le badge « Par défaut » est sur le mode par défaut, et lui seul", () => {
    expect(METADATA_OPTIONS.filter((o) => o.badge).map((o) => o.id)).toEqual([DEFAULT_METADATA_MODE]);
    expect(ATTACHMENTS_OPTIONS.filter((o) => o.badge).map((o) => o.id)).toEqual([DEFAULT_ATTACHMENTS_MODE]);
  });

  it("libellés attendus et descriptions renseignées", () => {
    expect(METADATA_OPTIONS.map((o) => o.label)).toEqual(["Tout conserver", "Tout effacer", "Garder le titre seul"]);
    expect(ATTACHMENTS_OPTIONS.map((o) => o.label)).toEqual(["Supprimer", "Conserver"]);
    for (const o of [...METADATA_OPTIONS, ...ATTACHMENTS_OPTIONS]) expect(o.desc.length).toBeGreaterThan(10);
  });

  it("la description des pièces jointes mentionne la limite MP4", () => {
    expect(ATTACHMENTS_OPTIONS.find((o) => o.id === "keep")!.desc).toContain("MP4");
  });
});

describe("résumés", () => {
  it("libellés courts de chaque mode", () => {
    expect(metadataModeLabel("keep")).toBe("Tags conservés");
    expect(metadataModeLabel("clear")).toBe("Tags effacés");
    expect(metadataModeLabel("title_only")).toBe("Titre seul");
    expect(attachmentsModeLabel("keep")).toBe("Pièces jointes conservées");
    expect(attachmentsModeLabel("remove")).toBe("Pièces jointes supprimées");
  });

  it("metadataSummary : ajoute tags globaux et pièces jointes seulement s'ils sont embarqués", () => {
    // Ancien préréglage : résumé inchangé.
    expect(metadataSummary("clear", "none", undefined, undefined)).toBe("Titre vidé · Encodeur sans version");
    expect(metadataSummary("keep", "ffmpeg", "keep", "keep", "title_only", "keep")).toBe(
      "Titre conservé · Encodeur FFmpeg · Titres pistes conservés · Chapitres conservés · Titre seul · Pièces jointes conservées",
    );
    expect(metadataSummary(undefined, undefined, undefined, undefined, "clear", undefined)).toBe(
      "Titre conservé · Encodeur FFmpeg · Tags effacés",
    );
    expect(metadataSummary()).toBe("Inchangé");
  });

  it("hasMetadataSettings : vrai aussi quand seuls les nouveaux réglages sont embarqués", () => {
    expect(hasMetadataSettings({})).toBe(false);
    expect(hasMetadataSettings({ metadataMode: "keep" })).toBe(true);
    expect(hasMetadataSettings({ attachmentsMode: "remove" })).toBe(true);
  });
});

describe("sourceTitleOf", () => {
  it("lit le tag title, quelle que soit la casse de la clé", () => {
    expect(sourceTitleOf({ title: "Mon film" })).toBe("Mon film");
    expect(sourceTitleOf({ TITLE: "Mon film" })).toBe("Mon film");
    expect(sourceTitleOf({ Encoder: "x", Title: "Mon film" })).toBe("Mon film");
  });

  it("nettoie espaces de bord et caractères de contrôle", () => {
    expect(sourceTitleOf({ title: "  Mon\u0007 film \n" })).toBe("Mon film");
  });

  it("vide si absent ou si seul un autre tag existe", () => {
    expect(sourceTitleOf(undefined)).toBe("");
    expect(sourceTitleOf(null)).toBe("");
    expect(sourceTitleOf({})).toBe("");
    expect(sourceTitleOf({ subtitle: "x", encoder: "y" })).toBe("");
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Store de préférences
// ═════════════════════════════════════════════════════════════════════════════

describe("préférences globales", () => {
  it("valent par défaut le comportement historique", async () => {
    const { prefs } = await freshPrefs();
    expect(prefs.metadataMode).toBe("keep");
    expect(prefs.attachmentsMode).toBe("remove");
  });

  it("acceptent les valeurs valides et refusent les inconnues (valeur précédente conservée)", async () => {
    const { prefs } = await freshPrefs();
    prefs.setMetadataMode("title_only");
    prefs.setAttachmentsMode("keep");
    expect([prefs.metadataMode, prefs.attachmentsMode]).toEqual(["title_only", "keep"]);

    prefs.setMetadataMode("bogus" as never);
    prefs.setAttachmentsMode("" as never);
    expect([prefs.metadataMode, prefs.attachmentsMode]).toEqual(["title_only", "keep"]);
  });

  it("sont envoyées au backend avec les autres préférences (clés snake_case)", async () => {
    const { prefs } = await freshPrefs();
    prefs.setMetadataMode("clear");
    prefs.setAttachmentsMode("keep");
    expect(await prefs.flush()).toBe(true);

    const call = invokeMock.mock.calls.find((c) => c[0] === "save_encoding_prefs")!;
    expect(call).toBeDefined();
    expect(call[1].prefs).toMatchObject({ metadata_mode: "clear", attachments_mode: "keep" });
  });

  it("par défaut, le backend reçoit « keep » / « remove »", async () => {
    const { prefs } = await freshPrefs();
    prefs.setCrf(24);
    expect(await prefs.flush()).toBe(true);

    const call = invokeMock.mock.calls.find((c) => c[0] === "save_encoding_prefs")!;
    expect(call[1].prefs).toMatchObject({ metadata_mode: "keep", attachments_mode: "remove" });
  });

  it("sont relues depuis le backend", async () => {
    const { prefs } = await freshPrefs();
    invokeMock.mockImplementation(async (cmd: string) =>
      cmd === "load_encoding_prefs" ? { metadata_mode: "title_only", attachments_mode: "keep" } : undefined,
    );
    await prefs.load();
    expect([prefs.metadataMode, prefs.attachmentsMode]).toEqual(["title_only", "keep"]);
  });

  it("ancienne config (champs absents) : comportement historique", async () => {
    const { prefs } = await freshPrefs();
    prefs.setMetadataMode("clear");
    prefs.setAttachmentsMode("keep");
    invokeMock.mockImplementation(async (cmd: string) =>
      cmd === "load_encoding_prefs" ? { crf: 24 } : undefined,
    );
    await prefs.load();
    expect([prefs.metadataMode, prefs.attachmentsMode]).toEqual(["keep", "remove"]);
  });

  it("config abîmée (valeurs inconnues) : comportement historique", async () => {
    const { prefs } = await freshPrefs();
    invokeMock.mockImplementation(async (cmd: string) =>
      cmd === "load_encoding_prefs" ? { metadata_mode: "CLEAR", attachments_mode: 7 } : undefined,
    );
    await prefs.load();
    expect([prefs.metadataMode, prefs.attachmentsMode]).toEqual(["keep", "remove"]);
  });

  it("resetToDefault les remet aux défauts", async () => {
    const { prefs } = await freshPrefs();
    prefs.setMetadataMode("clear");
    prefs.setAttachmentsMode("keep");
    prefs.resetToDefault();
    expect([prefs.metadataMode, prefs.attachmentsMode]).toEqual(["keep", "remove"]);
  });
});

describe("préréglages : surcharge par fichier", () => {
  it("un préréglage créé AVEC l'option embarque tags globaux et pièces jointes", async () => {
    const { prefs } = await freshPrefs();
    prefs.setMetadataMode("title_only");
    prefs.setAttachmentsMode("keep");
    const p = prefs.saveEncodePreset("Archive propre", { includeMetadata: true })!;
    expect(p.metadataMode).toBe("title_only");
    expect(p.attachmentsMode).toBe("keep");
  });

  it("un préréglage créé SANS l'option n'embarque rien", async () => {
    const { prefs } = await freshPrefs();
    prefs.setMetadataMode("clear");
    prefs.setAttachmentsMode("keep");
    const p = prefs.saveEncodePreset("Sans méta")!;
    expect(p.metadataMode).toBeUndefined();
    expect(p.attachmentsMode).toBeUndefined();
  });

  it("settingsFor : le préréglage du fichier l'emporte sur les réglages globaux", async () => {
    const { prefs } = await freshPrefs();
    prefs.setMetadataMode("clear");
    prefs.setAttachmentsMode("keep");
    const p = prefs.saveEncodePreset("Tags", { includeMetadata: true })!;

    prefs.setMetadataMode("keep");
    prefs.setAttachmentsMode("remove");

    expect(prefs.settingsFor(p.id)).toMatchObject({ metadataMode: "clear", attachmentsMode: "keep" });
    expect(prefs.settingsFor(null)).toMatchObject({ metadataMode: "keep", attachmentsMode: "remove" });
    expect(prefs.settingsFor("disparu")).toMatchObject({ metadataMode: "keep", attachmentsMode: "remove" });
  });

  it("settingsFor : un préréglage sans métadonnées laisse les réglages globaux s'appliquer", async () => {
    const { prefs } = await freshPrefs();
    const p = prefs.saveEncodePreset("Sans méta")!;
    prefs.setMetadataMode("clear");
    prefs.setAttachmentsMode("keep");

    expect(prefs.settingsFor(p.id)).toMatchObject({ metadataMode: "clear", attachmentsMode: "keep" });
  });

  it("applyPreset ne touche aux réglages globaux que si le préréglage les embarque", async () => {
    const { prefs } = await freshPrefs();
    prefs.setMetadataMode("title_only");
    prefs.setAttachmentsMode("keep");
    const withMeta = prefs.saveEncodePreset("Meta", { includeMetadata: true })!;
    await new Promise((r) => setTimeout(r, 5)); // l'id vient de `Date.now()`
    const without = prefs.saveEncodePreset("Sans méta")!;

    prefs.setMetadataMode("keep");
    prefs.setAttachmentsMode("remove");
    prefs.applyPreset(without.id);
    expect([prefs.metadataMode, prefs.attachmentsMode]).toEqual(["keep", "remove"]);

    prefs.applyPreset(withMeta.id);
    expect([prefs.metadataMode, prefs.attachmentsMode]).toEqual(["title_only", "keep"]);
  });

  it("overwriteEncodePreset : met à jour, ou retire si l'option est décochée", async () => {
    const { prefs } = await freshPrefs();
    const p = prefs.saveEncodePreset("Meta", { includeMetadata: true })!;

    prefs.setMetadataMode("clear");
    prefs.setAttachmentsMode("keep");
    prefs.overwriteEncodePreset(p.id);
    let after = prefs.allEncodePresets().find((x) => x.id === p.id)!;
    expect([after.metadataMode, after.attachmentsMode]).toEqual(["clear", "keep"]);

    prefs.overwriteEncodePreset(p.id, { includeMetadata: false });
    after = prefs.allEncodePresets().find((x) => x.id === p.id)!;
    expect(after.metadataMode).toBeUndefined();
    expect(after.attachmentsMode).toBeUndefined();
  });

  it("persiste dans le localStorage et se relit au redémarrage", async () => {
    const first = await freshPrefs();
    first.prefs.setMetadataMode("title_only");
    first.prefs.setAttachmentsMode("keep");
    const p = first.prefs.saveEncodePreset("Meta", { includeMetadata: true })!;

    const second = await freshPrefs(Object.fromEntries(first.mem));
    const reloaded = second.prefs.allEncodePresets().find((x) => x.id === p.id)!;
    expect([reloaded.metadataMode, reloaded.attachmentsMode]).toEqual(["title_only", "keep"]);
  });

  it("préréglage d'avant ces réglages : relu tel quel, globaux inchangés à l'application", async () => {
    const legacy = [{
      id: "enc_custom_1", label: "Ancien", crf: 22, preset: "p5", videoMode: "encode",
      audioCodecRules: {}, audioBitrate: 192, spatialAq: false, temporalAq: false,
      aqStrength: 8, multipass: "disabled", titleMode: "clear", encoderTag: "none",
    }];
    const { prefs } = await freshPrefs({ "rencodeX:encodePresets": JSON.stringify(legacy) });

    const p = prefs.allEncodePresets().find((x) => x.id === "enc_custom_1")!;
    expect(p.metadataMode).toBeUndefined();
    expect(p.attachmentsMode).toBeUndefined();

    prefs.setMetadataMode("clear");
    prefs.setAttachmentsMode("keep");
    prefs.applyPreset(p.id);
    expect([prefs.metadataMode, prefs.attachmentsMode]).toEqual(["clear", "keep"]);
  });

  it("préréglage importé / abîmé : les valeurs inconnues sont écartées, les valides gardées", async () => {
    const bad = [{
      id: "enc_custom_2", label: "Abîmé", crf: 22, preset: "p5", videoMode: "encode",
      audioCodecRules: {}, audioBitrate: 192, spatialAq: false, temporalAq: false,
      aqStrength: 8, multipass: "disabled", metadataMode: "bogus", attachmentsMode: "keep",
    }];
    const { prefs } = await freshPrefs({ "rencodeX:encodePresets": JSON.stringify(bad) });

    const p = prefs.allEncodePresets().find((x) => x.id === "enc_custom_2")!;
    expect(p.metadataMode).toBeUndefined();
    expect(p.attachmentsMode).toBe("keep");
  });
});
