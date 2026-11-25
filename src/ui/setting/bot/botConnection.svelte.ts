// botConnection.svelte.ts — état de connexion du bot, uptime, contrôle de l'encodage et
// écoute des événements Tauri. La source de vérité reste `get_bot_status()` côté Rust.
//
// UNE SEULE connexion pour toute l'application (`getBotConnection()`), initialisée au démarrage : le menu
// Paramètres › Bot Discord ▸ lit le même état que la fenêtre, même fenêtre fermée. Les identifiants viennent de la
// configuration ENREGISTRÉE (`load_config`, tenue à jour par `notifyConfig`) ; quand la fenêtre Bot Discord est
// ouverte, elle s'y attache (`attach`) et fournit alors les valeurs saisies (formulaire, non enregistrées).

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { encodingStore } from "#lib/stores/encoding/encoding.store.svelte";
import {
  LS_STATUS_KEY, LS_BOTNAME_KEY, LS_SINCE_KEY, LS_EVENT_KEY, formatUptime,
  type BotStatus, type BotAction, type BotEvent, type LogType,
} from "./botModel";
import { patchConfig } from "./botConfigForm.svelte";
import { createBotLog, type BotLog } from "./botLogStore.svelte";

function loadEvent(): BotEvent | null {
  try {
    const raw = localStorage.getItem(LS_EVENT_KEY);
    return raw ? (JSON.parse(raw) as BotEvent) : null;
  } catch { return null; }
}

/** Ce que la connexion lit de la configuration saisie et de Settings. */
export interface ConnectionDeps {
  creds: () => { token: string; cmd: string; log: string };
  enabled: () => boolean;
  /** `discord_bot_stopped` tel que chargé dans Settings. */
  persistedStopped: () => boolean;
  onConfigChange?: (token: string, cmd: string, logCh: string, enabled: boolean, botStopped: boolean) => void;
}

