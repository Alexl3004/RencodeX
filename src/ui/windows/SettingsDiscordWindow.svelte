<!-- SettingsDiscordWindow.svelte — Paramètres › Discord : UNE section, sans coquille de navigation.

     ⚠️ Seule exception « sous-navigation » : Discord garde ses deux vues (Connexion / Notifications). Ce n'est ni une
     barre latérale ni un remplacement de fenêtre : c'est le contrat du lot 1/3 (`WindowRequest.sub`, NAV_ALLOWED.settingsDiscord)
     et la garde « modifications du bot non sauvegardées ». Le test windowsComponents l'autorise nommément, et elle seule.
     Garde de fermeture : enregistrée sur CETTE fenêtre uniquement (avant : sur toutes les fenêtres Paramètres). -->
<script lang="ts">
  import { onMount } from "svelte";
  import { ask } from "@tauri-apps/plugin-dialog";
  import { Wifi, Bell } from "@lucide/svelte";
  import WindowBody from "./WindowBody.svelte";
  import WindowSearch from "./WindowSearch.svelte";
  import SaveBar from "./SaveBar.svelte";
  import BotTab from "$components/setting/BotTab.svelte";
  import DiscordTab from "$components/setting/DiscordTab.svelte";
  import { navMemory } from "$lib/stores/app/nav.svelte";
  import { windows } from "$lib/stores/app/windows.svelte";
  import { canLeaveBot as botMayLeave, switchGuarded } from "$lib/stores/app/botGuard";
  import { settingsConfig as cfg } from "$lib/stores/app/settingsConfig.svelte";

  type DiscordSubTab = "bot" | "notifs";
  const DISCORD_SUBTABS: { id: DiscordSubTab; label: string; icon: any }[] = [
    { id: "bot", label: "Connexion", icon: Wifi },
    { id: "notifs", label: "Notifications", icon: Bell },
  ];

  // Sous-onglet demandé à l'ouverture (`windows.open({ id, sub })`, déjà validé par le modèle), sinon le dernier utilisé.
  const requested = windows.current?.id === "settings-discord" ? windows.current.sub : undefined;
  let discordSubTab = $state<DiscordSubTab>((requested ?? navMemory.settingsDiscord) as DiscordSubTab);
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
  // BotTab se démonte quand on change de vue ; ses champs seraient perdus.
  let botDirty = $state(false);

  /** true = on peut quitter la vue Connexion (rien à perdre, ou confirmé). Même garde pour le changement de vue ET pour la fermeture de la fenêtre. */
  const canLeaveBot = (): Promise<boolean> =>
    botMayLeave({ dirty: botDirty, tab: "discord", sub: discordSubTab }, () =>
      ask("Des modifications du bot Discord ne sont pas sauvegardées. Quitter quand même ?", {
        title: "Modifications non sauvegardées",
        kind: "warning",
        okLabel: "Quitter",
        cancelLabel: "Rester",
      }),
    );

  async function selectDiscordSub(id: DiscordSubTab) {
    discordSubTab = await switchGuarded(discordSubTab, id, canLeaveBot);
  }

  onMount(() => {
    windows.registerGuard("settings-discord", canLeaveBot);
    void cfg.load();
    // `canLeaveBot` est passée à `unregisterGuard` : ne retire que la garde de CETTE instance.
    return () => windows.unregisterGuard("settings-discord", canLeaveBot);
  });
</script>

<WindowBody>
  {#snippet header()}
    <WindowSearch windowId="settings-discord" />
    <nav class="discord-subnav" aria-label="Vues Discord">
      {#each DISCORD_SUBTABS as sub}
        <button
          type="button"
          class="discord-subtab {discordSubTab === sub.id ? 'discord-subtab--active' : ''}"
          onclick={() => selectDiscordSub(sub.id)}
        >
          <sub.icon class="w-3 h-3" />
          {sub.label}
        </button>
      {/each}
    </nav>
  {/snippet}

  {#if discordSubTab === "bot"}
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
  {:else}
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
  {/if}

  {#snippet footer()}<SaveBar />{/snippet}
</WindowBody>

<style>
  .discord-subnav {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 12px 32px 0;
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
  }
  .discord-subtab {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 6px 14px;
    border: none;
    border-bottom: 2px solid transparent;
    background: transparent;
    color: var(--color-subtext);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    cursor: pointer;
    margin-bottom: -1px;
    transition: color calc(0.12s * var(--motion-scale, 1)), border-color calc(0.12s * var(--motion-scale, 1));
  }
  .discord-subtab:hover {
    color: var(--color-text);
  }
  .discord-subtab--active {
    color: var(--color-accent);
    border-bottom-color: var(--color-accent);
  }
</style>
