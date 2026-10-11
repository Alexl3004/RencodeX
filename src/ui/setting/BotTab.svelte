<script lang="ts">
  import { onMount, onDestroy, untrack } from "svelte";
  import { listen, type UnlistenFn } from "@tauri-apps/api/event";
  import { invoke } from "@tauri-apps/api/core";
  import {
    RefreshCw, Wifi, WifiOff, Bot, Hash, Key, Activity,
    Pause, Play, Square, SkipForward, Terminal, Clock,
    ChevronDown, ChevronRight, Zap, AlertTriangle,
    Eye, EyeOff, Save, ShieldCheck, Plus, X, ToggleLeft, ToggleRight,
    FlaskConical, Copy,
  } from "@lucide/svelte";

  // ── Types ────────────────────────────────────────────────────────────────────

  type BotStatus = "connecting" | "connected" | "disconnected" | "error";

  interface ProgressEvent {
    file_index: number;
    file_total: number;
    file_name: string;
    percent: number;
    speed: number;
    remaining_file: number;
    remaining_total: number;
  }

  type Props = {
    discordEnabled: boolean;
    discordBotToken: string;
    discordCmdChannelId: string;
    discordLogChannelId: string;
    discordBotStopped: boolean;
    /** IDs Discord autorisés (chaînes : un snowflake dépasse 2^53). */
    allowedUserIds?: string[];
    restrictAccess?: boolean;
    onConfigChange?: (token: string, cmdChannelId: string, logChannelId: string, enabled: boolean, botStopped: boolean) => void;
    onAccessChange?: (ids: string[], restrict: boolean) => void;
  };

  let {
    discordEnabled, discordBotToken, discordCmdChannelId, discordLogChannelId, discordBotStopped,
    allowedUserIds = [], restrictAccess = false,
    onConfigChange, onAccessChange,
  }: Props = $props();

  // Champs locaux éditables — initialisés depuis les props dans onMount
  let localToken      = $state("");
  let localChannelId  = $state("");
  let localLogChannel = $state("");
  let showToken       = $state(false);
  let savingCreds     = $state(false);

  // ── Accès (whitelist) ───────────────────────────────────────────────────────
  let localIds        = $state<string[]>([]);
  let localRestrict   = $state(false);
  let newUserId       = $state("");
  let accessError     = $state<string | null>(null);

  /** Pseudos résolus via l'API Discord, indexés par ID (chaîne). */
  let userNames       = $state<Record<string, string>>({});

  async function resolveNames(ids: string[]) {
    const missing = ids.filter((id) => !(id in userNames));
    if (missing.length === 0) return;
    try {
      const found = await invoke<Record<string, string>>("get_discord_user_names", { ids: missing });
      userNames = { ...userNames, ...found };
    } catch {
      /* token absent ou API injoignable : on garde l'affichage par ID seul */
    }
  }

  const U64_MAX = 18446744073709551615n;

  /** Valide un ID Discord : numérique, 17–20 chiffres, tient dans un u64. */
  function parseUserId(raw: string): string | null {
    const v = raw.trim();
    if (!/^\d{17,20}$/.test(v)) return null;
    const n = BigInt(v);
    if (n === 0n || n > U64_MAX) return null;
    return n.toString();
  }

  function addUserId() {
    const id = parseUserId(newUserId);
    if (!id) {
      accessError = "ID invalide : 17 à 20 chiffres attendus (ex : 123456789012345678).";
      return;
    }
    if (localIds.includes(id)) {
      accessError = "Cet ID est déjà dans la liste.";
      return;
    }
    localIds = [...localIds, id];
    newUserId = "";
    accessError = null;
    resolveNames([id]);
  }

  function removeUserId(id: string) {
    localIds = localIds.filter((x) => x !== id);
    // Garde-fou : liste vide ⇒ restriction désactivée (sinon bot inutilisable).
    if (localIds.length === 0) localRestrict = false;
  }

  function toggleRestrict() {
    if (localIds.length === 0) return;
    localRestrict = !localRestrict;
  }

  // ── Constantes de persistance (cache UI seulement) ───────────────────────
  // La source de vérité est get_bot_status() côté Rust.
  // localStorage sert uniquement à éviter un flash visuel au montage.

  const LS_STATUS_KEY  = "rencodex:bot:status";
  const LS_BOTNAME_KEY = "rencodex:bot:name";
  const LS_SINCE_KEY   = "rencodex:bot:since";

  // ── État du bot ─────────────────────────────────────────────────────────────

  // Valeur initiale depuis localStorage (évite le flash "Déconnecté" → "Connecté")
  // puis écrasée immédiatement par get_bot_status() dans onMount.
  const storedStatus = (localStorage.getItem(LS_STATUS_KEY) ?? "disconnected") as BotStatus;

  let status       = $state<BotStatus>(storedStatus);
  let botName      = $state<string | null>(localStorage.getItem(LS_BOTNAME_KEY));
  let lastError    = $state<string | null>(null);
  let restarting   = $state(false);
  let stopping     = $state(false);
  let starting     = $state(false);
  /** true = l'utilisateur a arrêté le bot manuellement depuis l'UI */
  let botStopped   = $state(false);
  let reconnectCount = $state(0);
  let logs      = $state<{ time: string; msg: string; type: "info" | "error" | "success" }[]>([]);

  // Uptime
  const storedSince = localStorage.getItem(LS_SINCE_KEY);
  let connectedSince = $state<number | null>(storedSince ? Number(storedSince) : null);
  let uptimeStr  = $state("—");
  let uptimeTimer: ReturnType<typeof setInterval> | null = null;

  function startUptimeTimer() {
    stopUptimeTimer();
    uptimeTimer = setInterval(() => {
      if (!connectedSince) { uptimeStr = "—"; return; }
      const secs = Math.floor((Date.now() - connectedSince) / 1000);
      const h = Math.floor(secs / 3600);
      const m = Math.floor((secs % 3600) / 60);
      const s = secs % 60;
      uptimeStr = h > 0
        ? `${h}h ${m.toString().padStart(2, "0")}m`
        : `${m}m ${s.toString().padStart(2, "0")}s`;
    }, 1000);
  }
  function stopUptimeTimer() {
    if (uptimeTimer !== null) { clearInterval(uptimeTimer); uptimeTimer = null; }
  }

  // ── Contrôle encodage ────────────────────────────────────────────────────────

  let paused    = $state(false);
  let encoding  = $state(false);
  let progress  = $state<ProgressEvent | null>(null);
  let actionBusy = $state<"pause" | "resume" | "cancel" | "skip" | null>(null);

  async function doAction(action: "pause" | "resume" | "cancel" | "skip") {
    if (actionBusy) return;
    actionBusy = action;
    try {
      if (action === "pause")  await invoke("pause_encoding");
      if (action === "resume") await invoke("resume_encoding");
      if (action === "cancel") await invoke("cancel_encoding");
      if (action === "skip")   await invoke("skip_encoding");
    } catch (e) {
      addLog(`Erreur commande ${action} : ${e}`, "error");
    } finally {
      actionBusy = null;
    }
  }

  // ── Référence des commandes ──────────────────────────────────────────────────

  const BOT_COMMANDS = [
    { cmd: "!status",  desc: "Progression de l'encodage en cours" },
    { cmd: "!queue",   desc: "Liste des fichiers en attente" },
    { cmd: "!skip",    desc: "Passer au fichier suivant" },
    { cmd: "!pause",   desc: "Mettre l'encodage en pause" },
    { cmd: "!resume",  desc: "Reprendre l'encodage" },
    { cmd: "!cancel",  desc: "Annuler l'encodage" },
    { cmd: "!panel",   desc: "Ouvrir le panneau interactif avec boutons" },
    { cmd: "!help",    desc: "Afficher l'aide" },
  ] as const;

  let showCommands = $state(false);
  let showLogs     = $state(false);
  let showDiag     = $state(false);

  // ── Diagnostic ──────────────────────────────────────────────────────────────
  // Les tests utilisent les valeurs du formulaire (même non sauvegardées).
  // Chaque résultat est écrit dans le Journal ; le Journal s'ouvre sur échec.

  type TestResult = { ok: boolean; message: string };

  let testBusy      = $state<string | null>(null);
  let testingAll    = $state(false);
  let testAccessId  = $state("");

  async function runTest(key: string, label: string, fn: () => Promise<TestResult>): Promise<boolean> {
    if (testBusy) return false;
    testBusy = key;
    try {
      const r = await fn();
      addLog(`[Test ${label}] ${r.message}`, r.ok ? "success" : "error");
      if (!r.ok) showLogs = true;
      return r.ok;
    } catch (e) {
      addLog(`[Test ${label}] Erreur inattendue : ${e}`, "error");
      showLogs = true;
      return false;
    } finally {
      testBusy = null;
    }
  }

  const testToken = () =>
    runTest("token", "token", () =>
      invoke<TestResult>("test_discord_token", { token: localToken }));

  const testCmdChannel = () =>
    runTest("cmd", "salon commandes", () =>
      invoke<TestResult>("test_discord_channel", {
        token: localToken, channelId: localChannelId, label: "commandes",
      }));

  const testLogChannel = () =>
    runTest("log", "salon logs", () =>
      invoke<TestResult>("test_discord_channel", {
        token: localToken, channelId: localLogChannel, label: "logs",
      }));

  const testPanel = () =>
    runTest("panel", "panneau", () =>
      invoke<TestResult>("test_discord_panel", {
        token: localToken, channelId: localChannelId,
      }));

  const testAccess = () =>
    runTest("access", "accès", () =>
      invoke<TestResult>("test_discord_access", { userId: testAccessId }));

  async function testAll() {
    if (testBusy || testingAll) return;
    testingAll = true;
    try {
      if (!(await testToken())) return; // inutile de continuer sans token valide
      await testCmdChannel();
      await testLogChannel();
    } finally {
      testingAll = false;
    }
  }

  async function copyLogs() {
    const text = [...logs].reverse()
      .map((l) => `${l.time} [${l.type}] ${l.msg}`)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      addLog("Journal copié dans le presse-papiers.", "success");
    } catch (e) {
      addLog(`Copie impossible : ${e}`, "error");
    }
  }

  // ── Listeners Tauri ─────────────────────────────────────────────────────────

  let unlisten: UnlistenFn[] = [];

  function addLog(msg: string, type: "info" | "error" | "success" = "info") {
    const time = new Date().toLocaleTimeString("fr-FR", {
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
    logs = [{ time, msg, type }, ...logs].slice(0, 100);
  }

  function persistStatus(s: BotStatus, name: string | null = null) {
    localStorage.setItem(LS_STATUS_KEY, s);
    if (name !== null) localStorage.setItem(LS_BOTNAME_KEY, name);
    else localStorage.removeItem(LS_BOTNAME_KEY);
  }

  // ── Synchronisation props → champs locaux ──────────────────────────────────
  // Les props arrivent APRÈS le montage : Settings charge la config en async
  // (loadSettings) alors que cet onglet est déjà affiché. Copier les props une
  // seule fois dans onMount laissait donc tous les champs vides à chaque
  // lancement (et un « Sauvegarder » aurait écrasé la vraie config).
  // Règle : un champ est mis à jour seulement s'il n'a pas été modifié par
  // l'utilisateur (= il est encore égal à la dernière valeur reçue).
  let synced = {
    token: "", cmd: "", log: "",
    ids: [] as string[], restrict: false,
  };
  const sameIds = (a: string[], b: string[]) =>
    a.length === b.length && a.every((x, i) => x === b[i]);

  $effect(() => {
    const t = discordBotToken;
    const c = discordCmdChannelId;
    const l = discordLogChannelId;
    const ids = [...allowedUserIds];
    const r = restrictAccess && ids.length > 0;
    untrack(() => {
      if (localToken === synced.token)           localToken = t;
      if (localChannelId === synced.cmd)         localChannelId = c;
      if (localLogChannel === synced.log)        localLogChannel = l;
      if (sameIds(localIds, synced.ids))         localIds = ids;
      if (localRestrict === synced.restrict)     localRestrict = r;
      synced = { token: t, cmd: c, log: l, ids, restrict: r };
      if (ids.length > 0) resolveNames(ids);
    });
  });

  onMount(async () => {
    // Restaurer l'état "arrêté manuellement" depuis la config persistée
    if (discordBotStopped) {
      botStopped = true;
    }

    // ── Source de vérité : interroger Rust directement ──────────────────────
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
        addLog(`Bot connecté en tant que ${botName ?? s.name}`, "success");
      } else {
        if (status === "connected") {
          status = "disconnected";
          persistStatus("disconnected");
        }
        connectedSince = null;
        localStorage.removeItem(LS_SINCE_KEY);

        if (discordBotStopped) {
          addLog("Bot arrêté (état restauré depuis la config).", "info");
        } else if (localToken || discordBotToken) {
          status = "connecting";
          addLog("Connexion en cours…", "info");
        }
      }
    } catch (e) {
      addLog("Impossible de vérifier le statut du bot.", "info");
    }

    // Lire l'état pause courant
    try {
      paused = await invoke<boolean>("get_paused");
    } catch { /* ignore */ }

    unlisten.push(
      await listen<{ name: string }>("discord-bot-connected", (e) => {
        const wasConnected = status === "connected";
        status = "connected";
        botName = e.payload.name;
        lastError = null;
        botStopped = false;
        connectedSince = Date.now();
        localStorage.setItem(LS_SINCE_KEY, String(connectedSince));
        persistStatus("connected", botName);
        startUptimeTimer();
        if (wasConnected) reconnectCount++;
        addLog(reconnectCount > 0
          ? `Reconnecté en tant que ${e.payload.name} (×${reconnectCount})`
          : `Connecté en tant que ${e.payload.name}`, "success");
      }),

      await listen("discord-bot-disconnected", () => {
        status = "disconnected";
        botName = null;
        connectedSince = null;
        stopUptimeTimer();
        uptimeStr = "—";
        persistStatus("disconnected");
        localStorage.removeItem(LS_SINCE_KEY);
        addLog("Bot déconnecté", "info");
      }),

      await listen<{ message: string }>("discord-bot-error", (e) => {
        status = "error";
        lastError = e.payload.message;
        connectedSince = null;
        stopUptimeTimer();
        uptimeStr = "—";
        persistStatus("error");
        localStorage.removeItem(LS_SINCE_KEY);
        addLog(`Erreur : ${e.payload.message}`, "error");
      }),

      await listen<{ user_id: string; name?: string | null; source: "message" | "button" }>(
        "discord-unauthorized",
        (e) => {
          const { user_id, name, source } = e.payload;
          const who = name ? `${name} (${user_id})` : user_id;
          addLog(
            `Accès refusé : ${who} via ${source === "button" ? "bouton" : "commande"}`,
            "error",
          );
        },
      ),

      await listen<ProgressEvent>("encode-progress", (e) => {
        progress = e.payload;
        encoding = true;
      }),

      await listen<boolean>("encode-paused", (e) => {
        paused = e.payload;
        addLog(paused ? "Encodage mis en pause (Discord)" : "Encodage repris (Discord)", "info");
      }),

      await listen("encode-cancelled", () => {
        encoding = false;
        progress = null;
        paused = false;
        addLog("Encodage annulé", "info");
      }),

      await listen("encode-done", () => {
        encoding = false;
        progress = null;
        paused = false;
      }),
    );

  });

  onDestroy(() => {
    unlisten.forEach(fn => fn());
    stopUptimeTimer();
  });

  // ── Redémarrage ─────────────────────────────────────────────────────────────

  async function saveCredentials() {
    if (savingCreds) return;
    savingCreds = true;
    try {
      // Garde-fou : liste vide ⇒ restriction désactivée.
      const restrict = localRestrict && localIds.length > 0;
      const currentCfg = await invoke<Record<string, unknown>>("load_config");
      await invoke("save_config", {
        config: {
          ...currentCfg,
          discord_bot_token: localToken,
          discord_cmd_channel_id: localChannelId,
          discord_log_channel_id: localLogChannel,
          discord_enabled: discordEnabled,
          discord_bot_stopped: botStopped,
          allowed_user_ids: localIds,
          restrict_access: restrict,
        },
      });
      localRestrict = restrict;
      onConfigChange?.(localToken, localChannelId, localLogChannel, discordEnabled, botStopped);
      onAccessChange?.([...localIds], restrict);
      addLog("Configuration sauvegardée.", "success");
    } catch (e) {
      addLog(`Erreur sauvegarde : ${e}`, "error");
    } finally {
      savingCreds = false;
    }
  }

  async function restartBot() {
    if (restarting) return;
    restarting = true;
    botStopped = false;
    status = "connecting";
    addLog("Redémarrage du bot…", "info");
    try {
      const currentCfg = await invoke<Record<string, unknown>>("load_config");
      await invoke("save_config", {
        config: {
          ...currentCfg,
          discord_bot_token: localToken,
          discord_cmd_channel_id: localChannelId,
          discord_log_channel_id: localLogChannel,
          discord_enabled: discordEnabled,
          discord_bot_stopped: false,
        },
      });
      onConfigChange?.(localToken, localChannelId, localLogChannel, discordEnabled, false);
      addLog("Signal de redémarrage envoyé", "info");
    } catch (e) {
      addLog(`Erreur redémarrage : ${e}`, "error");
      status = "disconnected";
    } finally {
      restarting = false;
    }
  }

  async function stopBot() {
    if (stopping) return;
    stopping = true;
    addLog("Arrêt du bot demandé…", "info");
    try {
      await invoke("stop_bot");
      botStopped = true;
      status = "disconnected";
      botName = null;
      connectedSince = null;
      stopUptimeTimer();
      uptimeStr = "—";
      persistStatus("disconnected");
      localStorage.removeItem(LS_SINCE_KEY);
      // Persister discord_bot_stopped: true dans la config
      const currentCfg = await invoke<Record<string, unknown>>("load_config");
      await invoke("save_config", {
        config: { ...currentCfg, discord_bot_stopped: true },
      });
      onConfigChange?.(localToken, localChannelId, localLogChannel, discordEnabled, true);
      addLog("Bot arrêté manuellement.", "info");
    } catch (e) {
      addLog(`Erreur arrêt : ${e}`, "error");
    } finally {
      stopping = false;
    }
  }

  async function startBot() {
    if (starting || !localToken || !localChannelId) return;
    starting = true;
    botStopped = false;
    status = "connecting";
    addLog("Démarrage du bot…", "info");
    try {
      const currentCfg = await invoke<Record<string, unknown>>("load_config");
      await invoke("start_bot", {
        config: {
          ...currentCfg,
          discord_bot_token: localToken,
          discord_cmd_channel_id: localChannelId,
          discord_log_channel_id: localLogChannel,
          discord_enabled: true,
          discord_bot_stopped: false,
        },
      });
      onConfigChange?.(localToken, localChannelId, localLogChannel, true, false);
      addLog("Signal de démarrage envoyé.", "info");
    } catch (e) {
      addLog(`Erreur démarrage : ${e}`, "error");
      status = "disconnected";
      botStopped = true;
    } finally {
      starting = false;
    }
  }

  // ── Formatage ────────────────────────────────────────────────────────────────

  function fmtSecs(s: number) {
    if (!isFinite(s) || s <= 0) return "—";
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return m > 0 ? `${m}m ${sec.toString().padStart(2, "0")}s` : `${sec}s`;
  }

  // ── Dérivés UI ───────────────────────────────────────────────────────────────

  let statusLabel = $derived(
    status === "connected"  ? "Connecté"   :
    status === "connecting" ? "Connexion…" :
    status === "error"      ? "Erreur"     :
                              "Déconnecté"
  );

  let statusColor = $derived(
    status === "connected"  ? "var(--color-success)"  :
    status === "connecting" ? "var(--color-accent)"   :
    status === "error"      ? "var(--color-danger)"   :
                              "var(--color-subtext)"
  );

  let maskedToken = $derived(
    localToken.length > 12
      ? localToken.slice(0, 6) + "•".repeat(20) + localToken.slice(-4)
      : localToken
        ? "•".repeat(localToken.length)
        : "—"
  );

  // Détecter si les champs ont changé par rapport aux props reçues
  let credsDirty = $derived(
    localToken !== discordBotToken ||
    localChannelId !== discordCmdChannelId ||
    localLogChannel !== discordLogChannelId
  );

  let accessDirty = $derived(
    localRestrict !== (restrictAccess && allowedUserIds.length > 0) ||
    localIds.length !== allowedUserIds.length ||
    localIds.some((id, i) => id !== allowedUserIds[i])
  );

  let configDirty = $derived(credsDirty || accessDirty);

  let progressFilled = $derived(
    progress ? Math.round((progress.percent / 100) * 20) : 0
  );
