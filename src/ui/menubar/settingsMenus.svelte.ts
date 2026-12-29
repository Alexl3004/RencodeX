// settingsMenus.svelte.ts — état et actions des sous-menus Paramètres ▸ Apparence, Notifications, Détection, OpenSubtitles, FFmpeg, Bot Discord, Sauvegardes de la barre de menus
// (MenuBar.svelte). Le contenu des sous-menus vient de modèles purs (*MenuModel.ts) ; ici, leur lecture en direct et les
// actions des entrées. Instancié une fois par la barre de menus ; `ctx.close` referme le menu.

import { invoke } from "@tauri-apps/api/core";
import { encoder } from "#lib/stores/encoder.svelte";
import { windows } from "#lib/stores/app/windows.svelte";
import { buildBackupsMenu, buildDisplayMenu, buildNotificationsMenu, type BackupsLoad, type NotificationToggleId } from "#lib/stores/app/settingsMenuModel";
import { appearance } from "#lib/stores/appearance/appearance.svelte";
import { theme } from "#lib/stores/appearance/theme.svelte";
import { inspector } from "#lib/stores/app/inspector.store.svelte";
import { buildDiscordMenu, discordNotifKey, DISCORD_NOTIF_IDS, DISCORD_NOTIF_LABELS, type DiscordNotifId, type DiscordTestResult } from "#lib/stores/app/discordMenuModel";
import { getBotConnection } from "#components/setting/bot/botConnection.svelte";
import { patchConfig } from "#components/setting/bot/botConfigForm.svelte";
import { exportConfig, importConfigFromFile, transfer } from "#lib/actions/configTransfer.svelte";
import { createBackup, listBackups, type BackupInfo } from "#lib/stores/prefs/backup";
import { detectionSettings as detection } from "#lib/stores/prefs/detectionSettings.svelte";
import { detectionHistory } from "#lib/stores/prefs/detectionHistory.svelte";
import { reportMarkdown } from "#lib/inspector/detectionReport";
import { buildDetectionMenu } from "#lib/stores/app/detectionMenuModel";
import { openSubtitlesSettings as openSubtitles } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
import { buildOpenSubtitlesMenu } from "#lib/stores/app/opensubtitlesMenuModel";
import { buildFfmpegMenu } from "#lib/stores/app/ffmpegMenuModel";
import { ffmpegSetup } from "#lib/stores/app/ffmpegSetup.svelte";
import type { MenuBarCtx } from "./menuBarCtx";

export class SettingsMenus {
  constructor(private readonly ctx: MenuBarCtx) {}

  // Paramètres › Sauvegardes ▸ : liste relue à chaque ouverture du menu Paramètres (la valeur à droite de l'entrée en dépend).
  backupList = $state<BackupInfo[]>([]);
  backupLoad = $state<BackupsLoad>("loading");
  backupCreating = $state(false);
  menuNow = $state(Date.now());
  backupsMenu = $derived(buildBackupsMenu(this.backupLoad, this.backupList, this.menuNow, this.backupCreating, transfer.busy));

  // Paramètres › Notifications ▸ : bascules directes des réglages existants (le menu reste ouvert pour en cocher plusieurs).
  notificationsMenu = $derived(
    buildNotificationsMenu({
      startRecapAuto: encoder.startRecapAuto,
      batchRunAuto: encoder.batchRunAuto,
      batchSummaryAuto: encoder.batchSummaryAuto,
      autoOpenInfos: inspector.autoOpenInfos,
      nativeBatch: encoder.nativeNotifyBatch,
      nativeFile: encoder.nativeNotifyFile,
      hevc: appearance.codecAlert.hevc,
      av1: appearance.codecAlert.av1,
      row: appearance.codecAlert.row,
    }),
  );

  toggleNotification = (id: NotificationToggleId, next: boolean) => {
    if (id === "startRecap") encoder.setStartRecapAuto(next);
    else if (id === "batchRun") encoder.setBatchRunAuto(next);
    else if (id === "batchSummary") encoder.setBatchSummaryAuto(next);
    else if (id === "autoOpenInfos") inspector.setAutoOpenInfos(next);
    else if (id === "nativeBatch") encoder.setNativeNotifyBatch(next);
    else if (id === "nativeFile") encoder.setNativeNotifyFile(next);
    else appearance.setCodecAlert({ [id]: next });
  };

