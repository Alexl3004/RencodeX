// opensubtitlesSettings.svelte.ts — état de Paramètres › OpenSubtitles (activation, identifiants, langues, quota).
// Modèle : `detectionSettings.svelte.ts` (config relue puis réécrite par `save_config`, retours dans le journal).
//
// SECRETS : la clé API et le mot de passe ne sont jamais conservés dans l'état. `load_config` les renvoie en clair
// (déchiffrés par le Rust) : on n'en garde que la présence (`hasApiKey` / `hasPassword`). Un champ secret laissé vide
// = inchangé : au `save`, la config est relue et la valeur du disque est renvoyée telle quelle (le Rust la rechiffre).
// Rien n'est journalisé ni affiché dans un message.
//
// - Le bloc `opensubtitles` n'est écrit que par ici : les autres formulaires ne l'envoient pas, le Rust garde alors celui du disque.
// - `init()` au démarrage : le menu contextuel sait si la recherche est active avant l'ouverture de la fenêtre.

import { invoke } from "@tauri-apps/api/core";
import { encodingStore } from "../encoding/encoding.store.svelte";
import {
  buildPatch, draftOf, isConfigured, isDirty as computeDirty, isIncomplete, isOpenSubtitlesActive,
  moveLanguage, parseOpenSubtitles, snapshotOf, toggleLanguage, withOpenSubtitles,
  OS_DEFAULTS, type FormDraft, type OpenSubtitlesConfig, type Quota, type SavedSnapshot,
} from "./opensubtitlesModel";

export interface ConnectionResult {
  ok: boolean;
  message: string;
  user?: { quota_remaining: number | null; level: string | null } | null;
}