</script>

<svelte:head>
  <script type="module" src="https://cdn.jsdelivr.net/npm/ldrs/dist/auto/ring.js"></script>
  <script type="module" src="https://cdn.jsdelivr.net/npm/ldrs/dist/auto/dot-pulse.js"></script>
  <script type="module" src="https://cdn.jsdelivr.net/npm/ldrs/dist/auto/bouncy.js"></script>
</svelte:head>

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Bot Discord</h2>
      <p class="section-desc">Statut de connexion et contrôle direct du bot de commandes.</p>
    </div>
  </header>

  <!-- ── Carte statut ───────────────────────────────────────────────────────── -->
  <div class="status-card" style="--status-color: {statusColor}">
    <div class="status-icon">
      {#if status === "connected"}
        <Wifi class="w-5 h-5" />
      {:else if status === "connecting"}
        <l-dot-pulse size="28" speed="1.3" color="var(--color-accent)"></l-dot-pulse>
      {:else if status === "error"}
        <AlertTriangle class="w-5 h-5" />
      {:else}
        <WifiOff class="w-5 h-5" />
      {/if}
    </div>

    <div class="status-body">
      <div class="status-label">
        {statusLabel}
        {#if botStopped && status !== "connected"}
          <span class="stopped-badge">Arrêté</span>
        {/if}
      </div>
      {#if botName}
        <div class="status-name">
          <Bot class="w-3 h-3" aria-hidden="true" />
          {botName}
        </div>
      {/if}
      {#if lastError}
        <div class="status-error" title={lastError}>{lastError}</div>
      {/if}
      {#if reconnectCount > 0}
        <div class="reconnect-count">
          <RefreshCw class="w-2.5 h-2.5" />
          {reconnectCount} reconnexion{reconnectCount > 1 ? "s" : ""}
        </div>
      {/if}
    </div>

    {#if status === "connected" && connectedSince}
      <div class="uptime-badge">
        <Clock class="w-3 h-3" />
        <span>{uptimeStr}</span>
      </div>
    {/if}

    <!-- Actions bot -->
    <div class="bot-actions">
      {#if status === "connected" || status === "connecting"}
        <!-- Arrêter -->
        <button
          onclick={stopBot}
          disabled={stopping}
          class="restart-btn restart-btn--danger"
          aria-label="Arrêter le bot"
          title="Arrêter le bot (supervision + connexion)"
        >
          <Square class="w-3.5 h-3.5" />
          {#if stopping}
            <l-ring size="10" stroke="1.5" color="currentColor"></l-ring>
          {:else}
            Arrêter
          {/if}
        </button>
        <!-- Redémarrer -->
        <button
          onclick={restartBot}
          disabled={restarting || !localToken}
          class="restart-btn"
          aria-label="Redémarrer le bot"
          title="Redémarrer le bot"
        >
          <RefreshCw class="w-3.5 h-3.5 {restarting ? 'animate-spin' : ''}" />
          {#if restarting}
            <l-ring size="10" stroke="1.5" color="currentColor"></l-ring>
          {:else}
            Redémarrer
          {/if}
        </button>
      {:else}
        <!-- Démarrer -->
        <button
          onclick={startBot}
          disabled={starting || !localToken || !localChannelId}
          class="restart-btn restart-btn--start"
          aria-label="Démarrer le bot"
          title={!localToken || !localChannelId ? "Token ou salon manquant" : "Démarrer le bot"}
        >
          <Play class="w-3.5 h-3.5 {starting ? 'animate-pulse' : ''}" />
          {#if starting}
            <l-ring size="10" stroke="1.5" color="currentColor"></l-ring>
          {:else}
            Démarrer
          {/if}
        </button>
      {/if}
    </div>
  </div>

  <!-- ── Configuration (identifiants + accès) ───────────────────────────────── -->
  <div class="creds-section">
    <div class="creds-header">
      <Key class="w-3.5 h-3.5" style="color: var(--color-accent)" />
      <span class="creds-title">Configuration</span>
    </div>

    <div class="creds-body">
      <!-- Token -->
      <div class="cred-field">
        <label for="bot-token" class="cred-label">Token du bot</label>
        <div class="cred-input-wrap">
          <input
            id="bot-token"
            type={showToken ? "text" : "password"}
            bind:value={localToken}
            placeholder="MTEx…"
            class="cred-input"
            autocomplete="off"
            spellcheck="false"
          />
          <button
            type="button"
            onclick={() => (showToken = !showToken)}
            class="cred-eye"
            aria-label={showToken ? "Masquer le token" : "Afficher le token"}
          >
            {#if showToken}
              <EyeOff class="w-3.5 h-3.5" />
            {:else}
              <Eye class="w-3.5 h-3.5" />
            {/if}
          </button>
        </div>
      </div>

      <!-- Salons -->
      <div class="cred-grid">
        <div class="cred-field">
          <label for="bot-cmd-channel" class="cred-label">Salon de commandes</label>
          <input
            id="bot-cmd-channel"
            type="text"
            bind:value={localChannelId}
            placeholder="ID du salon"
            class="cred-input"
            autocomplete="off"
            inputmode="numeric"
          />
        </div>
        <div class="cred-field">
          <label for="bot-log-channel" class="cred-label">Salon de logs</label>
          <input
            id="bot-log-channel"
            type="text"
            bind:value={localLogChannel}
            placeholder="ID du salon"
            class="cred-input"
            autocomplete="off"
            inputmode="numeric"
          />
        </div>
      </div>

      <!-- Accès -->
      <div class="cred-divider"></div>

      <div class="access-switch-row">
        <button
          type="button"
          role="switch"
          aria-checked={localRestrict}
          aria-label="Restreindre l'accès aux utilisateurs autorisés"
          class="access-switch"
          onclick={toggleRestrict}
          disabled={localIds.length === 0}
          title={localIds.length === 0
            ? "Ajoutez au moins un ID pour activer la restriction"
            : localRestrict ? "Désactiver la restriction" : "Activer la restriction"}
        >
          {#if localRestrict}
            <ToggleRight class="w-4 h-4" style="color: var(--color-accent)" />
          {:else}
            <ToggleLeft class="w-4 h-4" style="color: var(--color-subtext); opacity: 0.5" />
          {/if}
        </button>
        <div class="access-switch-text">
          <span class="cred-label">Restreindre l'accès</span>
          <span class="cred-note access-note">
            {#if localIds.length === 0}
              Ajoutez un ID pour activer la restriction.
            {:else if localRestrict}
              Seuls les IDs ci-dessous peuvent piloter le bot.
            {:else}
              Désactivé : tout le salon peut piloter le bot.
            {/if}
          </span>
        </div>
      </div>

      <div class="cred-field">
        <div class="access-add-row">
          <input
            id="bot-allowed-id"
            type="text"
            bind:value={newUserId}
            oninput={() => (accessError = null)}
            onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); addUserId(); } }}
            placeholder="Ajouter un ID utilisateur (17–20 chiffres)"
            class="cred-input"
            autocomplete="off"
            inputmode="numeric"
            maxlength="20"
            aria-label="ID utilisateur Discord à autoriser"
            title="Discord → Avancés → Mode développeur, puis clic droit sur l'utilisateur → Copier l'identifiant"
          />
          <button
            type="button"
            class="save-creds-btn"
            onclick={addUserId}
            disabled={!newUserId.trim()}
          >
            <Plus class="w-3.5 h-3.5" />
            Ajouter
          </button>
        </div>
        {#if accessError}
          <span class="access-error" role="alert">{accessError}</span>
        {/if}
      </div>

      {#if localIds.length > 0}
        <ul class="access-chips" aria-label="Utilisateurs autorisés">
          {#each localIds as id (id)}
            <li class="access-chip">
              {#if userNames[id]}
                <span class="access-chip-name">{userNames[id]}</span>
              {/if}
              <code>{id}</code>
              <button
                type="button"
                class="access-chip-x"
                onclick={() => removeUserId(id)}
                aria-label={`Retirer ${id}`}
                title="Retirer"
              >
                <X class="w-3 h-3" />
              </button>
            </li>
          {/each}
        </ul>
      {/if}

      <div class="creds-footer">
        <span class="cred-note">
          {configDirty ? "Modifications non sauvegardées · redémarre le bot" : "À jour"}
        </span>
        <button
          type="button"
          onclick={saveCredentials}
          disabled={savingCreds || !configDirty}
          class="save-creds-btn"
          title={configDirty ? "Sauvegarder la configuration" : "Aucune modification"}
        >
          <Save class="w-3.5 h-3.5" />
          {#if savingCreds}
            <l-ring size="10" stroke="1.5" color="currentColor"></l-ring>
          {:else}
            Sauvegarder
          {/if}
        </button>
      </div>
    </div>
  </div>

  <!-- ── Panneau de contrôle encodage ──────────────────────────────────────── -->
  {#if encoding}
  <div class="control-panel">
    <div class="control-header">
      <Zap class="w-3.5 h-3.5" style="color: var(--color-accent)" />
      <span class="control-title">Contrôle encodage</span>
      <span class="control-badge badge-encoding">EN COURS</span>
    </div>

    {#if encoding && progress}
      <!-- Barre de progression -->
      <div class="progress-block">
        <div class="progress-meta">
          <span class="progress-filename" title={progress.file_name}>{progress.file_name}</span>
          <span class="progress-pos">{progress.file_index + 1}/{progress.file_total}</span>
        </div>

        <div class="progress-bar-wrap" role="progressbar" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}>
          <div class="progress-bar" style="width: {progress.percent.toFixed(1)}%"></div>
        </div>

        <div class="progress-stats">
          <span class="prog-stat">
            <span class="prog-stat-label">%</span>
            <span class="prog-stat-val">{progress.percent.toFixed(1)}</span>
          </span>
          <span class="prog-stat">
            <span class="prog-stat-label">Vitesse</span>
            <span class="prog-stat-val">{progress.speed.toFixed(2)}x</span>
          </span>
          <span class="prog-stat">
            <span class="prog-stat-label">Restant</span>
            <span class="prog-stat-val">{fmtSecs(progress.remaining_file)}</span>
          </span>
          <span class="prog-stat">
            <span class="prog-stat-label">Total</span>
            <span class="prog-stat-val">{fmtSecs(progress.remaining_total)}</span>
          </span>
        </div>

        {#if paused}
          <div class="paused-badge">
            <Pause class="w-3 h-3" />
            En pause
          </div>
        {/if}
      </div>
    {:else}
      <p class="control-empty">Aucun encodage en cours. Les boutons seront actifs dès le démarrage.</p>
    {/if}

    <!-- Boutons de contrôle -->
    <div class="control-btns">
      {#if !paused}
        <button
          onclick={() => doAction("pause")}
          disabled={!encoding || !!actionBusy}
          class="ctrl-btn ctrl-btn--secondary"
          title="Mettre en pause"
        >
          <Pause class="w-3.5 h-3.5" />
          Pause
          {#if actionBusy === "pause"}<l-ring size="10" stroke="1.5" color="currentColor"></l-ring>{/if}
        </button>
      {:else}
        <button
          onclick={() => doAction("resume")}
          disabled={!encoding || !!actionBusy}
          class="ctrl-btn ctrl-btn--success"
          title="Reprendre"
        >
          <Play class="w-3.5 h-3.5" />
          Reprendre
          {#if actionBusy === "resume"}<l-ring size="10" stroke="1.5" color="currentColor"></l-ring>{/if}
        </button>
      {/if}

      <button
        onclick={() => doAction("skip")}
        disabled={!encoding || !!actionBusy}
        class="ctrl-btn ctrl-btn--secondary"
        title="Passer au fichier suivant"
      >
        <SkipForward class="w-3.5 h-3.5" />
        Suivant
        {#if actionBusy === "skip"}<l-ring size="10" stroke="1.5" color="currentColor"></l-ring>{/if}
      </button>

      <button
        onclick={() => doAction("cancel")}
        disabled={!encoding || !!actionBusy}
        class="ctrl-btn ctrl-btn--danger"
        title="Annuler l'encodage"
      >
        <Square class="w-3.5 h-3.5" />
        Annuler
        {#if actionBusy === "cancel"}<l-ring size="10" stroke="1.5" color="currentColor"></l-ring>{/if}
      </button>
    </div>
  </div>
  {/if}

  <!-- ── Référence des commandes bot ────────────────────────────────────────── -->
  <div class="commands-section">
    <button
      class="commands-toggle"
      onclick={() => (showCommands = !showCommands)}
      aria-expanded={showCommands}
      type="button"
    >
      <Terminal class="w-3.5 h-3.5" style="color: var(--color-accent)" />
      <span class="commands-toggle-label">Commandes Discord disponibles</span>
      {#if showCommands}
        <ChevronDown class="w-3.5 h-3.5 ml-auto" style="color: var(--color-subtext)" />
      {:else}
        <ChevronRight class="w-3.5 h-3.5 ml-auto" style="color: var(--color-subtext)" />
      {/if}
    </button>

    {#if showCommands}
      <div class="commands-body">
        {#each BOT_COMMANDS as row}
          <div class="cmd-row">
            <code class="cmd-name">{row.cmd}</code>
            <span class="cmd-desc">{row.desc}</span>
          </div>
        {/each}
        <div class="cmd-note">
          Limite : 2 commandes / 10 s par utilisateur · Les boutons via <code class="cmd-name-inline">!panel</code> répondent de façon éphémère.
        </div>
      </div>
    {/if}
  </div>

  <!-- ── Diagnostic ─────────────────────────────────────────────────────────── -->
  <div class="commands-section">
    <button
      class="commands-toggle"
      onclick={() => (showDiag = !showDiag)}
      aria-expanded={showDiag}
      type="button"
    >
      <FlaskConical class="w-3.5 h-3.5" style="color: var(--color-accent)" />
      <span class="commands-toggle-label">Diagnostic</span>
      {#if showDiag}
        <ChevronDown class="w-3.5 h-3.5 ml-auto" style="color: var(--color-subtext)" />
      {:else}
        <ChevronRight class="w-3.5 h-3.5 ml-auto" style="color: var(--color-subtext)" />
      {/if}
    </button>

    {#if showDiag}
      <div class="diag-body">
        <p class="cred-note diag-note">
          Teste les valeurs saisies ci-dessus (même non sauvegardées). Les salons et le
          panneau reçoivent un vrai message. Résultats dans le Journal.
        </p>

        <div class="diag-grid">
          <button type="button" class="ctrl-btn ctrl-btn--secondary" onclick={testToken}
            disabled={!!testBusy || testingAll}>
            Token
            {#if testBusy === "token"}<l-ring size="10" stroke="1.5" color="currentColor"></l-ring>{/if}
          </button>
          <button type="button" class="ctrl-btn ctrl-btn--secondary" onclick={testCmdChannel}
            disabled={!!testBusy || testingAll}>
            Salon commandes
            {#if testBusy === "cmd"}<l-ring size="10" stroke="1.5" color="currentColor"></l-ring>{/if}
          </button>
          <button type="button" class="ctrl-btn ctrl-btn--secondary" onclick={testLogChannel}
            disabled={!!testBusy || testingAll}>
            Salon logs
            {#if testBusy === "log"}<l-ring size="10" stroke="1.5" color="currentColor"></l-ring>{/if}
          </button>
          <button type="button" class="ctrl-btn ctrl-btn--secondary" onclick={testPanel}
            disabled={!!testBusy || testingAll}>
            Panneau
            {#if testBusy === "panel"}<l-ring size="10" stroke="1.5" color="currentColor"></l-ring>{/if}
          </button>
          <button type="button" class="ctrl-btn ctrl-btn--success" onclick={testAll}
            disabled={!!testBusy || testingAll}>
            Tout tester
            {#if testingAll}<l-ring size="10" stroke="1.5" color="currentColor"></l-ring>{/if}
          </button>
        </div>

        <div class="access-add-row">
          <input
            type="text"
            bind:value={testAccessId}
            list="bot-test-ids"
            placeholder="ID utilisateur à tester (config sauvegardée)"
            class="cred-input"
            autocomplete="off"
            inputmode="numeric"
            maxlength="20"
            aria-label="ID utilisateur à tester"
            onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); testAccess(); } }}
          />
          <datalist id="bot-test-ids">
            {#each localIds as id (id)}<option value={id}></option>{/each}
          </datalist>
          <button type="button" class="save-creds-btn" onclick={testAccess}
            disabled={!!testBusy || testingAll || !testAccessId.trim()}>
            <ShieldCheck class="w-3.5 h-3.5" />
            Tester l'accès
          </button>
        </div>
      </div>
    {/if}
  </div>

  <!-- ── Journal ────────────────────────────────────────────────────────────── -->
  <div class="commands-section">
    <button
      class="commands-toggle"
      onclick={() => (showLogs = !showLogs)}
      aria-expanded={showLogs}
      type="button"
    >
      <Activity class="w-3.5 h-3.5" style="color: var(--color-accent)" />
      <span class="commands-toggle-label">Journal{logs.length > 0 ? ` (${logs.length})` : ""}</span>
      {#if showLogs}
        <ChevronDown class="w-3.5 h-3.5 ml-auto" style="color: var(--color-subtext)" />
      {:else}
        <ChevronRight class="w-3.5 h-3.5 ml-auto" style="color: var(--color-subtext)" />
      {/if}
    </button>

    {#if showLogs}
      <div class="log-body" aria-live="polite" aria-label="Journal du bot Discord">
        {#if logs.length === 0}
          <span class="log-empty">Aucun événement pour cette session.</span>
        {:else}
          {#each logs as entry (entry.time + entry.msg)}
            <div class="log-entry log-entry--{entry.type}">
              <span class="log-time">{entry.time}</span>
              <span class="log-msg">{entry.msg}</span>
            </div>
          {/each}
          <div class="log-actions">
            <button onclick={copyLogs} class="log-clear" type="button">
              <Copy class="w-3 h-3" /> Copier
            </button>
            <button onclick={() => (logs = [])} class="log-clear" type="button">Effacer</button>
          </div>
        {/if}
      </div>
    {/if}
  </div>
</section>

<style>
  .content-section {
    padding: 28px 32px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .section-header {
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border);
    margin-bottom: 4px;
  }
  .section-title {
    font-size: var(--fs-lg);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 6px;
  }
  .section-desc {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    line-height: 1.6;
    margin: 0;
  }

  /* ── Status card ─────────────────────────────────────────────────────────── */

  .status-card {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 14px 16px;
    border-radius: var(--radius-sm);
    border: 1px solid color-mix(in srgb, var(--status-color) 25%, var(--color-border));
    background: color-mix(in srgb, var(--status-color) 6%, var(--color-surface));
  }

  .status-icon {
    color: var(--status-color);
    flex-shrink: 0;
    display: flex;
    align-items: center;
  }

  .status-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .status-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--status-color);
  }

  .status-name {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-sm);
    color: var(--color-text);
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .status-error {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-danger);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 280px;
  }

  .uptime-badge {
    display: flex;
    align-items: center;
    gap: 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-success);
    background: color-mix(in srgb, var(--color-success) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-success) 20%, transparent);
    border-radius: 999px;
    padding: 2px 8px;
    flex-shrink: 0;
  }

  .restart-btn {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 5px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--color-border);
    background: var(--color-panel);
    color: var(--color-subtext);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    cursor: pointer;
    flex-shrink: 0;
    transition: color calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1));
  }
  .restart-btn:hover:not(:disabled) {
    color: var(--color-text);
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-panel));
  }
  .restart-btn:disabled { opacity: 0.4; cursor: not-allowed; }

  /* ── Credentials section ─────────────────────────────────────────────────── */

  .creds-section {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }

  .creds-header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    background: var(--color-panel);
    border-bottom: 1px solid var(--color-border);
  }

  .creds-title {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }

  .creds-body {
    background: var(--color-surface);
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .cred-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .cred-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }

  .cred-input-wrap {
    position: relative;
    display: flex;
    align-items: center;
  }

  .cred-input {
    width: 100%;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    color: var(--color-text);
    border-radius: var(--radius-sm);
    padding: 7px 36px 7px 10px;
    outline: none;
    transition: border-color calc(0.12s * var(--motion-scale, 1));
  }
  .cred-input:focus {
    border-color: var(--color-accent);
  }

  .cred-eye {
    position: absolute;
    right: 8px;
    color: var(--color-subtext);
    background: transparent;
    border: none;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    transition: color calc(0.1s * var(--motion-scale, 1));
    padding: 0;
  }
  .cred-eye:hover { color: var(--color-text); }

  /* Input sans bouton œil */
  .cred-field > .cred-input {
    padding: 7px 10px;
  }

  .creds-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--color-border);
  }

  .info-row-inline {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .cred-note {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .save-creds-btn {
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 5px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid color-mix(in srgb, var(--color-accent) 35%, transparent);
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    color: var(--color-accent);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    cursor: pointer;
    flex-shrink: 0;
    transition: background calc(0.12s * var(--motion-scale, 1)), opacity calc(0.12s * var(--motion-scale, 1));
  }
  .save-creds-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-accent) 18%, transparent);
  }
  .save-creds-btn:disabled { opacity: 0.35; cursor: not-allowed; }


  /* ── Accès (whitelist) ───────────────────────────────────────────────────── */

  .access-switch-row {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .access-switch {
    background: transparent;
    border: none;
    padding: 0;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
  }
  .access-switch:disabled { opacity: 0.35; cursor: not-allowed; }
  .access-switch-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .access-note { white-space: normal; }

  .access-add-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .access-error {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-danger);
  }

  .diag-body {
    background: var(--color-surface);
    border-top: 1px solid var(--color-border);
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .diag-note { white-space: normal; line-height: 1.5; }
  .diag-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .cred-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }
  @media (max-width: 640px) { .cred-grid { grid-template-columns: 1fr; } }

  .cred-divider {
    height: 1px;
    background: var(--color-border);
  }

  .access-chips {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .access-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 3px 4px 3px 9px;
    background: var(--color-panel);
    border: 1px solid var(--color-border);
    border-radius: 999px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-accent);
  }
  .access-chip-name {
    color: var(--color-text);
    font-weight: 600;
  }
  .access-chip code { color: var(--color-subtext); }
  .access-chip-x {
    display: inline-flex;
    align-items: center;
    padding: 2px;
    background: transparent;
    border: none;
    border-radius: 999px;
    color: var(--color-subtext);
    cursor: pointer;
  }
  .access-chip-x:hover { color: var(--color-danger); }

  /* ── Info grid ───────────────────────────────────────────────────────────── */

  .info-grid {
    display: flex;
    flex-direction: column;
    gap: 2px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }

  .info-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 14px;
    background: var(--color-surface);
    border-bottom: 1px solid var(--color-border);
  }
  .info-row:last-child { border-bottom: none; }

  .info-icon {
    color: var(--color-subtext);
    flex-shrink: 0;
    display: flex;
    align-items: center;
  }

  .info-content {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .info-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }

  .info-value {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* ── Notice ──────────────────────────────────────────────────────────────── */

  .notice {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    padding: 10px 14px;
    border-radius: var(--radius-sm);
    line-height: 1.5;
  }
  .notice-warn {
    color: var(--color-warning);
    background: color-mix(in srgb, var(--color-warning) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-warning) 25%, transparent);
  }

  /* ── Panneau de contrôle ─────────────────────────────────────────────────── */

  .control-panel {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }

  .control-header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    background: var(--color-panel);
    border-bottom: 1px solid var(--color-border);
  }

  .control-title {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }

  .control-badge {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    padding: 1px 6px;
    border-radius: 999px;
    font-weight: 700;
    letter-spacing: 0.05em;
  }
  .badge-encoding {
    color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 15%, transparent);
  }

  .control-empty {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    padding: 12px 14px 0;
    margin: 0;
    line-height: 1.5;
  }

  /* Barre de progression */
  .progress-block {
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .progress-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .progress-filename {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 1;
  }

  .progress-pos {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    flex-shrink: 0;
  }

  .progress-bar-wrap {
    height: 4px;
    background: color-mix(in srgb, var(--color-accent) 15%, var(--color-border));
    border-radius: 999px;
    overflow: hidden;
  }
  .progress-bar {
    height: 100%;
    background: var(--color-accent);
    border-radius: 999px;
    transition: width calc(0.5s * var(--motion-scale, 1)) ease;
  }

  .progress-stats {
    display: flex;
    gap: 16px;
    flex-wrap: wrap;
  }

  .prog-stat {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .prog-stat-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
  }
  .prog-stat-val {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-text);
    font-weight: 600;
  }

  .paused-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 600;
    color: var(--color-warning);
    background: color-mix(in srgb, var(--color-warning) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-warning) 25%, transparent);
    border-radius: 999px;
    padding: 2px 8px;
    width: fit-content;
  }

  /* Boutons de contrôle */
  .control-btns {
    display: flex;
    gap: 8px;
    padding: 12px 14px;
    background: var(--color-surface);
    flex-wrap: wrap;
  }

  .ctrl-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 6px 12px;
    border-radius: var(--radius-sm);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    cursor: pointer;
    transition: opacity calc(0.1s * var(--motion-scale, 1)), background calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1));
    border: 1px solid transparent;
    position: relative;
  }
  .ctrl-btn:disabled { opacity: 0.35; cursor: not-allowed; }

  .ctrl-btn--secondary {
    background: var(--color-panel);
    border-color: var(--color-border);
    color: var(--color-text);
  }
  .ctrl-btn--secondary:hover:not(:disabled) {
    border-color: var(--color-accent);
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-panel));
  }

  .ctrl-btn--success {
    background: color-mix(in srgb, var(--color-success) 15%, var(--color-panel));
    border-color: color-mix(in srgb, var(--color-success) 35%, transparent);
    color: var(--color-success);
  }
  .ctrl-btn--success:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-success) 22%, var(--color-panel));
  }

  .ctrl-btn--danger {
    background: color-mix(in srgb, var(--color-danger) 12%, var(--color-panel));
    border-color: color-mix(in srgb, var(--color-danger) 30%, transparent);
    color: var(--color-danger);
  }
  .ctrl-btn--danger:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-danger) 20%, var(--color-panel));
  }

  /* ── Référence commandes ─────────────────────────────────────────────────── */

  .commands-section {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }

  .commands-toggle {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    background: var(--color-panel);
    border: none;
    cursor: pointer;
    text-align: left;
    transition: background calc(0.1s * var(--motion-scale, 1));
  }
  .commands-toggle:hover {
    background: color-mix(in srgb, var(--color-accent) 5%, var(--color-panel));
  }

  .commands-toggle-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
  }

  .commands-body {
    background: var(--color-surface);
    border-top: 1px solid var(--color-border);
    padding: 4px 0;
  }

  .cmd-row {
    display: flex;
    align-items: baseline;
    gap: 12px;
    padding: 5px 14px;
  }
  .cmd-row:hover {
    background: color-mix(in srgb, var(--color-accent) 4%, transparent);
  }

  .cmd-name {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-accent);
    flex-shrink: 0;
    min-width: 80px;
    font-weight: 600;
  }

  .cmd-name-inline {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-accent);
    font-weight: 600;
  }

  .cmd-desc {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    line-height: 1.5;
  }

  .cmd-note {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
    padding: 6px 14px 8px;
    border-top: 1px solid var(--color-border);
    margin-top: 4px;
    line-height: 1.6;
    opacity: 0.7;
  }

  /* ── Journal ─────────────────────────────────────────────────────────────── */

  .log-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
    margin: 4px 10px 0;
  }

  .log-clear {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
    background: transparent;
    border: none;
    cursor: pointer;
    padding: 2px 4px;
    border-radius: 3px;
    transition: color calc(0.1s * var(--motion-scale, 1));
  }
  .log-clear:hover { color: var(--color-text); }

  .log-body {
    background: var(--color-surface);
    padding: 8px 0;
    max-height: 180px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
  }

  .log-empty {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext2, var(--color-subtext));
    padding: 8px 14px;
  }

  .log-entry {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding: 3px 14px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    line-height: 1.5;
  }
  .log-entry:hover { background: color-mix(in srgb, var(--color-accent) 4%, transparent); }

  .log-time {
    color: var(--color-subtext2, var(--color-subtext));
    flex-shrink: 0;
    font-size: var(--fs-2xs);
  }

  .log-msg { color: var(--color-text); }
  .log-entry--error   .log-msg { color: var(--color-danger); }
  .log-entry--success .log-msg { color: var(--color-success); }

  /* ── Bot actions (Stop / Start / Restart) ────────────────────────────────── */

  .bot-actions {
    display: flex;
    gap: 6px;
    flex-shrink: 0;
  }

  .restart-btn--danger {
    background: color-mix(in srgb, var(--color-danger) 12%, var(--color-panel));
    border-color: color-mix(in srgb, var(--color-danger) 30%, transparent) !important;
    color: var(--color-danger) !important;
  }
  .restart-btn--danger:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-danger) 20%, var(--color-panel));
  }

  .restart-btn--start {
    background: color-mix(in srgb, var(--color-success) 12%, var(--color-panel));
    border-color: color-mix(in srgb, var(--color-success) 30%, transparent) !important;
    color: var(--color-success) !important;
  }
  .restart-btn--start:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-success) 22%, var(--color-panel));
  }

  /* Badge "Arrêté" affiché dans status-label */
  .stopped-badge {
    display: inline-flex;
    align-items: center;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    font-weight: 700;
    color: var(--color-subtext);
    background: color-mix(in srgb, var(--color-subtext) 12%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-subtext) 22%, transparent);
    border-radius: 999px;
    padding: 1px 7px;
    margin-left: 8px;
    vertical-align: middle;
  }

  /* Compteur de reconnexions */
  .reconnect-count {
    display: flex;
    align-items: center;
    gap: 4px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext);
    margin-top: 2px;
  }
</style>