  // Paramètres › Apparence ▸ (thème, accent Windows, tailles, densité, lignes, arrondi) et Paramètres › Animations ▸
  // (niveau, vitesse) — mêmes setters que les pages Apparence et Animations, actifs même pendant un encodage. Un choix ne ferme pas le menu (on compare en direct).
  displayMenu = $derived(
    buildDisplayMenu({
      themes: appearance.allThemes,
      current: { bg: theme.backgroundColor, accent: theme.accent, dark: theme.dark },
      density: appearance.density,
      uiScale: appearance.uiScale,
      fontScale: appearance.fontScale,
      listLines: appearance.listLines,
      radius: appearance.radius,
      motionLevel: appearance.motion.level,
      motionSpeed: appearance.motion.speed,
      systemAccent: appearance.systemAccent,
    }),
  );

  // Paramètres › FFmpeg ▸ : état, relecture et recherche de mise à jour sans ouvrir la fenêtre (relu à l'ouverture du menu).
  ffmpegMenu = $derived(
    buildFfmpegMenu({
      detection: ffmpegSetup.detection,
      update: ffmpegSetup.update,
      updateChecking: ffmpegSetup.updateChecking,
      updateError: ffmpegSetup.updateError,
      busy: ffmpegSetup.busy,
    }),
  );

  pickTheme = (id: string) => {
    const t = appearance.allThemes.find((x) => x.id === id);
    if (t) appearance.applyTheme(t);
  };

  // Paramètres › Détection ▸ : réglages TMDB, cache, historique et rapport (état lu dans `detectionSettings`, jamais la clé).
  detectionMenu = $derived(
    buildDetectionMenu({
      config: detection.config,
      loaded: detection.loaded,
      saving: detection.saving,
      testing: detection.testing,
      clearing: detection.clearing,
      testResult: detection.testResult,
      stats: detection.stats,
      history: detectionHistory.entries,
      fileCount: encoder.files.length,
      keyDraft: detection.keyDraft,
    }),
  );

  copyDetectionReport = async () => {
    if (this.detectionMenu.report.disabled) return;
    try {
      await navigator.clipboard.writeText(reportMarkdown(encoder.files, detection.active));
      encoder.log(`Rapport de détection copié (${encoder.files.length} fichier${encoder.files.length > 1 ? "s" : ""})`, "success");
    } catch (e) {
      encoder.log(`Copie du rapport de détection impossible : ${e}`, "warn");
    }
  };

  // Paramètres › OpenSubtitles ▸ : activation, identifiants (présence seulement, jamais la clé ni le mot de passe), quota et langues.
  // Valeurs ENREGISTRÉES ; `typed` ne signale que la présence d'une saisie non enregistrée dans la fenêtre (pour pouvoir tester).
  openSubtitlesMenu = $derived(
    buildOpenSubtitlesMenu({
      enabled: openSubtitles.enabled,
      hasApiKey: openSubtitles.hasApiKey,
      username: openSubtitles.username,
      hasPassword: openSubtitles.hasPassword,
      languages: openSubtitles.languages,
      loaded: openSubtitles.loaded,
      saving: openSubtitles.saving,
      testing: openSubtitles.testing,
      quotaLoading: openSubtitles.quotaLoading,
      testResult: openSubtitles.testResult,
      quota: openSubtitles.quota,
      quotaError: openSubtitles.quotaError,
      typed: {
        apiKey: openSubtitles.draft.apiKey.trim() !== "",
        username: openSubtitles.draft.username.trim() !== "",
        password: openSubtitles.draft.password !== "",
      },
      now: this.menuNow,
    }),
  );

  // Paramètres › Bot Discord ▸ : état de la connexion unique du bot (suivie dès le démarrage, fenêtre fermée) et actions rapides.
  readonly bot = getBotConnection();
  // Types de notification activés (configuration ENREGISTRÉE, relue à chaque ouverture du menu Paramètres) et dernier test de connexion.
  discordNotif = $state<Record<DiscordNotifId, boolean>>({ start: true, file_done: true, progress: false, summary: true, error: true });
  discordTesting = $state(false);
  discordTestResult = $state<DiscordTestResult | null>(null);
  discordMenu = $derived(
    buildDiscordMenu({
      status: this.bot.status, botName: this.bot.botName, uptime: this.bot.uptimeStr, botStopped: this.bot.botStopped,
      starting: this.bot.starting, stopping: this.bot.stopping, restarting: this.bot.restarting,
      enabled: this.bot.enabled, hasToken: this.bot.hasToken, canStart: this.bot.canStart,
      notify: this.discordNotif,
      windowOpen: windows.isOpen("settings-discord"),
      lastEvent: this.bot.lastEvent ? { msg: this.bot.lastEvent.msg, at: this.bot.lastEvent.at } : null,
      now: this.menuNow,
      lastError: this.bot.lastError,
      testing: this.discordTesting,
      testResult: this.discordTestResult,
    }),
  );
  /** Point d'alerte sur « Paramètres » : bot en erreur alors que Discord est activé. */
  discordAlert = $derived(this.discordMenu.titleAlert);

