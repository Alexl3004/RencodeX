// botDiagnosticStore.svelte.ts — tests Discord (token, salons, panneau, accès) et leurs résultats.
// Partagé entre le panneau « Diagnostic » et les pastilles d'ID autorisés (clic = test direct).

import { invoke } from "@tauri-apps/api/core";
import type { TestResult } from "./botModel";
import type { BotLog } from "./botLogStore.svelte";
import type { BotConfigForm } from "./botConfigForm.svelte";

export function createBotDiagnostic(form: BotConfigForm, log: BotLog) {
  let busyKey     = $state<string | null>(null);
  let testingAll  = $state(false);
  let accessInput = $state("");
  /** Dernier résultat par test : true = ✓, false = ✗, absent = pas encore testé. */
  let results     = $state<Record<string, boolean>>({});
  /** Message du dernier résultat par test (celui du Journal, sans le préfixe), affiché sur la ligne du test. */
  let messages    = $state<Record<string, string>>({});

  const busy = $derived(!!busyKey || testingAll);

  async function run(key: string, label: string, fn: () => Promise<TestResult>): Promise<boolean> {
    if (busyKey) return false;
    busyKey = key;
    try {
      const r = await fn();
      results = { ...results, [key]: r.ok };
      messages = { ...messages, [key]: r.message };
      log.add(`[Test ${label}] ${r.message}`, r.ok ? "success" : "error");
      if (!r.ok) log.open = true;
      return r.ok;
    } catch (e) {
      results = { ...results, [key]: false };
      messages = { ...messages, [key]: `Erreur inattendue : ${e}` };
      log.add(`[Test ${label}] Erreur inattendue : ${e}`, "error");
      log.open = true;
      return false;
    } finally {
      busyKey = null;
    }
  }

  const token = () =>
    run("token", "token", () => invoke<TestResult>("test_discord_token", { token: form.token }));

  const cmdChannel = () =>
    run("cmd", "salon commandes", () =>
      invoke<TestResult>("test_discord_channel", { token: form.token, channelId: form.cmd, label: "commandes" }));

  const logChannel = () =>
    run("log", "salon logs", () =>
      invoke<TestResult>("test_discord_channel", { token: form.token, channelId: form.logCh, label: "logs" }));

  const panel = () =>
    run("panel", "panneau", () =>
      invoke<TestResult>("test_discord_panel", { token: form.token, channelId: form.cmd }));

  /** Teste un ID précis (saisi à la main ou cliqué sur une pastille) avec la config sauvegardée. */
  const access = (id: string = accessInput) =>
    run(id === accessInput ? "access" : `access:${id}`, `accès ${id.trim()}`, () =>
      invoke<TestResult>("test_discord_access", { userId: id }));

  /**
   * Enchaîne token → salons → panneau → accès. Le token invalide arrête tout ;
   * le panneau est sauté si le salon de commandes échoue. L'accès teste l'ID saisi,
   * à défaut le premier ID autorisé.
   */
  async function all() {
    if (busyKey || testingAll) return;
    testingAll = true;
    results = {};
    messages = {};
    try {
      if (!(await token())) return;
      const cmdOk = await cmdChannel();
      await logChannel();
      if (cmdOk) await panel();
      else log.add("[Test panneau] Ignoré : le salon de commandes a échoué.", "info");

      const id = accessInput.trim() || form.ids[0];
      if (id) await access(id);
      else log.add("[Test accès] Ignoré : aucun ID à tester.", "info");
    } finally {
      testingAll = false;
    }
  }

  return {
    get busy()        { return busy; },
    get busyKey()     { return busyKey; },
    get testingAll()  { return testingAll; },
    get results()     { return results; },
    get messages()    { return messages; },
    get accessInput() { return accessInput; },
    set accessInput(v: string) { accessInput = v; },
    token, cmdChannel, logChannel, panel, access, all,
  };
}

export type BotDiagnostic = ReturnType<typeof createBotDiagnostic>;
