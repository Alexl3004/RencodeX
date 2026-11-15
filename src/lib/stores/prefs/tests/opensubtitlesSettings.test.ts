import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Tauri simulé : config persistée en mémoire + commandes OpenSubtitles ───────────────────────
let disk: Record<string, any> = {};
const calls: { cmd: string; args: any }[] = [];
let failSave = false;

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn((cmd: string, args: any) => {
    calls.push({ cmd, args });
    switch (cmd) {
      case "load_config": return Promise.resolve(structuredClone(disk));
      case "save_config":
        if (failSave) return Promise.reject("disque plein");
        disk = structuredClone(args.config);
        return Promise.resolve();
      case "test_opensubtitles_connection": return Promise.resolve({ ok: true, message: "Connexion à OpenSubtitles réussie.", user: { quota_remaining: 17, level: "Sub leecher" } });
      case "get_opensubtitles_quota": return Promise.resolve({ remaining: 12, reset_at: null });
      default: return Promise.resolve(undefined);
    }
  }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(() => Promise.resolve(() => {})) }));

const SECRETS = { api_key: "KEY-SECRET-123", password: "PASS-SECRET-456" };
let os: typeof import("../opensubtitlesSettings.svelte").openSubtitlesSettings;

beforeEach(async () => {
  calls.length = 0;
  failSave = false;
  disk = { crf: 21, opensubtitles: { enabled: true, username: "alice", preferred_languages: ["fr", "en"], ...SECRETS } };
  vi.resetModules();
  os = (await import("../opensubtitlesSettings.svelte")).openSubtitlesSettings;
  await os.load();
});

const lastSave = () => [...calls].reverse().find((c) => c.cmd === "save_config")!.args.config;

describe("load", () => {
  it("load", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      failSave = false;
      disk = { crf: 21, opensubtitles: { enabled: true, username: "alice", preferred_languages: ["fr", "en"], ...SECRETS } };
      vi.resetModules();
      os = (await import("../opensubtitlesSettings.svelte")).openSubtitlesSettings;
      await os.load();
    };
    // lit la config et ne garde AUCUN secret dans l'état (seulement leur présence)
    {
      await resetBeforeTest();
      expect(os.enabled).toBe(true);
      expect(os.saved.username).toBe("alice");
      expect(os.languages).toEqual(["fr", "en"]);
      expect(os.hasApiKey && os.hasPassword && os.configured && os.active).toBe(true);
      const dump = JSON.stringify({ saved: os.saved, draft: os.draft });
      expect(dump).not.toContain("KEY-SECRET");
      expect(dump).not.toContain("PASS-SECRET");
      expect(os.draft.apiKey).toBe("");
      expect(os.draft.password).toBe("");
    }
    // bloc absent : valeurs d'usine (désactivé, français, aucun secret)
    {
      await resetBeforeTest();
      disk = {};
      await os.load();
      expect(os.enabled).toBe(false);
      expect(os.languages).toEqual(["fr"]);
      expect(os.configured).toBe(false);
      expect(os.active).toBe(false);
    }
  });
});