export function createBotConnection(log: BotLog, initialDeps?: ConnectionDeps) {
  // Configuration enregistrée : identifiants utilisés quand aucune fenêtre n'est attachée (menu de la barre).
  let saved = $state({ token: "", cmd: "", log: "", enabled: false, stopped: false });
  const savedDeps: ConnectionDeps = {
    creds: () => ({ token: saved.token, cmd: saved.cmd, log: saved.log }),
    enabled: () => saved.enabled,
    persistedStopped: () => saved.stopped,
  };
  // Dépendances de la fenêtre Bot Discord quand elle est ouverte (valeurs saisies), sinon la config enregistrée.
  let attached = $state.raw<ConnectionDeps | null>(initialDeps ?? null);
  const deps = {
    creds: () => (attached ?? savedDeps).creds(),
    enabled: () => (attached ?? savedDeps).enabled(),
    persistedStopped: () => (attached ?? savedDeps).persistedStopped(),
  };

  /** Branche la fenêtre Bot Discord ; retourne la fonction qui la débranche (ne retire que sa propre branche). */
  function attach(next: ConnectionDeps): () => void {
    attached = next;
    return () => { if (attached === next) attached = null; };
  }

  /** Une config vient d'être écrite : on garde la copie enregistrée à jour, et on prévient la fenêtre attachée. */
  function notifyConfig(token: string, cmd: string, logCh: string, enabled: boolean, stopped: boolean) {
    saved = { token, cmd, log: logCh, enabled, stopped };
    attached?.onConfigChange?.(token, cmd, logCh, enabled, stopped);
  }

  /** Relit la config enregistrée (ignoré si la fenêtre est attachée : ce sont alors ses valeurs qui comptent). */
  async function syncSaved() {
    if (attached) return;
    try {
      const c = await invoke<Record<string, unknown>>("load_config");
      saved = {
        token: String(c.discord_bot_token ?? ""),
        cmd: String(c.discord_cmd_channel_id ?? ""),
        log: String(c.discord_log_channel_id ?? ""),
        enabled: !!c.discord_enabled,
        stopped: !!c.discord_bot_stopped,
      };
    } catch { /* hors Tauri / config illisible : on garde la copie courante */ }
  }

  // Valeur initiale depuis localStorage (évite le flash « Déconnecté » → « Connecté »).
  let status     = $state<BotStatus>((localStorage.getItem(LS_STATUS_KEY) ?? "disconnected") as BotStatus);
  let botName    = $state<string | null>(localStorage.getItem(LS_BOTNAME_KEY));
  let lastError  = $state<string | null>(null);
  let restarting = $state(false);
  let stopping   = $state(false);
  let starting   = $state(false);
  /** true = l'utilisateur a arrêté le bot manuellement depuis l'UI */
  let botStopped = $state(false);
  let reconnectCount = $state(0);

  const storedSince = localStorage.getItem(LS_SINCE_KEY);
  let connectedSince = $state<number | null>(storedSince ? Number(storedSince) : null);
  let uptimeStr = $state("—");
  let uptimeTimer: ReturnType<typeof setInterval> | null = null;

  // Dernier événement de connexion (horodaté, conservé entre deux ouvertures de l'onglet)
  let lastEvent = $state<BotEvent | null>(loadEvent());
  let now       = $state(Date.now());
  let nowTimer: ReturnType<typeof setInterval> | null = null;

  function recordEvent(msg: string, kind: LogType = "info") {
    lastEvent = { msg, at: Date.now(), kind };
    try { localStorage.setItem(LS_EVENT_KEY, JSON.stringify(lastEvent)); } catch { /* ignore */ }
  }

  // Contrôle encodage : l'état (encoding / paused / progress) vit dans `encodingStore`, pas ici —
  // sinon il repart à zéro à chaque changement d'onglet et le panneau reste caché.
  let actionBusy = $state<BotAction | null>(null);

  let unlisten: UnlistenFn[] = [];

  function startUptimeTimer() {
    stopUptimeTimer();
    uptimeTimer = setInterval(() => {
      uptimeStr = formatUptime(connectedSince, Date.now());
    }, 1000);
  }
  function stopUptimeTimer() {
    if (uptimeTimer !== null) { clearInterval(uptimeTimer); uptimeTimer = null; }
  }

  function persistStatus(s: BotStatus, name: string | null = null) {
    localStorage.setItem(LS_STATUS_KEY, s);
    if (name !== null) localStorage.setItem(LS_BOTNAME_KEY, name);
    else localStorage.removeItem(LS_BOTNAME_KEY);
  }

  function markConnected(name: string) {
    status = "connected";
    botName = name;
    lastError = null;
    botStopped = false;
    connectedSince = Date.now();
    localStorage.setItem(LS_SINCE_KEY, String(connectedSince));
    persistStatus("connected", botName);
    startUptimeTimer();
  }

  function markDown(next: BotStatus) {
    status = next;
    connectedSince = null;
    stopUptimeTimer();
    uptimeStr = "—";
    persistStatus(next);
    localStorage.removeItem(LS_SINCE_KEY);
  }

  // Idempotent : initialisé au démarrage de l'application, rappelé sans effet par la fenêtre Bot Discord.
  let initPromise: Promise<void> | null = null;
  const init = (): Promise<void> => (initPromise ??= doInit());

  async function doInit() {
    await syncSaved();
    // Restaurer l'état « arrêté manuellement » depuis la config persistée
    if (deps.persistedStopped()) botStopped = true;

    try {
      const s = await invoke<{ connected: boolean; name: string }>("get_bot_status");
      if (s.connected) {
        status    = "connected";
        botName   = s.name || botName;
        lastError = null;
        botStopped = false;
        if (!connectedSince) {
          connectedSince = Date.now();
          localStorage.setItem(LS_SINCE_KEY, String(connectedSince));
        }
        persistStatus("connected", botName);
        startUptimeTimer();
        if (!lastEvent) recordEvent("Connecté", "success");
        log.add(`Bot connecté en tant que ${botName ?? s.name}`, "success");
      } else {
        if (status === "connected") {
          status = "disconnected";
          persistStatus("disconnected");
        }
        connectedSince = null;
        localStorage.removeItem(LS_SINCE_KEY);

        if (deps.persistedStopped()) {
          log.add("Bot arrêté (état restauré depuis la config).", "info");
        } else if (deps.creds().token) {
          status = "connecting";
          log.add("Connexion en cours…", "info");
        }
      }
    } catch {
      log.add("Impossible de vérifier le statut du bot.", "info");
    }

    nowTimer = setInterval(() => { now = Date.now(); }, 15_000);

    unlisten.push(
      await listen<{ name: string }>("discord-bot-connected", (e) => {
        const wasConnected = status === "connected";
        markConnected(e.payload.name);
        if (wasConnected) reconnectCount++;
        recordEvent(wasConnected ? "Reconnecté" : "Connecté", "success");
        log.add(reconnectCount > 0
          ? `Reconnecté en tant que ${e.payload.name} (×${reconnectCount})`
          : `Connecté en tant que ${e.payload.name}`, "success");
      }),

      await listen("discord-bot-disconnected", () => {
        markDown("disconnected");
        botName = null;
        persistStatus("disconnected");   // sans nom : efface aussi le nom en cache
        recordEvent("Déconnecté");
        log.add("Bot déconnecté", "info");
      }),

      await listen<{ message: string }>("discord-bot-error", (e) => {
        lastError = e.payload.message;
        markDown("error");
        recordEvent("Erreur", "error");
        log.add(`Erreur : ${e.payload.message}`, "error");
      }),

      // Non bloquant (commandes slash non enregistrées) : le bot reste connecté.
      await listen<{ message: string }>("discord-bot-warning", (e) => {
        log.add(e.payload.message, "error");
      }),

      await listen<{ user_id: string; name?: string | null; source: "command" | "button" }>(
        "discord-unauthorized",
        (e) => {
          const { user_id, name, source } = e.payload;
          const who = name ? `${name} (${user_id})` : user_id;
          log.add(`Accès refusé : ${who} via ${source === "button" ? "bouton" : "commande"}`, "error");
        },
      ),

      // Journal seulement : l'état d'encodage est lu dans `encodingStore`.
      await listen<boolean>("encode-paused", (e) => {
        log.add(e.payload ? "Encodage mis en pause (Discord)" : "Encodage repris (Discord)", "info");
      }),

      await listen("encode-cancelled", () => {
        log.add("Encodage annulé", "info");
      }),
    );
  }

  /** Arrête écoutes et minuteries (tests ; l'application ne détruit pas la connexion). */
  function destroy() {
    unlisten.forEach((fn) => fn());
    unlisten = [];
    stopUptimeTimer();
    if (nowTimer !== null) { clearInterval(nowTimer); nowTimer = null; }
    initPromise = null;
  }

  async function doAction(action: BotAction) {
    if (actionBusy) return;
    actionBusy = action;
    try {
      if (action === "pause")  await invoke("pause_encoding");
      if (action === "resume") await invoke("resume_encoding");
      if (action === "cancel") await invoke("cancel_encoding");
      if (action === "skip")   await invoke("skip_encoding");
    } catch (e) {
      log.add(`Erreur commande ${action} : ${e}`, "error");
    } finally {
      actionBusy = null;
    }
  }

  async function copyError() {
    if (!lastError) return;
    try {
      await navigator.clipboard.writeText(lastError);
      log.add("Erreur copiée dans le presse-papiers.", "success");
    } catch (e) {
      log.add(`Copie impossible : ${e}`, "error");
    }
  }

  const credsPatch = () => {
    const c = deps.creds();
    return {
      discord_bot_token: c.token,
      discord_cmd_channel_id: c.cmd,
      discord_log_channel_id: c.log,
    };
  };

  async function restart() {
    if (restarting) return;
    restarting = true;
    botStopped = false;
    status = "connecting";
    log.add("Redémarrage du bot…", "info");
    try {
      await patchConfig({
        ...credsPatch(),
        discord_enabled: deps.enabled(),
        discord_bot_stopped: false,
      });
      const c = deps.creds();
      notifyConfig(c.token, c.cmd, c.log, deps.enabled(), false);
      recordEvent("Redémarrage demandé");
      log.add("Signal de redémarrage envoyé", "info");
    } catch (e) {
      log.add(`Erreur redémarrage : ${e}`, "error");
      status = "disconnected";
    } finally {
      restarting = false;
    }
  }

  async function stop() {
    if (stopping) return;
    stopping = true;
    log.add("Arrêt du bot demandé…", "info");
    try {
      await invoke("stop_bot");
      botStopped = true;
      botName = null;
      markDown("disconnected");
      // Persister discord_bot_stopped: true dans la config
      await patchConfig({ discord_bot_stopped: true });
      const c = deps.creds();
      notifyConfig(c.token, c.cmd, c.log, deps.enabled(), true);
      recordEvent("Arrêté manuellement");
      log.add("Bot arrêté manuellement.", "info");
    } catch (e) {
      log.add(`Erreur arrêt : ${e}`, "error");
    } finally {
      stopping = false;
    }
  }

  async function start() {
    const c = deps.creds();
    if (starting || !c.token || !c.cmd) return;
    starting = true;
    botStopped = false;
    status = "connecting";
    log.add("Démarrage du bot…", "info");
    try {
      const current = await invoke<Record<string, unknown>>("load_config");
      await invoke("start_bot", {
        config: {
          ...current,
          ...credsPatch(),
          discord_enabled: true,
          discord_bot_stopped: false,
        },
      });
      notifyConfig(c.token, c.cmd, c.log, true, false);
      recordEvent("Démarrage demandé");
      log.add("Signal de démarrage envoyé.", "info");
    } catch (e) {
      log.add(`Erreur démarrage : ${e}`, "error");
      status = "disconnected";
      botStopped = true;
    } finally {
      starting = false;
    }
  }

  return {
    get status()         { return status; },
    get botName()        { return botName; },
    get lastError()      { return lastError; },
    get restarting()     { return restarting; },
    get stopping()       { return stopping; },
    get starting()       { return starting; },
    get botStopped()     { return botStopped; },
    get reconnectCount() { return reconnectCount; },
    get connectedSince() { return connectedSince; },
    get uptimeStr()      { return uptimeStr; },
    get lastEvent()      { return lastEvent; },
    get now()            { return now; },
    get paused()         { return encodingStore.paused; },
    get encoding()       { return encodingStore.encoding; },
    get progress()       { return encodingStore.progress; },
    get actionBusy()     { return actionBusy; },
    /** Discord activé dans la config (valeurs saisies si la fenêtre est ouverte). */
    get enabled()        { return deps.enabled(); },
    get hasToken()       { return !!deps.creds().token; },
    get canStart()       { const c = deps.creds(); return !!c.token && !!c.cmd; },
    attach, syncSaved, init, destroy, doAction, restart, stop, start, copyError,
  };
}

export type BotConnection = ReturnType<typeof createBotConnection>;

let singleton: BotConnection | null = null;

/** La connexion unique de l'application (créée à la demande ; `init()` est lancé au démarrage par la page principale). */
export function getBotConnection(): BotConnection {
  return (singleton ??= createBotConnection(createBotLog()));
}
