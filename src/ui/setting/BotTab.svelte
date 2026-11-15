<script lang="ts">
  import { onMount, onDestroy } from "svelte";
  import "./bot/bot.css";
  import { createBotLog } from "./bot/botLogStore.svelte";
  import { createBotConfigForm } from "./bot/botConfigForm.svelte";
  import { getBotConnection } from "./bot/botConnection.svelte";
  import { createBotDiagnostic } from "./bot/botDiagnosticStore.svelte";
  import { canRestartAfterSave } from "./bot/botModel";
  import type { Snippet } from "svelte";
  import BotConfig from "./bot/BotConfig.svelte";
  import BotCommandsRef from "./bot/BotCommandsRef.svelte";
  import BotDiagnostic from "./bot/BotDiagnostic.svelte";
  import BotLog from "./bot/BotLog.svelte";
  import { SettingSection } from "#components/base";

  type Props = {
    discordEnabled: boolean;
    discordBotToken: string;
    discordCmdChannelId: string;
    discordLogChannelId: string;
    discordBotStopped: boolean;
    /** IDs Discord autorisés (chaînes : un snowflake dépasse 2^53). */
    allowedUserIds?: string[];
    restrictAccess?: boolean;
    /** Valeur fournie par une variable d'environnement (champ vide dans l'UI). */
    envToken?: boolean;
    envCmd?: boolean;
    envLog?: boolean;
    onConfigChange?: (token: string, cmdChannelId: string, logChannelId: string, enabled: boolean, botStopped: boolean) => void;
    onAccessChange?: (ids: string[], restrict: boolean) => void;
    /** Signale à Settings s'il reste des modifications non sauvegardées (pour confirmer avant de quitter l'onglet). */
    onDirtyChange?: (dirty: boolean) => void;
    /** Section rendue entre Connexion et Outils (Notifications, fournie par la fenêtre) : ordre de la navigation. */
    between?: Snippet;
  };

  let {
    discordEnabled, discordBotToken, discordCmdChannelId, discordLogChannelId, discordBotStopped,
    allowedUserIds = [], restrictAccess = false,
    envToken = false, envCmd = false, envLog = false,
    onConfigChange, onAccessChange, onDirtyChange, between,
  }: Props = $props();

  // Les sous-composants partagent ces trois objets : journal, formulaire de configuration
  // (champs locaux synchronisés avec les props) et connexion au bot (état + événements Tauri). La connexion est
  // UNIQUE pour l'application (initialisée au démarrage, aussi lue par le menu Paramètres › Bot Discord) : cette
  // fenêtre s'y attache le temps de son ouverture pour lui fournir les valeurs saisies.
  const log = createBotLog();

  const form = createBotConfigForm(
    () => ({
      discordEnabled, discordBotToken, discordCmdChannelId, discordLogChannelId, discordBotStopped,
      allowedUserIds, restrictAccess,
    }),
    log,
    () => conn.botStopped,
    (token, cmd, logCh, ids, restrict) => {
      onConfigChange?.(token, cmd, logCh, discordEnabled, conn.botStopped);
      onAccessChange?.(ids, restrict);
    },
  );

  const conn = getBotConnection();
  const detach = conn.attach({
    creds: () => ({ token: form.token, cmd: form.cmd, log: form.logCh }),
    enabled: () => discordEnabled,
    persistedStopped: () => discordBotStopped,
    onConfigChange: (...a) => onConfigChange?.(...a),
  });

  const diag = createBotDiagnostic(form, log);


  async function saveAndRestart() {
    if (await form.save()) await conn.restart();
  }

  // Settings en est informé : il demande confirmation avant de quitter l'onglet.
  $effect(() => { onDirtyChange?.(form.dirty); });

  // Fermeture de la fenêtre avec des modifications en attente.
  function onBeforeUnload(e: BeforeUnloadEvent) {
    if (form.dirty) { e.preventDefault(); e.returnValue = ""; }
  }

  onMount(() => { void conn.init(); });
  onDestroy(() => { detach(); onDirtyChange?.(false); });
</script>

<svelte:window onbeforeunload={onBeforeUnload} />

<!-- L'état du bot (bande en tête) est affiché par la fenêtre ; ici, les sections de la navigation. -->
<section class="bot-tab">
  <SettingSection title="Connexion">
    <BotConfig {form} {diag} {envToken} {envCmd} {envLog} canRestart={canRestartAfterSave(conn.status)} onSaveRestart={saveAndRestart} />
  </SettingSection>
  {@render between?.()}
  <SettingSection title="Outils">
    <BotDiagnostic {diag} />
    <BotLog {log} />
    <BotCommandsRef />
  </SettingSection>
</section>

<style>
  /* Sans boîte propre : ses blocs se rangent directement dans la colonne de la fenêtre (page en colonnes). */
  .bot-tab { display: contents; }
</style>