describe("save", () => {
  it("save", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      failSave = false;
      disk = { crf: 21, opensubtitles: { enabled: true, username: "alice", preferred_languages: ["fr", "en"], ...SECRETS } };
      vi.resetModules();
      os = (await import("../opensubtitlesSettings.svelte")).openSubtitlesSettings;
      await os.load();
    };
    // secrets non modifiés : la valeur du disque est renvoyée telle quelle
    {
      await resetBeforeTest();
      os.toggleLanguage("de");
      expect(await os.save()).toBe(true);
      expect(lastSave().opensubtitles).toEqual({ enabled: true, username: "alice", preferred_languages: ["fr", "en", "de"], ...SECRETS });
      expect(lastSave().crf).toBe(21); // le reste de la config est conservé
      expect(os.isDirty).toBe(false);
    }
    // secrets modifiés : la nouvelle valeur remplace l'ancienne (champ par champ)
    {
      await resetBeforeTest();
      os.setApiKey("  NEW-KEY  ");
      expect(await os.save()).toBe(true);
      expect(lastSave().opensubtitles.api_key).toBe("NEW-KEY");
      expect(lastSave().opensubtitles.password).toBe(SECRETS.password);
      os.setPassword("new pass ");
      await os.save();
      expect(lastSave().opensubtitles.password).toBe("new pass ");
      expect(os.draft.apiKey).toBe("");
    }
    // échec d'écriture : le brouillon est conservé, rien n'est perdu
    {
      await resetBeforeTest();
      failSave = true;
      os.setUsername("bob");
      expect(await os.save()).toBe(false);
      expect(os.isDirty).toBe(true);
      expect(os.draft.username).toBe("bob");
      expect(os.saved.username).toBe("alice");
    }
    // clearCredentials efface clé, identifiant et mot de passe, garde le reste
    {
      await resetBeforeTest();
      expect(await os.clearCredentials()).toBe(true);
      expect(disk.opensubtitles).toMatchObject({ enabled: true, api_key: null, username: null, password: null, preferred_languages: ["fr", "en"] });
      expect(os.configured).toBe(false);
      expect(os.active).toBe(false);
    }
  });
});

describe("isDirty et requestClose", () => {
  it("isDirty et requestClose", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      failSave = false;
      disk = { crf: 21, opensubtitles: { enabled: true, username: "alice", preferred_languages: ["fr", "en"], ...SECRETS } };
      vi.resetModules();
      os = (await import("../opensubtitlesSettings.svelte")).openSubtitlesSettings;
      await os.load();
    };
    // isDirty suit le brouillon (réglage, langues, identifiant, secret saisi)
    {
      await resetBeforeTest();
      expect(os.isDirty).toBe(false);
      os.setEnabled(false);
      expect(os.isDirty).toBe(true);
      os.setEnabled(true);
      expect(os.isDirty).toBe(false);
      os.moveLanguage("en", -1);
      expect(os.draft.languages).toEqual(["en", "fr"]);
      expect(os.isDirty).toBe(true);
      os.discard();
      expect(os.isDirty).toBe(false);
      os.setPassword("x");
      expect(os.isDirty).toBe(true);
    }
    // requestClose : sans modification, jamais de confirmation
    {
      await resetBeforeTest();
      const confirm = vi.fn(() => Promise.resolve(false));
      expect(await os.requestClose(confirm)).toBe(true);
      expect(confirm).not.toHaveBeenCalled();
    }
    // requestClose : avec modifications, la confirmation décide
    {
      await resetBeforeTest();
      os.setUsername("bob");
      expect(await os.requestClose(() => Promise.resolve(false))).toBe(false);
      expect(await os.requestClose(() => Promise.resolve(true))).toBe(true);
    }
    // une relecture de la config ne détruit pas une saisie en cours
    {
      await resetBeforeTest();
      os.setUsername("bob");
      await os.load();
      expect(os.draft.username).toBe("bob");
    }
  });
});

describe("test de connexion et quota", () => {
  it("test de connexion et quota", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      failSave = false;
      disk = { crf: 21, opensubtitles: { enabled: true, username: "alice", preferred_languages: ["fr", "en"], ...SECRETS } };
      vi.resetModules();
      os = (await import("../opensubtitlesSettings.svelte")).openSubtitlesSettings;
      await os.load();
    };
    // envoie la saisie non enregistrée ; un champ vide part en null (valeur enregistrée côté Rust)
    {
      await resetBeforeTest();
      os.setApiKey("typed-key");
      await os.testConnection();
      expect(calls.find((c) => c.cmd === "test_opensubtitles_connection")!.args).toEqual({ apiKey: "typed-key", username: "alice", password: null });
      expect(os.testResult?.ok).toBe(true);
      expect(os.quota?.remaining).toBe(17);
    }
    // refreshQuota lit get_opensubtitles_quota
    {
      await resetBeforeTest();
      await os.refreshQuota();
      expect(os.quota).toEqual({ remaining: 12, reset_at: null });
    }
    // isIncomplete : activé sans identifiants, en tenant compte de la saisie
    {
      await resetBeforeTest();
      disk = { opensubtitles: { enabled: true, api_key: "k" } };
      await os.load();
      expect(os.isIncomplete).toBe(true);
      os.setUsername("alice");
      os.setPassword("p");
      expect(os.isIncomplete).toBe(false);
    }
  });
});

