<!-- SettingsDiscordWindow.svelte — Paramètres › Bot Discord : page « desktop » en deux colonnes (Connexion ·
     Notifications), sans onglets. La sous-vue demandée (`WindowRequest.sub`, NAV_ALLOWED.settingsDiscord) reste suivie
     par la navigation. Garde « modifications du bot non sauvegardées » : enregistrée sur CETTE fenêtre, à la fermeture. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { ask } from "@tauri-apps/plugin-dialog";
  import { SettingColumn, SettingPage } from "#components/base";
  import WindowBody from "./WindowBody.svelte";
  import SaveBar from "./SaveBar.svelte";
  import BotTab from "#components/setting/BotTab.svelte";
  import DiscordTab from "#components/setting/DiscordTab.svelte";
  import { navMemory } from "#lib/stores/app/nav.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { canLeaveBot as botMayLeave } from "#lib/stores/app/botGuard";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";

  type DiscordSubTab = "bot" | "notifs";

  // Sous-onglet demandé à l'ouverture (`windows.open({ id, sub })`, déjà validé par le modèle), sinon le dernier utilisé.
  const requested = windows.current?.id === "settings-discord" ? windows.current.sub : undefined;
  const discordSubTab = (requested ?? navMemory.settingsDiscord) as DiscordSubTab;
  $effect(() => { navMemory.settingsDiscord = discordSubTab; });
  // Déclare la vue affichée au store : `open({ sub })` (palette, recherche locale) ne remonte la fenêtre que si la vue demandée diffère.
  $effect(() => { windows.reportSub(discordSubTab); });

  let textareaRefs = $state<Record<string, HTMLTextAreaElement>>({});

  function insertVariable(notifType: string, variable: string) {
    const current = cfg.form.discord_custom_notes[notifType] ?? "";
    const el = textareaRefs[notifType];

    if (!el) {
      cfg.form.discord_custom_notes[notifType] = current + variable;
      cfg.form.discord_custom_notes = { ...cfg.form.discord_custom_notes };
      return;
    }

    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    cfg.form.discord_custom_notes[notifType] = current.slice(0, start) + variable + current.slice(end);
    cfg.form.discord_custom_notes = { ...cfg.form.discord_custom_notes };

    const cursorPos = start + variable.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(cursorPos, cursorPos);
    });
  }

  // ── Garde-fou : modifications du bot non sauvegardées ───────────────────────
  // Connexion (BotTab) est toujours affichée : la garde protège la fermeture de la fenêtre.
  let botDirty = $state(false);

  /** true = on peut fermer la fenêtre (rien à perdre, ou confirmé). `sub: "bot"` : la vue Connexion est toujours visible. */
  const canLeaveBot = (): Promise<boolean> =>
    botMayLeave({ dirty: botDirty, tab: "discord", sub: "bot" }, () =>
      ask("Des modifications du bot Discord ne sont pas sauvegardées. Quitter quand même ?", {
        title: "Modifications non sauvegardées",
        kind: "warning",
        okLabel: "Quitter",
        cancelLabel: "Rester",
      }),
    );

  onMount(() => {
    windows.registerGuard("settings-discord", canLeaveBot);
    void cfg.load();
    // `canLeaveBot` est passée à `unregisterGuard` : ne retire que la garde de CETTE instance.
    return () => windows.unregisterGuard("settings-discord", canLeaveBot);
  });
</script>

<!-- Page à navigation : connexion, identifiants, accès, commandes, diagnostic, journal, notifications, mentions. -->
<WindowBody dense fit>
  <SettingPage title="Bot Discord" nav>
    <SettingColumn>
      <BotTab
        discordEnabled={cfg.form.discord_enabled}
        discordBotToken={cfg.form.discord_bot_token}
        discordCmdChannelId={cfg.form.discord_cmd_channel_id}
        discordLogChannelId={cfg.form.discord_log_channel_id}
        discordBotStopped={cfg.form.discord_bot_stopped}
        allowedUserIds={cfg.form.allowed_user_ids}
        restrictAccess={cfg.form.restrict_access}
        envToken={cfg.envSource.token}
        envCmd={cfg.envSource.cmd}
        envLog={cfg.envSource.log}
        onDirtyChange={(d) => (botDirty = d)}
        onAccessChange={(ids, restrict) => {
          cfg.form.allowed_user_ids = ids;
          cfg.form.restrict_access = restrict;
        }}
        onConfigChange={(token, cmdChannelId, logChannelId, enabled, botStopped) => {
          cfg.form.discord_bot_token = token;
          cfg.form.discord_cmd_channel_id = cmdChannelId;
          cfg.form.discord_log_channel_id = logChannelId;
          cfg.form.discord_enabled = enabled;
          cfg.form.discord_bot_stopped = botStopped;
          void cfg.refreshEffective();
        }}
      />
    </SettingColumn>
    <SettingColumn>
      <DiscordTab
        bind:form={cfg.form}
        effective={cfg.effective}
        catalog={cfg.catalog}
        testing={cfg.testing}
        testResult={cfg.testResult}
        testMessage={cfg.testMessage}
        onTestDiscord={cfg.testDiscord}
        onToggleField={cfg.toggleField}
        onToggleAllFields={cfg.toggleAllFields}
        onInsertVariable={insertVariable}
        bind:textareaRefs
      />
    </SettingColumn>
  </SettingPage>

  {#snippet footer()}<SaveBar />{/snippet}
</WindowBody>


