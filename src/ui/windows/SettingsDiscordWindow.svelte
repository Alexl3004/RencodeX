<!-- SettingsDiscordWindow.svelte — Paramètres › Bot Discord : bande d'état du bot en tête (et contrôle de l'encodage en
     cours), chiffres clés, bande des quatre étapes dans l'ordre (token, salons, accès, messages) avec l'étape choisie en
     pleine largeur dessous, puis bande des outils (commandes, vérification, calendrier des
     sorties sur le PC relié, journal). Une barre en bas enregistre toute la page ; la garde
     « modifications non enregistrées » est posée sur CETTE fenêtre, à la fermeture. -->
<script lang="ts">
  import { onMount, onDestroy, untrack } from "svelte";
  import { ask } from "@tauri-apps/plugin-dialog";
  import { Button, SettingPage, SettingStats } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  import WindowBody from "./WindowBody.svelte";
  import BotStatusCard from "#components/setting/bot/BotStatusCard.svelte";
  import BotControlPanel from "#components/setting/bot/BotControlPanel.svelte";
  import BotStrip, { type StripItem } from "#components/setting/bot/BotStrip.svelte";
  import BotTokenStep from "#components/setting/bot/BotTokenStep.svelte";
  import BotChannelsStep from "#components/setting/bot/BotChannelsStep.svelte";
  import BotAccessStep from "#components/setting/bot/BotAccessStep.svelte";
  import BotMessagesStep from "#components/setting/bot/BotMessagesStep.svelte";
  import BotCommandsRef from "#components/setting/bot/BotCommandsRef.svelte";
  import BotDiagnostic from "#components/setting/bot/BotDiagnostic.svelte";
  import BotCalendar from "#components/setting/bot/BotCalendar.svelte";
  import { CalendarControl, calendarSummary } from "#components/setting/bot/calendarControl.svelte";
  import BotLog from "#components/setting/bot/BotLog.svelte";
  import { getBotConnection } from "#components/setting/bot/botConnection.svelte";
  import { createBotConfigForm } from "#components/setting/bot/botConfigForm.svelte";
  import { createBotDiagnostic } from "#components/setting/bot/botDiagnosticStore.svelte";
  import { createBotLog } from "#components/setting/bot/botLogStore.svelte";
  import { BOT_COMMANDS, canRestartAfterSave } from "#components/setting/bot/botModel";
  import {
    accessStep, channelsStep, logSummary, messagesStep, missingToStart, stepFor, tokenStep, type StepId,
  } from "#components/setting/bot/botSteps";
  import { DISCORD_NOTIF_IDS, discordNotifKey, type DiscordNotifId } from "#lib/stores/app/discordMenuModel";
  import { navMemory } from "#lib/stores/app/nav.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { canLeaveBot as botMayLeave } from "#lib/stores/app/botGuard";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";

  type DiscordSubTab = "bot" | "notifs";

  // Vue demandée à l'ouverture (`windows.open({ id, sub })`, déjà validée par le modèle), sinon la dernière utilisée.
  const requested = windows.current?.id === "settings-discord" ? windows.current.sub : undefined;
  const discordSubTab = (requested ?? navMemory.settingsDiscord) as DiscordSubTab;
  $effect(() => { navMemory.settingsDiscord = discordSubTab; });
  // Déclare la vue affichée au store : `open({ sub })` (palette, recherche locale) ne remonte la fenêtre que si la vue demandée diffère.
  $effect(() => { windows.reportSub(discordSubTab); });

  // ── Bot : formulaire (identifiants, accès), journal, tests, connexion ──────
  // La connexion est UNIQUE pour l'application : cette page s'y attache le temps de son ouverture pour lui fournir les
  // valeurs saisies.
  const log = createBotLog();
  const conn = getBotConnection();
  const applyConfig = (token: string, cmd: string, logCh: string, enabled: boolean, stopped: boolean) => {
    cfg.form.discord_bot_token = token;
    cfg.form.discord_cmd_channel_id = cmd;
    cfg.form.discord_log_channel_id = logCh;
    cfg.form.discord_enabled = enabled;
    cfg.form.discord_bot_stopped = stopped;
    void cfg.refreshEffective();
  };
  const form = createBotConfigForm(
    () => ({
      discordEnabled: cfg.form.discord_enabled,
      discordBotToken: cfg.form.discord_bot_token,
      discordCmdChannelId: cfg.form.discord_cmd_channel_id,
      discordLogChannelId: cfg.form.discord_log_channel_id,
      discordBotStopped: cfg.form.discord_bot_stopped,
      allowedUserIds: cfg.form.allowed_user_ids ?? [],
      restrictAccess: cfg.form.restrict_access,
    }),
    log,
    () => conn.botStopped,
    (token, cmd, logCh, ids, restrict) => {
      applyConfig(token, cmd, logCh, cfg.form.discord_enabled, conn.botStopped);
      cfg.form.allowed_user_ids = ids;
      cfg.form.restrict_access = restrict;
    },
  );
  const detach = conn.attach({
    creds: () => ({ token: form.token, cmd: form.cmd, log: form.logCh }),
    enabled: () => cfg.form.discord_enabled,
    persistedStopped: () => cfg.form.discord_bot_stopped,
    onConfigChange: applyConfig,
  });
  const diag = createBotDiagnostic(form, log);
  const calendar = new CalendarControl();

  // ── Étapes ─────────────────────────────────────────────────────────────────
  const env = $derived(cfg.envSource);
  const envToken = $derived(env.token && !form.token), envCmd = $derived(env.cmd && !form.cmd), envLog = $derived(env.log && !form.logCh);
  const notif = $derived(Object.fromEntries(DISCORD_NOTIF_IDS.map((id) => [id, !!cfg.form[discordNotifKey(id) as keyof typeof cfg.form]])) as Record<DiscordNotifId, boolean>);
  const steps = $derived({
    token: tokenStep({ token: form.token, env: envToken, dirty: form.tokenDirty, status: conn.status, botName: conn.botName, tested: diag.results.token }),
    channels: channelsStep(
      { id: form.cmd, env: envCmd, name: form.channelName(form.cmd), tested: diag.results.cmd },
      { id: form.logCh, env: envLog, name: form.channelName(form.logCh), tested: diag.results.log },
    ),
    access: accessStep(form.restrict, form.ids, form.userNames),
    messages: messagesStep({
      on: notif, hasChannel: !!form.logCh.trim() || envLog,
      onError: cfg.form.discord_mention_on_error, onSummary: cfg.form.discord_mention_on_summary,
      hasTarget: !!cfg.form.discord_mention_user_id.trim() || !!cfg.form.discord_mention_role_id.trim(),
    }),
  });
  const missing = $derived(missingToStart(form.token || (envToken ? "env" : ""), form.cmd || (envCmd ? "env" : "")));

  let loaded = $state(false);
  // Une étape est toujours affichée ; les outils se referment.
  const TOOLS: StepId[] = ["commands", "check", "calendar", "log"];
  let openStep = $state<StepId | null>(null);
  let openTool = $state<StepId | null>(null);
  const stepItems = $derived<StripItem[]>([
    { id: "token", title: "Connecter le bot", info: steps.token },
    { id: "channels", title: "Choisir les salons", info: steps.channels },
    { id: "access", title: "Choisir qui peut le piloter", info: steps.access },
    { id: "messages", title: "Choisir ses messages", info: steps.messages },
  ]);
  const toolItems = $derived<StripItem[]>([
    { id: "commands", title: "Commandes à taper dans Discord", info: { done: false, text: `${BOT_COMMANDS.length} commandes, de /status à /help` } },
    { id: "check", title: "Vérifier toute la configuration", info: { done: false, text: "Token, salons et panneau en un clic" } },
    ...(calendar.linked ? [{ id: "calendar" as const, title: "Calendrier des sorties", info: { done: false, ...calendarSummary(calendar) } }] : []),
    { id: "log", title: "Journal du bot", info: { done: false, text: logSummary(log.entries) } },
  ]);
  // Réglage choisi dans la palette ou la recherche : ouvre l'étape qui le contient, avant que l'espace n'y défile.
  $effect(() => {
    const p = windows.pendingAnchor;
    if (p?.id !== "settings-discord") return;
    const id = stepFor(windows.current?.sub, p.anchor);
    if (id) untrack(() => { if (TOOLS.includes(id)) openTool = id; else openStep = id; });
  });

  // ── Enregistrement ─────────────────────────────────────────────────────────
  // Les messages et mentions vivent dans `cfg.form` ; les identifiants et l'accès dans `form`. Une seule barre pour les deux.
  const OWN = new Set(["discord_bot_token", "discord_cmd_channel_id", "discord_log_channel_id", "discord_enabled", "discord_bot_stopped"]);
  const snapshotOf = () => JSON.stringify(Object.fromEntries(Object.entries(cfg.form).filter(([k]) => k.startsWith("discord_") && !OWN.has(k))));
  let savedSnapshot = $state<string | null>(null);
  const messagesDirty = $derived(savedSnapshot !== null && snapshotOf() !== savedSnapshot);
  const markSaved = () => { savedSnapshot = snapshotOf(); };
  const dirty = $derived(form.dirty || messagesDirty);
  const saving = $derived(form.saving || cfg.saving);
  // Le bot relit l'accès et les messages tout seul : seuls le token et les salons demandent un redémarrage.
  const live = $derived(canRestartAfterSave(conn.status));
  const canRestart = $derived(form.credsDirty && live && (!!form.token || envToken));
  const saveNote = $derived(
    form.saveError ? `Non enregistré : ${form.saveError}`
    : canRestart ? "Modifications non enregistrées. Le bot doit redémarrer pour les utiliser."
    : loaded && dirty ? "Modifications non enregistrées"
    : "Tout est enregistré",
  );

  async function save(restart: boolean) {
    if (form.dirty && !(await form.save())) return;
    if (messagesDirty) {
      await cfg.save();
      if (messagesDirty) return; // échec : le message d'erreur est déjà affiché
    }
    if (restart) await conn.restart();
  }

  function restoreMessages() {
    if (savedSnapshot !== null && messagesDirty) Object.assign(cfg.form, JSON.parse(savedSnapshot));
  }
  function discard() {
    form.reset();
    diag.forget();
    restoreMessages();
  }

  /** true = on peut fermer la fenêtre (rien à perdre, ou confirmé). */
  const canLeaveBot = (): Promise<boolean> =>
    botMayLeave({ dirty, tab: "discord", sub: "bot" }, () =>
      ask("Des modifications du bot Discord ne sont pas enregistrées. Quitter quand même ?", {
        title: "Modifications non enregistrées",
        kind: "warning",
        okLabel: "Quitter",
        cancelLabel: "Rester",
      }),
    );
  function onBeforeUnload(e: BeforeUnloadEvent) {
    if (dirty) { e.preventDefault(); e.returnValue = ""; }
  }

  // ── Chiffres clés ──────────────────────────────────────────────────────────
  const stats = $derived.by((): StatItem[] => {
    const st = conn.status;
    const state: StatItem = !conn.enabled ? { label: "Bot", value: "Désactivé", detail: "Pas de connexion", tone: "off" }
      : st === "connected" ? { label: "Bot", value: "Connecté", detail: conn.uptimeStr || undefined, tone: "ok" }
      : st === "connecting" ? { label: "Bot", value: "Connexion…", tone: "busy" }
      : st === "error" ? { label: "Bot", value: "Erreur", detail: "Pas de connexion", tone: "error" }
      : { label: "Bot", value: "Arrêté", detail: "Pas de connexion", tone: "off" };
    const on = DISCORD_NOTIF_IDS.filter((id) => notif[id]).length;
    const limited = form.restrict && form.ids.length > 0, n = form.ids.length, s = n > 1 ? "s" : "";
    return [
      state,
      { label: "Compte", value: conn.botName ?? "—", detail: "Nom du bot sur Discord", tone: conn.botName ? "ok" : "off" },
      { label: "Notifications", value: `${on} / ${DISCORD_NOTIF_IDS.length}`, detail: "Messages activés", tone: on ? "ok" : "off" },
      { label: "Accès", value: limited ? "Restreint" : "Ouvert", detail: limited ? `${n} personne${s} autorisée${s}` : "Tout le salon peut piloter", tone: limited ? "ok" : "warn" },
    ];
  });

  onMount(() => {
    windows.registerGuard("settings-discord", canLeaveBot);
    void conn.init();
    void calendar.init();
    void cfg.load().then(() => {
      markSaved();
      loaded = true;
      // Première étape encore à régler ; tout est réglé : les messages, ce qu'on ajuste le plus.
      openStep ??= stepFor(requested, undefined)
        ?? (!cfg.form.discord_bot_token && !cfg.envSource.token ? "token" : !cfg.form.discord_cmd_channel_id && !cfg.envSource.cmd ? "channels" : "messages");
    });
    window.addEventListener("rencodex:config-saved", markSaved);
    // `canLeaveBot` est passée à `unregisterGuard` : ne retire que la garde de CETTE instance.
    return () => {
      window.removeEventListener("rencodex:config-saved", markSaved);
      windows.unregisterGuard("settings-discord", canLeaveBot);
    };
  });
  // Page quittée sans enregistrer : `cfg.form` est partagé, les messages modifiés ne doivent pas partir avec un autre enregistrement.
  onDestroy(() => { detach(); restoreMessages(); });