  /** Lance une action du bot (le menu reste ouvert pour voir l'état changer) ; ignorée si l'entrée est inactive. */
  runBot = (action: "start" | "stop" | "restart") => {
    if (this.discordMenu[action].disabled) return;
    void this.bot[action]();
  };

  /** Relit les types de notification activés dans la configuration enregistrée. */
  refreshDiscordNotif = async () => {
    try {
      const c = await invoke<Record<string, unknown>>("load_config");
      this.discordNotif = Object.fromEntries(DISCORD_NOTIF_IDS.map((id) => [id, !!c[discordNotifKey(id)]])) as Record<DiscordNotifId, boolean>;
    } catch { /* hors Tauri / config illisible : on garde les valeurs affichées */ }
  };

  /**
   * Active / désactive un type de notification : écrit tout de suite dans la configuration (le menu reste ouvert pour en
   * basculer plusieurs). Ignoré fenêtre Bot Discord ouverte : son formulaire non enregistré réécrirait la valeur.
   * S'applique au prochain lot lancé ; la valeur affichée revient en arrière si l'écriture échoue.
   */
  toggleDiscordNotif = async (id: DiscordNotifId, next: boolean) => {
    if (windows.isOpen("settings-discord")) return;
    const previous = this.discordNotif[id];
    this.discordNotif = { ...this.discordNotif, [id]: next };
    try {
      await patchConfig({ [discordNotifKey(id)]: next });
      encoder.log(`Notification Discord « ${DISCORD_NOTIF_LABELS[id]} » ${next ? "activée" : "désactivée"} (prochain lot).`, "info");
    } catch (e) {
      this.discordNotif = { ...this.discordNotif, [id]: previous };
      encoder.log(`Notification Discord : écriture impossible — ${e}`, "error");
    }
  };

  /**
   * « Tester la connexion » : le token enregistré est-il accepté par Discord ? Puis, si un salon des messages est renseigné,
   * un message de test y est envoyé. Le résultat s'affiche dans le sous-menu et le détail va au journal.
   */
  testDiscord = async () => {
    if (this.discordMenu.test.disabled) return;
    this.discordTesting = true;
    this.discordTestResult = null;
    try {
      const c = await invoke<Record<string, unknown>>("load_config");
      const token = String(c.discord_bot_token ?? "");
      const logCh = String(c.discord_log_channel_id ?? "").trim();
      const t = await invoke<DiscordTestResult>("test_discord_token", { token });
      if (!t.ok) {
        this.discordTestResult = t;
        encoder.log(`Test Discord : ${t.message}`, "error");
      } else if (!logCh) {
        this.discordTestResult = { ok: true, message: "Token valide — aucun salon des messages à tester" };
        encoder.log(`Test Discord : ${t.message}`, "success");
      } else {
        const ch = await invoke<DiscordTestResult>("test_discord_channel", { token, channelId: logCh, label: "logs" });
        this.discordTestResult = ch.ok ? { ok: true, message: "Connexion OK — message de test envoyé dans le salon des messages" } : ch;
        encoder.log(`Test Discord : ${t.message} · ${ch.message}`, ch.ok ? "success" : "error");
      }
    } catch (e) {
      this.discordTestResult = { ok: false, message: `Test impossible : ${e}` };
      encoder.log(`Test Discord impossible : ${e}`, "error");
    } finally {
      this.discordTesting = false;
    }
  };

  refreshBackups = async () => {
    try {
      this.backupList = await listBackups();
      this.backupLoad = "ready";
    } catch {
      this.backupLoad = "error";
    }
    this.menuNow = Date.now();
  };

  /** « Sauvegarder maintenant » : sans fenêtre, le menu reste ouvert ; le retour est une ligne de journal (`createBackup`). */
  backupNow = async () => {
    if (this.backupCreating) return;
    this.backupCreating = true;
    try {
      await createBackup("manual"); // ne lève jamais : succès et échec sont journalisés
    } finally {
      this.backupCreating = false;
    }
    await this.refreshBackups();
  };

  /** « Exporter… » / « Importer… » : dialogues natifs, sans fenêtre ; le menu se ferme (le dialogue prend le focus), le retour va au journal. */
  runTransfer = (action: "export" | "export-paths" | "import") => {
    const entry = action === "export" ? this.backupsMenu.exportConfig : action === "export-paths" ? this.backupsMenu.exportWithPaths : this.backupsMenu.importConfig;
    if (entry.disabled) return;
    this.ctx.close(false);
    if (action === "import") void importConfigFromFile().then(() => this.refreshBackups());
    else void exportConfig({ withPaths: action === "export-paths" });
  };
}
