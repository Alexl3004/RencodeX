// detectionSettings.svelte.ts — état de Paramètres › Détection (activation, clé TMDB, cache) et sonde
// « détection active ? » de la recherche distante. Modèle : `botConfigForm.svelte.ts` (champs locaux
// synchronisés avec la config persistée, enregistrement explicite, retours dans le journal).
//
// - Le bloc `detection` n'est écrit que par ici (`load_config` → remplace `detection` → `save_config`) : les
//   formulaires des autres fenêtres n'envoient pas ce bloc, le Rust conserve alors celui du disque.
// - Le bloc est lu au démarrage (`init`) : la sonde de `filesStore` répond donc juste dès le premier lot,
//   fenêtre fermée. Avant la fin de la lecture elle répond « non » (opt-in).
// - La clé n'est jamais journalisée ni affichée dans un message.

import { invoke } from "@tauri-apps/api/core";
import { filesStore } from "../files/files.store.svelte";
import { encodingStore } from "../encoding/encoding.store.svelte";
import {
  DETECTION_DEFAULTS,
  isDetectionActive,
  parseDetection,
  withDetection,
  type CacheStats,
  type DetectionConfig,
} from "./detectionModel";
import type { KeptSearch } from "./keptSearches";

export interface ConnectionResult {
  ok: boolean;
  message: string;
}

