<!-- SettingsDiscordWindow.svelte — Paramètres › Bot Discord : état du bot en tête (et contrôle de l'encodage en cours), puis
     cinq onglets : vue d'ensemble, encodage, calendrier (PC relié seulement), connexion et accès, journal. Les panneaux occupent toute la
     fenêtre. Une barre en bas enregistre toute la page ; la garde « modifications non enregistrées » est posée sur CETTE
     fenêtre, à la fermeture. -->
<script lang="ts">
  import { onMount, onDestroy, untrack } from "svelte";
  import { ask } from "@tauri-apps/plugin-dialog";
  import { invoke } from "@tauri-apps/api/core";
  import { Button } from "#components/base";
  import ServiceGrid from "#components/setting/service/ServiceGrid.svelte";
  import ServicePage from "#components/setting/service/ServicePage.svelte";
  import ServiceSave from "#components/setting/service/ServiceSave.svelte";
  import BotHeader from "#components/setting/bot/BotHeader.svelte";
  import BotControlPanel from "#components/setting/bot/BotControlPanel.svelte";
  import BotOverview from "#components/setting/bot/BotOverview.svelte";
  import BotEncoding from "#components/setting/bot/BotEncoding.svelte";
  import BotCalendar from "#components/setting/bot/BotCalendar.svelte";
  import BotConnect from "#components/setting/bot/BotConnect.svelte";
  import BotDiagnosticView from "#components/setting/bot/BotDiagnostic.svelte";
  import BotAccess from "#components/setting/bot/BotAccess.svelte";
  import BotLog from "#components/setting/bot/BotLog.svelte";
  import { CalendarControl } from "#components/setting/bot/calendarControl.svelte";
  import { getBotConnection } from "#components/setting/bot/botConnection.svelte";
  import { createBotConfigForm } from "#components/setting/bot/botConfigForm.svelte";
  import { createBotDiagnostic } from "#components/setting/bot/botDiagnosticStore.svelte";
  import { createBotLog } from "#components/setting/bot/botLogStore.svelte";
  import { canRestartAfterSave } from "#components/setting/bot/botModel";
  import { mergeHistory, type SentMessage } from "#components/setting/bot/botHistory";
  import { isSnowflake, missingToStart } from "#components/setting/bot/botHelpers";
  import { DISCORD_TABS } from "#lib/ui/windowTabs";
  import type { DiscordSubTab } from "#lib/stores/prefs/settingsIndex";
  import { navMemory } from "#lib/stores/app/nav.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { canLeaveBot as botMayLeave } from "#lib/stores/app/botGuard";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";

  // Vue demandée à l'ouverture (`windows.open({ id, sub })`, déjà validée par le modèle), sinon la dernière utilisée.
  const requested = windows.current?.id === "settings-discord" ? windows.current.sub : undefined;
  let tab = $state((requested ?? navMemory.settingsDiscord) as DiscordSubTab);
  $effect(() => { navMemory.settingsDiscord = tab; });
  // Déclare la vue affichée au store : `open({ sub })` (palette, recherche locale) ne remonte la fenêtre que si la vue demandée diffère.
  $effect(() => { windows.reportSub(tab); });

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

  const env = $derived(cfg.envSource);
  const envToken = $derived(env.token && !form.token), envCmd = $derived(env.cmd && !form.cmd), envLog = $derived(env.log && !form.logCh);
  const missing = $derived(missingToStart(form.token || (envToken ? "env" : ""), form.cmd || (envCmd ? "env" : "")));
  let loaded = $state(false);

  // Le calendrier n'existe que sur le PC relié : ailleurs, son onglet n'est pas proposé.
  const tabs = $derived(DISCORD_TABS.filter((t) => t.id !== "calendar" || calendar.linked));
  const shownTab = $derived(tab === "calendar" && !calendar.linked ? "overview" : tab);

  $effect(() => {
    const id = cfg.form.discord_mention_user_id.trim();
    if (loaded) calendar.mentionUser = isSnowflake(id) ? id : "";
  });

  // ── Derniers messages envoyés ──────────────────────────────────────────────
  let sent = $state.raw<SentMessage[]>([]);
  const history = $derived(mergeHistory(sent, calendar.state?.history));
  // Relu quand un lot avance ou se termine, et toutes les 15 s (`conn.now`) tant que la page est ouverte.
  $effect(() => {
    void conn.now; void conn.encoding;
    void invoke<SentMessage[]>("get_discord_history").then((list) => { sent = list; }).catch(() => {});
  });
  // Noms des salons du calendrier et de l'historique, après une courte pause de frappe.
  const others = $derived([...new Set([calendar.draft?.channel ?? "", ...history.slice(0, 6).map((m) => m.channel)])].filter(isSnowflake).join());
  $effect(() => {
    const ids = others.split(",").filter(Boolean);
    const t = setTimeout(() => untrack(() => void form.lookupChannels(ids)), 400);
    return () => clearTimeout(t);
  });

  // ── Enregistrement ─────────────────────────────────────────────────────────
  // Les messages et mentions vivent dans `cfg.form` ; les identifiants et l'accès dans `form`. Une seule barre pour les deux.
  const OWN = new Set(["discord_bot_token", "discord_cmd_channel_id", "discord_log_channel_id", "discord_enabled", "discord_bot_stopped"]);
  const snapshotOf = () => JSON.stringify(Object.fromEntries(Object.entries(cfg.form).filter(([k]) => k.startsWith("discord_") && !OWN.has(k))));
  let savedSnapshot = $state<string | null>(null);
  const messagesDirty = $derived(savedSnapshot !== null && snapshotOf() !== savedSnapshot);
  const markSaved = () => { savedSnapshot = snapshotOf(); };
  const dirty = $derived(form.dirty || messagesDirty || calendar.dirty);
  const saving = $derived(form.saving || cfg.saving || calendar.busy === "save");
  // Le bot relit l'accès et les messages tout seul : seuls le token et les salons demandent un redémarrage.
  const live = $derived(canRestartAfterSave(conn.status));
  const canRestart = $derived(form.credsDirty && live && (!!form.token || envToken));
  const saveNote = $derived(
    form.saveError ? `Non enregistré : ${form.saveError}`
    : calendar.dirty && calendar.failure ? `Calendrier non enregistré : ${calendar.failure}`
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
    if (calendar.dirty) await calendar.save();
  }

  function restoreMessages() {
    if (savedSnapshot !== null && messagesDirty) Object.assign(cfg.form, JSON.parse(savedSnapshot));
  }
  function discard() {
    form.reset();
    diag.forget();
    restoreMessages();
    calendar.discard();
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

  onMount(() => {
    windows.registerGuard("settings-discord", canLeaveBot);
    void conn.init();
    void calendar.init();
    void cfg.load().then(() => {
      markSaved();
      loaded = true;
      // Rien n'est encore réglé : le token d'abord.
      if (!requested && !cfg.form.discord_bot_token && !cfg.envSource.token) tab = "settings";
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

<ServicePage label="Bot Discord" {tabs} tab={shownTab} ontab={(id) => (tab = id)} idPrefix="bot">
  {#snippet header()}
    <BotHeader {conn} {missing} last={history[0]} calendarOn={!!calendar.state && !calendar.state.paused} onfixtoken={() => (tab = "settings")} />
    {#if conn.encoding}<BotControlPanel {conn} />{/if}
  {/snippet}
  {#if shownTab === "overview"}<BotOverview {conn} {form} {calendar} {history} onopen={(id) => (tab = id)} />
  {:else if shownTab === "encoding"}<BotEncoding {form} {diag} {envToken} {envLog} />
  {:else if shownTab === "calendar"}<BotCalendar {calendar} {form} botName={conn.botName ?? "RenCodeX"} now={conn.now} />
  {:else if shownTab === "journal"}<BotLog {log} />
  {:else}
    <ServiceGrid cols="third">
      <BotConnect {form} {diag} env={envToken} {envCmd} shared={!!calendar.state?.sameBot} />
      <BotDiagnosticView {diag} ready={(!!form.token.trim() || envToken) && (!!form.cmd.trim() || envCmd)} />
      <BotAccess {form} {diag} />
    </ServiceGrid>
  {/if}
  {#snippet footer()}
    <ServiceSave note={saveNote} failed={!!form.saveError || (calendar.dirty && !!calendar.failure)} {dirty} busy={saving} locked={!loaded} ondiscard={discard} onsave={() => void save(false)}>
      {#snippet extra()}
        <Button variant="secondary" onclick={() => void save(true)} busy={conn.restarting} disabled={!canRestart || saving}
          title="Utile après un changement de token ou de salon">Enregistrer et redémarrer</Button>
      {/snippet}
    </ServiceSave>
  {/snippet}
</ServicePage>