describe("actions rapides du menu OpenSubtitles ▸", () => {
  it("actions rapides du menu OpenSubtitles ▸", async () => {
    const resetBeforeTest = async () => {
      calls.length = 0;
      failSave = false;
      disk = { crf: 21, opensubtitles: { enabled: true, username: "alice", preferred_languages: ["fr", "en"], ...SECRETS } };
      vi.resetModules();
      os = (await import("../opensubtitlesSettings.svelte")).openSubtitlesSettings;
      await os.load();
    };
    // setEnabledNow : enregistre tout de suite, secrets et reste de la config conservés
    {
      await resetBeforeTest();
      expect(await os.setEnabledNow(false)).toBe(true);
      expect(lastSave().opensubtitles).toEqual({ enabled: false, username: "alice", preferred_languages: ["fr", "en"], ...SECRETS });
      expect(lastSave().crf).toBe(21);
      expect(os.enabled).toBe(false);
      expect(os.draft.enabled).toBe(false);
      expect(os.isDirty).toBe(false);
    }
    // setEnabledNow : une saisie en cours dans la fenêtre (clé, identifiant) n'est PAS effacée
    {
      await resetBeforeTest();
      os.setApiKey("typed-key");
      os.setUsername("bob");
      expect(await os.setEnabledNow(false)).toBe(true);
      expect(os.draft.apiKey).toBe("typed-key");
      expect(os.draft.username).toBe("bob");
      expect(lastSave().opensubtitles.api_key).toBe(SECRETS.api_key); // la saisie non enregistrée n'est pas écrite
      expect(lastSave().opensubtitles.username).toBe("alice");
      expect(os.isDirty).toBe(true); // elle reste à enregistrer dans la fenêtre
    }
    // toggleLanguageNow : ajoute en dernier / retire, enregistre tout de suite, brouillon aligné
    {
      await resetBeforeTest();
      expect(await os.toggleLanguageNow("de")).toBe(true);
      expect(lastSave().opensubtitles.preferred_languages).toEqual(["fr", "en", "de"]);
      expect(os.languages).toEqual(["fr", "en", "de"]);
      expect(os.draft.languages).toEqual(["fr", "en", "de"]);
      expect(await os.toggleLanguageNow("fr")).toBe(true);
      expect(lastSave().opensubtitles.preferred_languages).toEqual(["en", "de"]);
      expect(lastSave().opensubtitles.api_key).toBe(SECRETS.api_key);
    }
    // échec d'écriture : rien ne change dans l'état, le retour est false
    {
      await resetBeforeTest();
      failSave = true;
      expect(await os.setEnabledNow(false)).toBe(false);
      expect(os.enabled).toBe(true);
      expect(await os.toggleLanguageNow("de")).toBe(false);
      expect(os.languages).toEqual(["fr", "en"]);
    }
    // aucun secret dans l'état après une action rapide
    {
      await resetBeforeTest();
      await os.setEnabledNow(false);
      const dump = JSON.stringify({ saved: os.saved, draft: os.draft });
      expect(dump).not.toContain("KEY-SECRET");
      expect(dump).not.toContain("PASS-SECRET");
      expect(os.username).toBe("alice");
    }
  });
});