function createDetectionSettings() {
  /** Dernière config lue ou enregistrée (référence de la détection de modification). */
  let saved = $state<DetectionConfig>({ ...DETECTION_DEFAULTS });
  /** Champ « Clé API » en cours de saisie. */
  let keyDraft = $state("");
  let loaded = $state(false);
  let saving = $state(false);
  let testing = $state(false);
  let testResult = $state<ConnectionResult | null>(null);
  let stats = $state<CacheStats | null>(null);
  let statsError = $state<string | null>(null);
  let clearing = $state(false);
  /** Recherches gardées, lues à l'ouverture de leur liste ; `null` tant qu'elles ne l'ont pas été. */
  let kept = $state.raw<readonly KeptSearch[] | null>(null);
  let listening = false;

  // Même règle que botConfigForm : un champ n'est remplacé que s'il n'a pas été modifié depuis la dernière synchro.
  let syncedKey = "";

  const active = $derived(isDetectionActive(saved));
  const keyDirty = $derived(keyDraft.trim() !== saved.tmdb_api_key);

  function apply(next: DetectionConfig) {
    saved = next;
    if (keyDraft === syncedKey) keyDraft = next.tmdb_api_key;
    syncedKey = next.tmdb_api_key;
  }

  async function readConfig(): Promise<Record<string, unknown>> {
    return await invoke<Record<string, unknown>>("load_config");
  }

  /** (Re)lit le bloc `detection` de la config persistée. */
  async function load(): Promise<void> {
    try {
      apply(parseDetection((await readConfig()).detection));
    } catch (e) {
      encodingStore.log(`Détection : lecture de la configuration impossible : ${e}`, "error");
    } finally {
      loaded = true;
    }
  }

  async function persist(patch: Partial<DetectionConfig>): Promise<boolean> {
    if (saving) return false;
    saving = true;
    try {
      const next = withDetection(await readConfig(), patch);
      await invoke("save_config", { config: next });
      apply(parseDetection(next.detection));
      return true;
    } catch (e) {
      encodingStore.log(`Détection : enregistrement impossible : ${e}`, "error");
      return false;
    } finally {
      saving = false;
    }
  }

  /** Interrupteur général : s'applique tout de suite ; la sonde est relue à chaque lot. */
  async function setEnabled(enabled: boolean): Promise<void> {
    if (!(await persist({ enabled }))) return;
    encodingStore.log(enabled ? "Détection par base distante activée." : "Détection par base distante désactivée.", "info");
  }

  /** Option « utiliser le cache même détection désactivée » : s'applique tout de suite (sonde relue à chaque lot). */
  async function setUseCacheWhenDisabled(use_cache_when_disabled: boolean): Promise<void> {
    if (!(await persist({ use_cache_when_disabled }))) return;
    encodingStore.log(
      use_cache_when_disabled
        ? "Détection : le cache est utilisé même détection désactivée."
        : "Détection : le cache n'est plus utilisé quand la détection est désactivée.",
      "info",
    );
  }

  /** Enregistre la clé saisie (vide = suppression). */
  async function saveKey(): Promise<boolean> {
    const key = keyDraft.trim();
    if (!(await persist({ tmdb_api_key: key }))) return false;
    keyDraft = saved.tmdb_api_key;
    testResult = null;
    encodingStore.log(key ? "Clé API TMDB enregistrée." : "Clé API TMDB supprimée.", "success");
    return true;
  }

  async function removeKey(): Promise<void> {
    keyDraft = "";
    await saveKey();
  }

  /** Teste la clé saisie (ou, à défaut, la clé enregistrée). Le Rust ne renvoie jamais la clé. */
  async function testConnection(): Promise<void> {
    if (testing) return;
    testing = true;
    testResult = null;
    try {
      const typed = keyDraft.trim();
      testResult = await invoke<ConnectionResult>("test_metadata_connection", { apiKey: typed === "" ? null : typed });
    } catch (e) {
      testResult = { ok: false, message: `Test impossible : ${e}` };
    } finally {
      testing = false;
    }
  }

  async function refreshStats(): Promise<void> {
    try {
      stats = await invoke<CacheStats>("get_metadata_cache_stats");
      statsError = null;
    } catch (e) {
      statsError = `Statistiques du cache indisponibles : ${e}`;
    }
  }

  /** (Re)lit la liste des recherches gardées et les chiffres qui vont avec. */
  async function loadKept(): Promise<void> {
    try {
      kept = await invoke<KeptSearch[]>("list_metadata_cache");
      await refreshStats();
    } catch (e) {
      statsError = `Recherches gardées illisibles : ${e}`;
    }
  }

  /** Supprime les recherches choisies. Renvoie le nombre supprimé, ou `null` en cas d'échec (motif dans le journal). */
  async function deleteKept(keys: readonly string[]): Promise<number | null> {
    if (clearing || keys.length === 0) return null;
    clearing = true;
    try {
      const n = await invoke<number>("delete_metadata_cache_entries", { keys });
      encodingStore.log(`Détection : ${n} ${n > 1 ? "recherches gardées supprimées" : "recherche gardée supprimée"}.`, "success");
      return n;
    } catch (e) {
      encodingStore.log(`Détection : suppression impossible : ${e}`, "error");
      return null;
    } finally {
      clearing = false;
      await loadKept();
    }
  }

  /** Vide tout. Renvoie le nombre supprimé, ou `null` en cas d'échec. */
  async function clearCache(): Promise<number | null> {
    if (clearing) return null;
    clearing = true;
    try {
      const n = await invoke<number>("clear_metadata_cache");
      encodingStore.log(`Cache de détection vidé (${n} ${n > 1 ? "entrées" : "entrée"}).`, "success");
      return n;
    } catch (e) {
      encodingStore.log(`Détection : impossible de vider le cache : ${e}`, "error");
      return null;
    } finally {
      clearing = false;
      await (kept ? loadKept() : refreshStats());
    }
  }

  /**
   * À appeler une fois au démarrage : branche la sonde de `filesStore` et suit les enregistrements de la
   * config (`rencodex:config-saved` : import, formulaires). Idempotent.
   */
  function init(): Promise<void> {
    filesStore.setDetectionEnabledProbe(() => active);
    filesStore.setCacheLookupProbe(() => saved.use_cache_when_disabled);
    if (!listening && typeof window !== "undefined") {
      listening = true;
      window.addEventListener("rencodex:config-saved", () => void load());
    }
    return load();
  }

  return {
    get enabled() { return saved.enabled; },
    get useCacheWhenDisabled() { return saved.use_cache_when_disabled; },
    get hasKey() { return saved.tmdb_api_key.trim() !== ""; },
    get ttlFoundDays() { return saved.ttl_found_days; },
    get ttlMissDays() { return saved.ttl_miss_days; },
    /** Activée ET clé présente : valeur lue par la sonde de `filesStore` à chaque lot. */
    get active() { return active; },
    get config() { return saved; },
    get loaded() { return loaded; },
    get saving() { return saving; },
    get keyDraft() { return keyDraft; },
    set keyDraft(v: string) { keyDraft = v; },
    get keyDirty() { return keyDirty; },
    get testing() { return testing; },
    get testResult() { return testResult; },
    get stats() { return stats; },
    get statsError() { return statsError; },
    get clearing() { return clearing; },
    get kept() { return kept; },
    init,
    load,
    setEnabled,
    setUseCacheWhenDisabled,
    saveKey,
    removeKey,
    testConnection,
    refreshStats,
    loadKept,
    deleteKept,
    clearCache,
  };
}

export const detectionSettings = createDetectionSettings();