function createOpenSubtitlesSettings() {
  const initial = snapshotOf({ ...OS_DEFAULTS, preferred_languages: [...OS_DEFAULTS.preferred_languages] });
  let saved = $state<SavedSnapshot>(initial);
  let draft = $state<FormDraft>(draftOf(initial));
  let loaded = $state(false);
  let saving = $state(false);
  let testing = $state(false);
  let testResult = $state<ConnectionResult | null>(null);
  let quota = $state<Quota | null>(null);
  let quotaError = $state<string | null>(null);
  let quotaLoading = $state(false);
  let listening = false;

  const dirty = $derived(computeDirty(saved, draft));
  const incomplete = $derived(isIncomplete(saved, draft));
  /** Recherche utilisable : réglage ENREGISTRÉ activé et complet (pas le brouillon). */
  let active = $state(false);

  function apply(cfg: OpenSubtitlesConfig, keepDraft: boolean) {
    saved = snapshotOf(cfg);
    active = isOpenSubtitlesActive(cfg);
    if (!keepDraft) draft = draftOf(saved);
  }

  const readConfig = async (): Promise<Record<string, unknown>> => await invoke<Record<string, unknown>>("load_config");

  /** (Re)lit le bloc `opensubtitles` de la config persistée. Une saisie en cours n'est pas écrasée. */
  async function load(): Promise<void> {
    try {
      apply(parseOpenSubtitles((await readConfig()).opensubtitles), dirty);
    } catch (e) {
      encodingStore.log(`OpenSubtitles : lecture de la configuration impossible : ${e}`, "error");
    } finally {
      loaded = true;
    }
  }

  /** `keepDraft` : une saisie en cours dans la fenêtre survit à l'écriture (actions rapides du menu). */
  async function persist(build: (current: Record<string, unknown>) => Record<string, unknown>, keepDraft = false): Promise<boolean> {
    if (saving) return false;
    saving = true;
    try {
      const next = build(await readConfig());
      await invoke("save_config", { config: next });
      apply(parseOpenSubtitles(next.opensubtitles), keepDraft);
      testResult = null;
      return true;
    } catch (e) {
      encodingStore.log(`OpenSubtitles : enregistrement impossible : ${e}`, "error");
      return false;
    } finally {
      saving = false;
    }
  }

  /** Enregistre le brouillon. Secrets non saisis : valeur du disque conservée. */
  async function save(): Promise<boolean> {
    const patch = buildPatch(draft);
    if (!(await persist((cur) => withOpenSubtitles(cur, patch)))) return false;
    encodingStore.log("Réglages OpenSubtitles enregistrés.", "success");
    return true;
  }

  /**
   * Action rapide du menu « OpenSubtitles ▸ » : interrupteur, enregistré tout de suite (comme `detectionSettings.setEnabled`).
   * Seul ce champ change : une saisie en cours dans la fenêtre (clé, mot de passe, ordre des langues) est conservée.
   */
  async function setEnabledNow(enabled: boolean): Promise<boolean> {
    if (!(await persist((cur) => withOpenSubtitles(cur, { enabled }), true))) return false;
    draft.enabled = saved.enabled;
    encodingStore.log(enabled ? "Recherche OpenSubtitles activée." : "Recherche OpenSubtitles désactivée.", "info");
    return true;
  }

  /** Action rapide du menu : coche / décoche une langue (ajoutée en dernier) et l'enregistre tout de suite. */
  async function toggleLanguageNow(code: string): Promise<boolean> {
    const languages = toggleLanguage(saved.languages, code);
    if (!(await persist((cur) => withOpenSubtitles(cur, { preferred_languages: languages }), true))) return false;
    draft.languages = [...saved.languages];
    encodingStore.log(`Langues OpenSubtitles : ${saved.languages.length === 0 ? "aucune" : saved.languages.map((c) => c.toUpperCase()).join(", ")}.`, "info");
    return true;
  }

  /** Efface clé API, identifiant et mot de passe (la confirmation est demandée par l'appelant). */
  async function clearCredentials(): Promise<boolean> {
    if (!(await persist((cur) => withOpenSubtitles(cur, { api_key: null, username: null, password: null })))) return false;
    quota = null;
    encodingStore.log("Identifiants OpenSubtitles supprimés.", "success");
    return true;
  }

  /** Teste la saisie non enregistrée ; un champ vide retombe sur la valeur enregistrée (côté Rust). */
  async function testConnection(): Promise<void> {
    if (testing) return;
    testing = true;
    testResult = null;
    try {
      testResult = await invoke<ConnectionResult>("test_opensubtitles_connection", {
        apiKey: draft.apiKey.trim() === "" ? null : draft.apiKey.trim(),
        username: draft.username.trim() === "" ? null : draft.username.trim(),
        password: draft.password === "" ? null : draft.password,
      });
      const q = testResult.user?.quota_remaining;
      if (testResult.ok && typeof q === "number") quota = { remaining: q, reset_at: quota?.reset_at ?? null };
    } catch (e) {
      testResult = { ok: false, message: `Test impossible : ${e}` };
    } finally {
      testing = false;
    }
  }

  async function refreshQuota(): Promise<void> {
    if (quotaLoading) return;
    quotaLoading = true;
    try {
      quota = await invoke<Quota>("get_opensubtitles_quota");
      quotaError = null;
    } catch (e) {
      quotaError = String(e);
    } finally {
      quotaLoading = false;
    }
  }

  /**
   * Garde de fermeture : `true` = on peut quitter. Sans modification, jamais de question ; sinon `confirm()` décide.
   * `confirm` est injectée (boîte native dans l'app, fonction factice dans les tests).
   */
  async function requestClose(confirm: () => Promise<boolean>): Promise<boolean> {
    return !dirty || (await confirm());
  }

  /** Abandonne la saisie : le brouillon revient à l'état enregistré. */
  function discard() {
    draft = draftOf(saved);
    testResult = null;
  }

  function init(): Promise<void> {
    if (!listening && typeof window !== "undefined") {
      listening = true;
      window.addEventListener("rencodex:config-saved", () => void load());
    }
    return load();
  }

  return {
    get loaded() { return loaded; },
    get saving() { return saving; },
    get testing() { return testing; },
    get testResult() { return testResult; },
    get quota() { return quota; },
    get quotaError() { return quotaError; },
    get quotaLoading() { return quotaLoading; },
    get saved() { return saved; },
    get draft() { return draft; },
    get isDirty() { return dirty; },
    get isIncomplete() { return incomplete; },
    /** Activée ET configurée (valeurs enregistrées). */
    get active() { return active; },
    /** Réglage « Activer » enregistré. */
    get enabled() { return saved.enabled; },
    get configured() { return saved.hasApiKey && saved.username !== "" && saved.hasPassword; },
    /** Langues préférées enregistrées (ordre de préférence). */
    get languages() { return saved.languages; },
    get username() { return saved.username; },
    get hasApiKey() { return saved.hasApiKey; },
    get hasPassword() { return saved.hasPassword; },
    setEnabled(v: boolean) { draft.enabled = v; },
    setUsername(v: string) { draft.username = v; },
    setApiKey(v: string) { draft.apiKey = v; },
    setPassword(v: string) { draft.password = v; },
    toggleLanguage(code: string) { draft.languages = toggleLanguage(draft.languages, code); },
    moveLanguage(code: string, dir: -1 | 1) { draft.languages = moveLanguage(draft.languages, code, dir); },
    init,
    load,
    save,
    setEnabledNow,
    toggleLanguageNow,
    clearCredentials,
    testConnection,
    refreshQuota,
    requestClose,
    discard,
  };
}

export const openSubtitlesSettings = createOpenSubtitlesSettings();
export { isConfigured };
