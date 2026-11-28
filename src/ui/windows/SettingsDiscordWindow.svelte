<!-- SettingsDiscordWindow.svelte — Paramètres › Bot Discord : bande d'état du bot en tête (connexion, durée,
     Arrêter / Redémarrer, contrôle de l'encodage en cours), puis trois sections : Connexion (identifiants, accès),
     Notifications (types, mentions), Outils (diagnostic, journal, commandes). La sous-vue demandée (`WindowRequest.sub`, NAV_ALLOWED.settingsDiscord) reste suivie
     par la navigation. Garde « modifications du bot non sauvegardées » : enregistrée sur CETTE fenêtre, à la fermeture. -->
<script lang="ts">
  import { onMount } from "svelte";
  import { ask } from "@tauri-apps/plugin-dialog";
  import { SettingGrid, SettingPage, SettingSection, SettingStats } from "#components/base";
  import type { StatItem } from "#components/base/SettingStats.svelte";
  import WindowBody from "./WindowBody.svelte";
  import SaveBar from "./SaveBar.svelte";
  import BotTab from "#components/setting/BotTab.svelte";
  import DiscordTab from "#components/setting/DiscordTab.svelte";
  import BotStatusCard from "#components/setting/bot/BotStatusCard.svelte";
  import BotControlPanel from "#components/setting/bot/BotControlPanel.svelte";
  import { getBotConnection } from "#components/setting/bot/botConnection.svelte";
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

  // Connexion unique du bot (voir botConnection) : lue par la bande d'état ; BotTab s'y attache pour la piloter.
  const botConn = getBotConnection();

  // Direction B : chiffres clés en tête de page.
  const NOTIF_KEYS = ["discord_notify_start", "discord_notify_file_done", "discord_notify_progress", "discord_notify_summary", "discord_notify_error"] as const;
  const stats = $derived.by((): StatItem[] => {
    const st = botConn.status;
    const state: StatItem = !botConn.enabled ? { label: "Bot", value: "Désactivé", tone: "off" }
      : st === "connected" ? { label: "Bot", value: "Connecté", detail: botConn.uptimeStr || undefined, tone: "ok" }
      : st === "connecting" ? { label: "Bot", value: "Connexion…", tone: "busy" }
      : st === "error" ? { label: "Bot", value: "Erreur", tone: "error" }
      : { label: "Bot", value: "Hors ligne", tone: "off" };
    const on = NOTIF_KEYS.filter((k) => cfg.form[k]).length;
    const ids = cfg.form.allowed_user_ids?.length ?? 0;
    return [
      state,
      { label: "Compte", value: botConn.botName ?? "—", detail: "Nom du bot sur Discord", tone: botConn.botName ? "ok" : "off" },
      { label: "Notifications", value: `${on} / ${NOTIF_KEYS.length}`, detail: "Activées dans le salon de logs", tone: on ? "ok" : "off" },
      { label: "Accès", value: cfg.form.restrict_access ? "Restreint" : "Ouvert", detail: cfg.form.restrict_access ? `${ids} utilisateur${ids > 1 ? "s" : ""} autorisé${ids > 1 ? "s" : ""}` : "Tout le salon peut piloter", tone: cfg.form.restrict_access ? "ok" : "warn" },
    ];
  });

  // « Sauvegarder » (notifications, mentions) n'apparaît qu'avec des modifications en attente. Les identifiants et
  // l'accès ont leur propre enregistrement dans la section Connexion : ils ne comptent pas ici.
  const OWN_SAVE = new Set(["discord_bot_token", "discord_cmd_channel_id", "discord_log_channel_id", "discord_enabled",
    "discord_bot_stopped", "allowed_user_ids", "restrict_access"]);
  const snapshotOf = () => JSON.stringify(Object.entries(cfg.form).filter(([k]) => k.startsWith("discord_") && !OWN_SAVE.has(k)));
  let savedSnapshot = $state<string | null>(null);
  const pending = $derived(savedSnapshot !== null && snapshotOf() !== savedSnapshot);
  const markSaved = () => { savedSnapshot = snapshotOf(); };

  onMount(() => {
    windows.registerGuard("settings-discord", canLeaveBot);
    void cfg.load().then(markSaved);
    window.addEventListener("rencodex:config-saved", markSaved);
    // `canLeaveBot` est passée à `unregisterGuard` : ne retire que la garde de CETTE instance.
    return () => {
      window.removeEventListener("rencodex:config-saved", markSaved);
      windows.unregisterGuard("settings-discord", canLeaveBot);
    };
  });
</script>

<!-- Pied « Sauvegarder » : seulement avec des modifications en attente (sinon pas de pied du tout). -->
{#snippet saveFooter()}
  <span class="save-note">Modifications des notifications non sauvegardées</span><SaveBar />
{/snippet}

<WindowBody dense fit footer={pending ? saveFooter : undefined}>
  {#snippet header()}
    <BotStatusCard conn={botConn} token={cfg.form.discord_bot_token} cmdChannel={cfg.form.discord_cmd_channel_id} />
    {#if botConn.encoding}<BotControlPanel conn={botConn} />{/if}
  {/snippet}
  <SettingPage title="Bot Discord" nav heading description="Suivre et piloter les lots depuis un salon Discord.">
    <SettingStats items={stats} label="État du bot Discord" />
    <SettingGrid>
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
      >
        {#snippet between()}
          <SettingSection title="Notifications">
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
          </SettingSection>
        {/snippet}
      </BotTab>
    </SettingGrid>
  </SettingPage>
</WindowBody>

<style>
  .save-note { margin-right: auto; font-size: var(--fs-sm); color: var(--color-subtext); }
</style>