</script>

<svelte:window onbeforeunload={onBeforeUnload} />

<!-- Toujours affichée, boutons inactifs quand il n'y a rien à enregistrer : modifier un réglage ne déplace rien. -->
{#snippet saveFooter()}
  <div class="save">
    <span class={["save-note", form.saveError && "save-note--error"]} role="status" title={saveNote}>{saveNote}</span>
    <Button variant="ghost" onclick={discard} disabled={!loaded || !dirty || saving}>Annuler</Button>
    {#if live}<Button variant="secondary" onclick={() => void save(true)} busy={conn.restarting} disabled={!canRestart || saving}>Enregistrer et redémarrer</Button>{/if}
    <Button variant="primary" onclick={() => void save(false)} busy={saving} disabled={!loaded || !dirty}>Enregistrer</Button>
  </div>
{/snippet}

<WindowBody dense steady footer={saveFooter}>
  {#snippet header()}
    <BotStatusCard {conn} {missing} />
    {#if conn.encoding}<BotControlPanel {conn} />{/if}
  {/snippet}
  <SettingPage title="Bot Discord" heading description="Suivre et piloter les lots depuis un salon Discord.">
    <SettingStats items={stats} label="État du bot Discord" />
    <BotStrip steps label="Étapes" items={stepItems} value={openStep} onpick={(id) => (openStep = id)}>
      {#if openStep === "token"}<BotTokenStep {form} {diag} env={envToken} />
      {:else if openStep === "channels"}<BotChannelsStep {form} {diag} {envToken} {envCmd} {envLog} />
      {:else if openStep === "access"}<BotAccessStep {form} {diag} />
      {:else}<BotMessagesStep {form} />{/if}
    </BotStrip>
    <BotStrip label="Outils" items={toolItems} value={openTool} onpick={(id) => (openTool = openTool === id ? null : id)}>
      {#if openTool === "commands"}<BotCommandsRef />
      {:else if openTool === "check"}<BotDiagnostic {diag} ready={(!!form.token.trim() || envToken) && !!form.cmd.trim()} />
      {:else if openTool === "calendar"}<BotCalendar {calendar} />
      {:else}<BotLog {log} />{/if}
    </BotStrip>
  </SettingPage>
</WindowBody>

<style>
  .save { flex: 1 1 0; min-width: 0; display: flex; align-items: center; gap: var(--sp-4); }
  .save-note { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-subtext); }
  .save-note--error { color: var(--color-danger); }
</style>
