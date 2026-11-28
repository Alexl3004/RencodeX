<!--
  MenuBar.svelte — barre de menus RÉDUITE (direction « Studio », lot 5b) : Encodage · Paramètres, dans la barre de titre.
  La navigation passe par le rail et les espaces de travail ; la barre ne garde que des RÉGLAGES RAPIDES (#lib/stores/app/
  quickMenus) : Encodage › Presets ▸, Attribution automatique ▸, Dossier de sortie ▸ ; Paramètres › Apparence ▸,
  Notifications ▸, Bibliothèque ▸, Détection ▸, OpenSubtitles ▸, FFmpeg ▸, Bot Discord ▸, Sauvegardes ▸. Les actions de
  l'ancien menu Fichier sont dans la barre de la file (« Ajouter ▾ », « ⋯ ») et la palette. La description ci-dessous
  reste valable pour les sous-menus gardés (les autres restent dans le code, sans déclencheur dans la barre).
  Rôle face au rail (choix produit, à conserver) : les menus donnent un accès DIRECT à une section ou à un réglage, le rail
  ramène à un espace. Le titre du menu de l'espace affiché porte un trait d'accent (`aria-current`), son infobulle donne le
  raccourci de l'espace, et l'entrée de la section affichée porte le liseré `current` de <MenuItem>.

  Chaque entrée porte le `WindowId` d'UNE section (une fenêtre = une section, voir windowsModel.ts) et l'ouvre via
  windows.open ; « Visite guidée » (`help-tour`) lance la visite, aussi via windows.open. Les menus sont des <Menu>
  du design system ; ce composant ajoute le comportement d'une barre de menus Windows :
    - un menu ouvert : le survol d'un autre titre bascule dessus, ← / → aussi ;
    - ↓ sur un titre ouvre son menu ; ← / → déplacent le focus entre titres (menus fermés) ;
    - Échap / clic en dehors referme et rend le focus au titre.
  Encodage › « Presets ▸ » : sous-menu latéral du <Menu> (flip à gauche si la place manque, largeur auto) listant les presets
  (coche sur l'actif, icône, binding de Ctrl+P sur l'entrée active), puis « Créer un preset… », « Importer un preset… » (fichier de
  preset seul, avec aperçu des conflits de nom avant d'écrire) et « Bibliothèque des presets… » (où chaque preset s'exporte et se modifie). « Attribution automatique ▸ » est un sous-menu de PREMIER niveau,
  juste après « Presets ▸ » : 2 radios (Un seul préréglage / Selon des règles) calqués sur `encoder.assignMode`, + « Configurer les règles… ».
  Sous-menus « en ligne » (Paramètres › « Sauvegardes ▸ » / « Notifications ▸ » / « Affichage ▸ » / « Détection ▸ » / « Bot Discord ▸ », Aide › « À propos ▸ ») : l'entrée qui les porte devient leur déclencheur, à sa place ;
  chacun porte de vraies actions rapides (sauvegarder maintenant, exporter / importer la configuration, activer un type de notification Discord,
  tester la connexion du bot, rechercher une mise à jour) et se termine par l'ouverture de la fenêtre complète.
  Encodage › « Règles audio ▸ » / « Vérification ▸ » : mêmes sous-menus en ligne, faits de bascules (cases, radios) sur les réglages de leur
  fenêtre (contenu : encodingMenuModel.ts) ; les choix ne ferment pas le menu, la dernière ligne ouvre la fenêtre complète.
  Nommage › « Modèle ▸ » / « Format ▸ » / « Team ▸ » / « Aperçu ▸ » : mêmes sous-menus en ligne (contenu : namingMenuModel.ts) ; les choix
  (case à cocher, radios) ne ferment pas le menu, « Copier » et « Régénérer » le ferment ; « Team ▸ » mémorise les dernières teams (recentTeams).
  Fichier › « Dossier de sortie ▸ » : sous-menu en ligne (dossiers prédéfinis, Parcourir…, dossier par défaut, politique « Si le fichier existe », enregistrer / retirer le dossier actuel) ; sa dernière ligne ouvre « Dossiers et chemins ».
  Leur contenu vient de modèles purs (settingsMenuModel.ts, helpMenuModel.ts) ; une action en cours n'est pas `disabled` (le focus quitterait le
  menu et le clavier serait perdu) mais `aria-disabled`, et sa fonction ignore le clic.
  Le fond du <Menu> couvre la barre : le survol est donc détecté par position (pointermove), pas par les boutons.
-->
<script lang="ts">
  import { tick } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { CircleCheck, Download, Folder, HardDrive, Layers, ListVideo, Pause, Play, Plus, SlidersHorizontal, Volume1 } from "@lucide/svelte";
  import { Button, Menu, MenuItem, MenuSeparator } from "#components/base";
  import { encoder } from "#lib/stores/encoder.svelte";
  import { open as openDialog } from "@tauri-apps/plugin-dialog";
  import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";
  import type { OutputExistsPolicy } from "#lib/stores/types";
  import { menuRequest } from "#lib/stores/app/menuRequest.svelte";
  import { presetIconByKey } from "#lib/stores/encoding/presetIcons";
  import { shortcutLabel, withShortcut, type ShortcutId } from "#lib/stores/prefs/shortcuts.store.svelte";
  import { spaceOf, type SpaceId } from "#lib/stores/app/spacesModel";
  import { shortcutForWindow } from "#lib/stores/prefs/shortcutsModel";
  import { AUTO_ASSIGN_LABEL, AUTO_ASSIGN_VALUE, buildAutoAssignMenu, buildPresetMenuItems, presetsEntryValue, type AssignMode } from "#lib/stores/app/presetsMenuModel";
  import { openPresetCreator, openPresetsSection } from "#lib/stores/app/presetsCreate";
  import { requestNewPreset } from "#lib/stores/app/presetsEditor.svelte";
  import { windows } from "#lib/stores/app/windows.svelte";
  import { about } from "#lib/stores/app/about.svelte";
  import { buildAboutMenu } from "#lib/stores/app/helpMenuModel";
  import { checkedLabel } from "#lib/stores/app/radioMenuModel";
  import { buildBackupsMenu, buildDisplayMenu, buildNotificationsMenu, type BackupsLoad, type NotificationToggleId } from "#lib/stores/app/settingsMenuModel";
  import { appearance } from "#lib/stores/appearance/appearance.svelte";
  import { THEME_MODES, theme, type ThemeMode } from "#lib/stores/appearance/theme.svelte";
  import type { Density, FontScale, ListLines } from "#lib/stores/appearance/appearanceModel";
  import type { MotionLevel, MotionSpeed } from "#lib/stores/appearance/motionModel";
  import type { CodecAlertRow } from "#lib/stores/appearance/codecAlertPrefsModel";
  import { inspector } from "#lib/stores/app/inspector.store.svelte";
  import { filesStore } from "#lib/stores/files/files.store.svelte";
  import { isNameLocked } from "#lib/stores/files/outputName";
  import { detectMediaKind, isAnimeFile } from "#lib/stores/naming";
  import type { AppFile, CodecFormat, MediaKind, ProviderCase, QualityMetric, ResolutionCase, SeasonEpisodeFormat, SizeGuardMode, SourceAction, TagSeparator, TitleCaseMode, YearFormat } from "#lib/stores/types";
  import { recentTeams } from "#lib/stores/app/recentTeams.svelte";
  import { recentFolders } from "#lib/stores/app/recentFolders.svelte";
  import ClearSessionMenuItem from "./menus/ClearSessionMenuItem.svelte";
  import { buildAudioMenu, buildVerifyMenu, type VerifyToggleId } from "#lib/stores/app/encodingMenuModel";
  import { buildLibraryMenu, type LibraryToggleId } from "#lib/stores/app/libraryMenuModel";
  import { activeLibraryProfile } from "#lib/stores/encoding/libraryProfiles";
  import { profileSwitchBlocked, switchToLibraryProfile } from "#lib/actions/libraryProfiles.svelte";
  import {
    CUSTOM_TEMPLATE_ID, TEMPLATE_PRESETS, buildFormatMenu, buildLangTagsMenu, buildPreviewMenu, buildTeamMenu,
    buildTemplateMenu, matchTemplatePreset, namesToClipboard, templatesToClipboard, type FormatGroupId,
  } from "#lib/stores/app/namingMenuModel";
  import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
  import { cloneMapping } from "#lib/stores/files/langTags";
  import { buildDiscordMenu, discordNotifKey, DISCORD_NOTIF_IDS, DISCORD_NOTIF_LABELS, type DiscordNotifId, type DiscordTestResult } from "#lib/stores/app/discordMenuModel";
  import { getBotConnection } from "#components/setting/bot/botConnection.svelte";
  import { patchConfig } from "#components/setting/bot/botConfigForm.svelte";
  import { exportConfig, importConfigFromFile, transfer } from "#lib/actions/configTransfer.svelte";
  import { importPresetFromFile } from "#lib/actions/presetTransfer.svelte";
  import { createBackup, listBackups, type BackupInfo } from "#lib/stores/prefs/backup";
  import { detectionSettings as detection } from "#lib/stores/prefs/detectionSettings.svelte";
  import { detectionHistory } from "#lib/stores/prefs/detectionHistory.svelte";
  import { reportMarkdown } from "#lib/inspector/detectionReport";
  import { buildDetectionMenu } from "#lib/stores/app/detectionMenuModel";
  import { openSubtitlesSettings as openSubtitles } from "#lib/stores/prefs/opensubtitlesSettings.svelte";
  import { buildOpenSubtitlesMenu } from "#lib/stores/app/opensubtitlesMenuModel";
  import { buildFfmpegMenu } from "#lib/stores/app/ffmpegMenuModel";
  import { ffmpegSetup } from "#lib/stores/app/ffmpegSetup.svelte";
  import { INLINE_SUBMENU_LABELS, PRESETS_SUBMENU_LABEL, submenuEntries, type InlineSubmenuId, type MenuId, type WindowId } from "#lib/stores/app/windowsModel";
  import { BAR_MENUS, quickMenuRows } from "#lib/stores/app/quickMenus";

  let openMenu = $state<{ id: MenuId; x: number; y: number } | null>(null);
  let barEl = $state<HTMLElement | null>(null);
  const isOpen = $derived(openMenu !== null);
  /** Nouvelle version disponible : point sur « Aide » et pastille sur « À propos » (plus de notification). */
  const updateAvailable = $derived(about.status === "available");
  const def = $derived(openMenu ? BAR_MENUS.find((m) => m.id === openMenu!.id) ?? null : null);

  // ── Rôle des menus face au rail : accès DIRECT à une section précise. Le menu de l'espace affiché porte le même
  //    repère que l'icône du rail, la section affichée est marquée dans le menu, et l'infobulle du titre donne le
  //    raccourci de l'espace (le même que celui du rail). ──
  const SPACE_MENU: Record<SpaceId, MenuId> = { presets: "encoding", naming: "renaming", stats: "stats", settings: "settings", help: "help" };
  const MENU_SHORTCUT: Partial<Record<MenuId, ShortcutId>> = {
    encoding: "goto-presets", renaming: "goto-renaming", stats: "goto-stats", settings: "goto-settings", help: "open-help",
  };
  /** Section affichée (fenêtre d'outil en place), `null` sur l'Accueil. */
  const currentWindow = $derived<WindowId | null>(windows.current?.id ?? null);
  /** Menu dont l'espace est affiché. */
  const activeMenu = $derived.by<MenuId | null>(() => {
    const space = spaceOf(currentWindow);
    return space ? SPACE_MENU[space.id] : null;
  });
  const triggerTitle = (id: MenuId, label: string): string | undefined => {
    const sc = MENU_SHORTCUT[id];
    return sc ? withShortcut(label, sc) : undefined;
  };
  /** Sous-menu latéral ouvert (nom de l'entrée parente, `bind:sub` de <Menu>). */
  let sub = $state<string | null>(null);
  /** Sous-sous-menu ouvert (2ᵉ niveau, ex. Notifications › Windows), `bind:sub2` de <Menu>. */
  let sub2 = $state<string | null>(null);
  /** Sous-menu « Presets » : seulement dans le menu qui porte des entrées `parent: "presets"` (Encodage). */
  const presetsSubEntries = $derived(def ? submenuEntries(def, "presets") : []);
  const presetItems = $derived(
    buildPresetMenuItems(encoder.allEncodePresets(), encoder.activePresetId, shortcutLabel("cycle-preset")),
  );

  const autoAssign = $derived(buildAutoAssignMenu(encoder.assignMode));
  /** Valeurs courantes affichées à droite des deux entrées de sous-menu (M3). */
  const presetsValue = $derived(presetsEntryValue(presetItems) ?? undefined);
  const autoAssignValue = $derived(AUTO_ASSIGN_VALUE[encoder.assignMode]);

  /** Lignes génériques du menu ouvert (entrées simples + déclencheurs des sous-menus en ligne), dans l'ordre. */
  const rows = $derived(def ? quickMenuRows(def.id) : []);

  // Aide › À propos ▸ : état en direct de `about` (la vérification peut se terminer menu ouvert).
  const aboutMenu = $derived(
    buildAboutMenu({ version: about.version, status: about.status, latestVersion: about.latestVersion, lastCheckedAt: about.lastCheckedAt }),
  );

  // Paramètres › Sauvegardes ▸ : liste relue à chaque ouverture du menu Paramètres (la valeur à droite de l'entrée en dépend).
  let backupList = $state<BackupInfo[]>([]);
  let backupLoad = $state<BackupsLoad>("loading");
  let backupCreating = $state(false);
  let menuNow = $state(Date.now());
  const backupsMenu = $derived(buildBackupsMenu(backupLoad, backupList, menuNow, backupCreating, transfer.busy));

  // Paramètres › Notifications ▸ : bascules directes des réglages existants (le menu reste ouvert pour en cocher plusieurs).
  const notificationsMenu = $derived(
    buildNotificationsMenu({
      startRecapAuto: encoder.startRecapAuto,
      batchSummaryAuto: encoder.batchSummaryAuto,
      autoOpenInfos: inspector.autoOpenInfos,
      nativeBatch: encoder.nativeNotifyBatch,
      nativeFile: encoder.nativeNotifyFile,
      hevc: appearance.codecAlert.hevc,
      av1: appearance.codecAlert.av1,
      row: appearance.codecAlert.row,
    }),
  );

  function toggleNotification(id: NotificationToggleId, next: boolean) {
    if (id === "startRecap") encoder.setStartRecapAuto(next);
    else if (id === "batchSummary") encoder.setBatchSummaryAuto(next);
    else if (id === "autoOpenInfos") inspector.setAutoOpenInfos(next);
    else if (id === "nativeBatch") encoder.setNativeNotifyBatch(next);
    else if (id === "nativeFile") encoder.setNativeNotifyFile(next);
    else appearance.setCodecAlert({ [id]: next });
  }

  // Paramètres › Apparence ▸ : thème, accent Windows, tailles, densité, lignes, arrondi et animations — mêmes setters que
  // la fenêtre Apparence, actifs même pendant un encodage. Un choix ne ferme pas le menu (on compare en direct).
  const displayMenu = $derived(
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
  const ffmpegMenu = $derived(
    buildFfmpegMenu({
      detection: ffmpegSetup.detection,
      update: ffmpegSetup.update,
      updateChecking: ffmpegSetup.updateChecking,
      updateError: ffmpegSetup.updateError,
      busy: ffmpegSetup.busy,
    }),
  );

  function pickTheme(id: string) {
    const t = appearance.allThemes.find((x) => x.id === id);
    if (t) appearance.applyTheme(t);
  }

  // Paramètres › Détection ▸ : réglages TMDB, cache, historique et rapport (état lu dans `detectionSettings`, jamais la clé).
  const detectionMenu = $derived(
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

  async function copyDetectionReport() {
    if (detectionMenu.report.disabled) return;
    try {
      await navigator.clipboard.writeText(reportMarkdown(encoder.files, detection.active));
      encoder.log(`Rapport de détection copié (${encoder.files.length} fichier${encoder.files.length > 1 ? "s" : ""})`, "success");
    } catch (e) {
      encoder.log(`Copie du rapport de détection impossible : ${e}`, "warn");
    }
  }

  // Paramètres › OpenSubtitles ▸ : activation, identifiants (présence seulement, jamais la clé ni le mot de passe), quota et langues.
  // Valeurs ENREGISTRÉES ; `typed` ne signale que la présence d'une saisie non enregistrée dans la fenêtre (pour pouvoir tester).
  const openSubtitlesMenu = $derived(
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
      now: menuNow,
    }),
  );

  // Paramètres › Bot Discord ▸ : état de la connexion unique du bot (suivie dès le démarrage, fenêtre fermée) et actions rapides.
  const bot = getBotConnection();
  // Types de notification activés (configuration ENREGISTRÉE, relue à chaque ouverture du menu Paramètres) et dernier test de connexion.
  let discordNotif = $state<Record<DiscordNotifId, boolean>>({ start: true, file_done: true, progress: false, summary: true, error: true });
  let discordTesting = $state(false);
  let discordTestResult = $state<DiscordTestResult | null>(null);
  const discordMenu = $derived(
    buildDiscordMenu({
      status: bot.status, botName: bot.botName, uptime: bot.uptimeStr, botStopped: bot.botStopped,
      starting: bot.starting, stopping: bot.stopping, restarting: bot.restarting,
      enabled: bot.enabled, hasToken: bot.hasToken, canStart: bot.canStart,
      notify: discordNotif,
      windowOpen: windows.isOpen("settings-discord"),
      lastEvent: bot.lastEvent ? { msg: bot.lastEvent.msg, at: bot.lastEvent.at } : null,
      now: menuNow,
      lastError: bot.lastError,
      testing: discordTesting,
      testResult: discordTestResult,
    }),
  );
  /** Point d'alerte sur « Paramètres » : bot en erreur alors que Discord est activé. */
  const discordAlert = $derived(discordMenu.titleAlert);

  /** Lance une action du bot (le menu reste ouvert pour voir l'état changer) ; ignorée si l'entrée est inactive. */
  function runBot(action: "start" | "stop" | "restart") {
    if (discordMenu[action].disabled) return;
    void bot[action]();
  }

  /** Relit les types de notification activés dans la configuration enregistrée. */
  async function refreshDiscordNotif() {
    try {
      const c = await invoke<Record<string, unknown>>("load_config");
      discordNotif = Object.fromEntries(DISCORD_NOTIF_IDS.map((id) => [id, !!c[discordNotifKey(id)]])) as Record<DiscordNotifId, boolean>;
    } catch { /* hors Tauri / config illisible : on garde les valeurs affichées */ }
  }

  /**
   * Active / désactive un type de notification : écrit tout de suite dans la configuration (le menu reste ouvert pour en
   * basculer plusieurs). Ignoré fenêtre Bot Discord ouverte : son formulaire non enregistré réécrirait la valeur.
   * S'applique au prochain lot lancé ; la valeur affichée revient en arrière si l'écriture échoue.
   */
  async function toggleDiscordNotif(id: DiscordNotifId, next: boolean) {
    if (windows.isOpen("settings-discord")) return;
    const previous = discordNotif[id];
    discordNotif = { ...discordNotif, [id]: next };
    try {
      await patchConfig({ [discordNotifKey(id)]: next });
      encoder.log(`Notification Discord « ${DISCORD_NOTIF_LABELS[id]} » ${next ? "activée" : "désactivée"} (prochain lot).`, "info");
    } catch (e) {
      discordNotif = { ...discordNotif, [id]: previous };
      encoder.log(`Notification Discord : écriture impossible — ${e}`, "error");
    }
  }

  /**
   * « Tester la connexion » : le token enregistré est-il accepté par Discord ? Puis, si un salon de logs est renseigné,
   * un message de test y est envoyé. Le résultat s'affiche dans le sous-menu et le détail va au journal.
   */
  async function testDiscord() {
    if (discordMenu.test.disabled) return;
    discordTesting = true;
    discordTestResult = null;
    try {
      const c = await invoke<Record<string, unknown>>("load_config");
      const token = String(c.discord_bot_token ?? "");
      const logCh = String(c.discord_log_channel_id ?? "").trim();
      const t = await invoke<DiscordTestResult>("test_discord_token", { token });
      if (!t.ok) {
        discordTestResult = t;
        encoder.log(`Test Discord : ${t.message}`, "error");
      } else if (!logCh) {
        discordTestResult = { ok: true, message: "Token valide — aucun salon de logs à tester" };
        encoder.log(`Test Discord : ${t.message}`, "success");
      } else {
        const ch = await invoke<DiscordTestResult>("test_discord_channel", { token, channelId: logCh, label: "logs" });
        discordTestResult = ch.ok ? { ok: true, message: "Connexion OK — message de test envoyé dans les logs" } : ch;
        encoder.log(`Test Discord : ${t.message} · ${ch.message}`, ch.ok ? "success" : "error");
      }
    } catch (e) {
      discordTestResult = { ok: false, message: `Test impossible : ${e}` };
      encoder.log(`Test Discord impossible : ${e}`, "error");
    } finally {
      discordTesting = false;
    }
  }

  // Encodage › Règles audio ▸ : préréglage audio et débit (les règles par codec restent dans la fenêtre).
  const audioMenu = $derived(
    buildAudioMenu({ presets: encoder.allAudioPresets(), rules: encoder.audioCodecRules, bitrate: encoder.audioBitrate }),
  );

  /** Radio « Profil » : applique les règles du préréglage (le menu reste ouvert) ; ignoré s'il est déjà actif (évite de passer en « Personnalisé » pour rien). */
  function pickAudioPreset(id: string) {
    if (audioMenu.presets.find((r) => r.id === id)?.checked) return;
    encoder.applyAudioPreset(id);
  }

  /** Radio « Débit » : sans codec réencodé le débit n'a aucun effet (entrée `aria-disabled`) ; valeur déjà active ignorée. */
  function pickBitrate(id: string) {
    const v = Number(id);
    if (audioMenu.bitrateDisabled || !Number.isFinite(v) || v === encoder.audioBitrate) return;
    encoder.setAudioBitrate(v);
  }

  // Encodage › Vérification ▸ : mêmes réglages et mêmes valeurs que la fenêtre Vérification.
  const verifyMenu = $derived(
    buildVerifyMenu({
      enabled: encoder.verifyEnabled,
      audioCheck: encoder.audioCheckEnabled,
      quality: encoder.qualityMetric,
      sizeGuard: encoder.sizeGuardMode,
      sourceAction: encoder.sourceAction,
      sourceMoveDir: encoder.sourceMoveDir,
    }),
  );

  function toggleVerify(id: VerifyToggleId, next: boolean) {
    if (id === "verifyEnabled") encoder.setVerifyEnabled(next);
    else encoder.setAudioCheckEnabled(next);
  }
  function pickQuality(id: QualityMetric) {
    if (id !== encoder.qualityMetric) encoder.setQualityMetric(id);
  }
  function pickSizeGuard(id: SizeGuardMode) {
    if (id !== encoder.sizeGuardMode) encoder.setSizeGuardMode(id);
  }
  /** Sans vérification la source n'est jamais touchée : le réglage est figé (entrée `aria-disabled`), comme dans la fenêtre. */
  function pickSourceAction(id: SourceAction) {
    if (verifyMenu.sourceDisabled || id === encoder.sourceAction) return;
    encoder.setSourceAction(id);
  }

  // Nommage › Modèle ▸ / Format ▸ / Team ▸ / Aperçu ▸ : réglages existants, lus en direct.
  /** Fichiers ciblés par l'inspecteur (sélection ∪ fichier focalisé), dans l'ordre de la file. */
  const targetFiles = $derived.by((): AppFile[] => {
    const byPath = new Map(filesStore.files.map((f) => [f.path, f]));
    return inspector.targets.map((p) => byPath.get(p)).filter((f): f is AppFile => !!f);
  });
  // Paramètres › Bibliothèque ▸ : tri des fichiers encodés. Mêmes réglages que la fenêtre ; « Fichier sélectionné » = surcharge par fichier.
  const libraryMenu = $derived(
    buildLibraryMenu({
      config: encoder.librarySort,
      targets: targetFiles,
      canEditTargets: targetFiles.length > 0 && !encoder.encoding && targetFiles.every((f) => encoder.canSetFileLibrary(f)),
    }),
  );

  // Profil de rangement : changement rapide (Bibliothèque ▸ Profil ▸), affiché à partir de deux profils.
  const libraryProfiles = $derived(encoder.libraryProfiles);
  const activeProfileName = $derived(activeLibraryProfile(libraryProfiles).name);
  const showProfiles = $derived(libraryProfiles.items.length > 1);
  function pickLibraryProfile(id: string) {
    if (profileSwitchBlocked()) return;
    if (switchToLibraryProfile(id)) void hide(true);
  }

  function toggleLibrary(_id: LibraryToggleId, next: boolean) {
    encoder.patchLibrarySort({ enabled: next });
  }
  function pickLibrary(patch: Parameters<typeof encoder.patchLibrarySort>[0]) {
    if (libraryMenu.detailsDisabled) return;
    encoder.patchLibrarySort(patch);
  }
  function pickLibraryFileMode(mode: "auto" | "off") {
    if (!libraryMenu.fileRadios || libraryMenu.fileLine?.startsWith("Plus modifiable")) return;
    const paths = targetFiles.filter((f) => encoder.canSetFileLibrary(f)).map((f) => f.path);
    if (paths.length) encoder.setFileLibrary(paths, mode);
  }
  async function pickLibraryRoot() {
    void hide(true);
    try {
      const dialog = await import("@tauri-apps/plugin-dialog");
      const dir = await dialog.open({ directory: true, defaultPath: encoder.librarySort.root.trim() || undefined });
      if (dir && typeof dir === "string") encoder.patchLibrarySort({ root: dir });
    } catch (e) {
      console.warn("[library] sélection de dossier impossible", e);
    }
  }

  /** Type de contenu du fichier ciblé (un seul) : détermine le gabarit actif ; `null` = tous les gabarits sont listés. */
  const activeKind = $derived.by((): MediaKind | null => {
    if (targetFiles.length !== 1) return null;
    const f = targetFiles[0];
    return f.content_kind_override ?? detectMediaKind(f.cleaned, isAnimeFile(f));
  });
  // Nommage › Tags de langue ▸ : activer / désactiver une règle sans ouvrir l'éditeur (même écriture que la fenêtre).
  const langTagsMenu = $derived(buildLangTagsMenu(prefs.langTagMapping.rules));
  function toggleLangTagRule(id: string) {
    const m = cloneMapping(prefs.langTagMapping);
    const rule = m.rules.find((r) => r.id === id);
    if (!rule) return;
    rule.enabled = !rule.enabled;
    prefs.setLangTagMapping(m);
  }

  /** Gabarits personnalisés mis de côté quand on choisit un modèle prêt (session) : « Personnalisé » les rétablit. */
  let savedCustomTemplates = $state<Record<MediaKind, string> | null>(null);
  const templateMenu = $derived(
    buildTemplateMenu({ templates: encoder.namingTemplates, activeKind, savedCustom: savedCustomTemplates }),
  );
  const formatMenu = $derived(
    buildFormatMenu({
      titleCase: encoder.titleCase, seasonEpisodeFormat: encoder.seasonEpisodeFormat, resolutionCase: encoder.resolutionCase,
      codecFormat: encoder.codecFormat, providerCase: encoder.providerCase, tagSeparator: encoder.tagSeparator, yearFormat: encoder.yearFormat,
    }),
  );

  /** « Modèle › Modèles prêts » : applique les trois gabarits (le menu reste ouvert). */
  function pickTemplatePreset(id: string) {
    const current = { ...encoder.namingTemplates };
    const target = id === CUSTOM_TEMPLATE_ID ? savedCustomTemplates : TEMPLATE_PRESETS.find((p) => p.id === id)?.templates;
    if (!target) return;
    // Quitter un gabarit personnalisé : on le garde de côté pour pouvoir y revenir (« Personnalisé »).
    if (matchTemplatePreset(current) === null) savedCustomTemplates = current;
    for (const kind of ["movie", "series", "anime"] as const) {
      if (current[kind] !== target[kind]) encoder.setNamingTemplate(kind, target[kind]);
    }
  }

  /** « Copier le gabarit » : celui du type du fichier sélectionné, sinon les trois. Ferme le menu. */
  async function copyTemplates() {
    const text = templatesToClipboard(encoder.namingTemplates, activeKind);
    void hide(true);
    try {
      await navigator.clipboard.writeText(text);
      encoder.log("Gabarit copié dans le presse-papiers.", "info");
    } catch (e) {
      encoder.log(`Copie impossible : ${e}`, "error");
    }
  }
  const teamMenu = $derived(buildTeamMenu(encoder.team, recentTeams.list));
  const previewMenu = $derived(
    buildPreviewMenu({
      targetNames: targetFiles.map((f) => f.output_name + f.output_ext),
      regenerableCount: filesStore.files.filter((f) => !!f.cleaned && !isNameLocked(f)).length,
    }),
  );

  /** Radio de « Format ▸ » : applique la valeur (le menu reste ouvert) ; ignoré si elle est déjà active. */
  function pickFormat(group: FormatGroupId, id: string) {
    if (formatMenu.groups.find((g) => g.id === group)?.radios.find((r) => r.id === id)?.checked) return;
    if (group === "title") encoder.setTitleCase(id as TitleCaseMode);
    else if (group === "se") encoder.setSeasonEpisodeFormat(id as SeasonEpisodeFormat);
    else if (group === "codec") encoder.setCodecFormat(id as CodecFormat);
    else if (group === "provider") encoder.setProviderCase(id as ProviderCase);
    else if (group === "resolution") encoder.setResolutionCase(id as ResolutionCase);
    else if (group === "separator") encoder.setTagSeparator(id as TagSeparator);
    else encoder.setYearFormat(id as YearFormat);
  }

  /** « Team ▸ » : choisit une team ('' = aucune) ; la team quittée reste proposée dans les dernières utilisées. */
  function pickTeam(name: string) {
    if (name === encoder.team) return;
    recentTeams.remember(encoder.team);
    encoder.setTeam(name);
    recentTeams.remember(name);
  }

  /** « Copier le nom généré » : nom(s) complet(s) (extension comprise) du ou des fichiers ciblés, un par ligne. Ferme le menu. */
  async function copyGeneratedNames() {
    if (previewMenu.copy.disabled) return;
    const names = targetFiles.map((f) => f.output_name + f.output_ext);
    void hide(true);
    try {
      await navigator.clipboard.writeText(namesToClipboard(names));
      encoder.log(names.length > 1 ? `${names.length} noms générés copiés.` : `Nom généré copié : ${names[0]}`, "info");
    } catch (e) {
      encoder.log(`Copie impossible : ${e}`, "error");
    }
  }

  /** « Régénérer les noms » : recalcule le nom de sortie des fichiers non verrouillés d'après le modèle courant (écrase les renommages manuels). */
  function regenerateNames() {
    if (previewMenu.regenerate.disabled) return;
    filesStore.refreshOutputNames({ force: true });   // action explicite : écrase aussi les noms édités
    encoder.log("Noms de sortie régénérés d'après le modèle courant.", "info");
    void hide(true);
  }

  /** Valeur courante à droite d'un sous-menu en ligne (rien pour « Notifications » : pas de valeur unique). */
  const inlineValue = (name: InlineSubmenuId): string | undefined =>
    name === "backups" ? backupsMenu.value
      : name === "about" ? aboutMenu.value
      : name === "display" ? displayMenu.value
      : name === "ffmpeg" ? ffmpegMenu.value
      : name === "naming-langtags" ? langTagsMenu.value
      : name === "discord" ? discordMenu.value
      : name === "detection" ? detectionMenu.value
      : name === "opensubtitles" ? openSubtitlesMenu.value
      : name === "naming-template" ? templateMenu.value
      : name === "naming-team" ? teamMenu.value
      : name === "encoding-audio" ? audioMenu.value
      : name === "encoding-verify" ? verifyMenu.value
      : name === "library" ? (showProfiles ? `${libraryMenu.value} · ${activeProfileName}` : libraryMenu.value)
      : name === "output" ? (encoder.outputDir ? dirName(encoder.outputDir) : undefined)
      : undefined;

  /** Nom du sous-menu → libellé du panneau latéral (accessibilité). */
  const flyLabelOf = (name: string | null): string =>
    name === "auto-assign" ? AUTO_ASSIGN_LABEL
      : name === "recent-folders" ? RECENT_FOLDERS_LABEL
      : name !== null && name in INLINE_SUBMENU_LABELS ? INLINE_SUBMENU_LABELS[name as InlineSubmenuId]
      : PRESETS_SUBMENU_LABEL;

  /** Nom du sous-sous-menu → libellé du panneau (accessibilité). */
  const fly2LabelOf = (name: string | null): string | undefined => {
    if (!name) return undefined;
    const labels: Record<string, string> = {
      [notificationsMenu.row.id]: notificationsMenu.row.label,
      "display-mode": "Mode",
      "display-theme": displayMenu.themeHeading,
      "display-density": displayMenu.densityHeading,
      "display-scale": displayMenu.uiScaleHeading,
      "display-font": displayMenu.fontScaleHeading,
      "display-lines": displayMenu.listLinesHeading,
      "display-radius": displayMenu.radiusHeading,
      "display-motion": displayMenu.motionHeading,
      "audio-preset": audioMenu.presetHeading,
      "audio-bitrate": audioMenu.bitrateHeading,
      "verify-quality": verifyMenu.qualityHeading,
      "verify-size": verifyMenu.sizeHeading,
      "verify-source": verifyMenu.sourceHeading,
      "library-review": libraryMenu.reviewHeading,
      "library-profile": "Profil de rangement",
      "library-file": libraryMenu.fileHeading ?? "",
      "output-default": "Dossier par défaut",
      "output-exists": "Si le fichier existe",
      "detection-key": "Clé API TMDB",
      "detection-cache": "Cache",
      "detection-history": "Historique",
      "os-credentials": openSubtitlesMenu.credentials.heading,
      "os-quota": openSubtitlesMenu.quota.heading,
      "os-languages": openSubtitlesMenu.languages.heading,
      "discord-control": "Contrôle du bot",
      "discord-notif": discordMenu.notifHeading,
      ...Object.fromEntries(notificationsMenu.groups.map((g) => [g.id, g.label])),
      ...Object.fromEntries(formatMenu.groups.map((g) => [`format-${g.id}`, g.heading])),
    };
    return labels[name];
  };

  async function refreshBackups() {
    try {
      backupList = await listBackups();
      backupLoad = "ready";
    } catch {
      backupLoad = "error";
    }
    menuNow = Date.now();
  }

  /** « Sauvegarder maintenant » : sans fenêtre, le menu reste ouvert ; le retour est une ligne de journal (`createBackup`). */
  async function backupNow() {
    if (backupCreating) return;
    backupCreating = true;
    try {
      await createBackup("manual"); // ne lève jamais : succès et échec sont journalisés
    } finally {
      backupCreating = false;
    }
    await refreshBackups();
  }

  /** « Exporter… » / « Importer… » : dialogues natifs, sans fenêtre ; le menu se ferme (le dialogue prend le focus), le retour va au journal. */
  function runTransfer(action: "export" | "export-paths" | "import") {
    const entry = action === "export" ? backupsMenu.exportConfig : action === "export-paths" ? backupsMenu.exportWithPaths : backupsMenu.importConfig;
    if (entry.disabled) return;
    openMenu = null;
    sub = null;
    if (action === "import") void importConfigFromFile().then(() => refreshBackups());
    else void exportConfig({ withPaths: action === "export-paths" });
  }

  /** « Rechercher des mises à jour » : sans fenêtre, le menu reste ouvert pour voir le résultat ; `checkNow` ignore l'appel pendant une opération. */
  function checkForUpdates() {
    void about.checkNow();
  }

  /** Indice de raccourci d'une entrée de menu qui ouvre `windowId` (ex. « Ctrl+Maj+E »), ou `undefined`. Suit les réglages utilisateur. */
  const hintOf = (windowId: WindowId): string | undefined => {
    const id = shortcutForWindow(windowId);
    return (id && shortcutLabel(id)) || undefined;
  };

  // ── Fichier : ouvrir des fichiers / un dossier, même évènement que le clavier (ShortcutManager) : mêmes gardes ──
  const runShortcut = (id: string) => window.dispatchEvent(new CustomEvent("app:run-shortcut", { detail: id }));
  // Menu Encodage (maquette L1-11) : une icône par entrée ; les sous-menus de réglage rapide restent (valeur à droite).
  const ENCODING_ICONS: Partial<Record<string, typeof Folder>> = {
    "encoding-audio": Volume1, "encoding-verify": CircleCheck, output: Folder, library: HardDrive,
  };
  const ENCODING_LABELS: Partial<Record<string, string>> = { output: "Sortie" };

  // ── Fichier › Dossiers récents ▸ : mêmes dossiers que l'état vide de la file ; un clic rescanne le dossier
  //    (évènement `app:scan-folder`, même chemin que « Ouvrir un dossier… », voir ShortcutManager). ──
  const RECENT_FOLDERS_LABEL = "Dossiers récents";
  function rescanFolder(path: string) {
    void hide(false);
    window.dispatchEvent(new CustomEvent("app:scan-folder", { detail: path }));
  }

  // ── Dossier de sortie ▸ (Encodage) ──
  const dirName = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || p;
  const shortPath = (p: string) => (p.length <= 48 ? p : "…/" + p.split(/[\\/]/).slice(-2).join("/"));
  /** Le dossier courant est toujours dans la liste (coché), même s'il n'est pas un prédéfini. */
  const outputChoices = $derived.by(() => {
    const cur = encoder.outputDir;
    const presets = encoder.outputDirPresets;
    return cur && !presets.includes(cur) ? [cur, ...presets] : presets;
  });
  function setOutputDir(dir: string) {
    encoder.outputDir = dir;
    encoder.log(`Dossier de sortie : ${dir}`, "info");
  }
  async function pickOutputDir() {
    const dir = await openDialog({ directory: true, defaultPath: encoder.outputDir });
    if (dir && typeof dir === "string") setOutputDir(dir);
  }
  const EXISTS_OPTIONS: { id: OutputExistsPolicy; label: string }[] = [
    { id: "skip", label: "Ignorer" },
    { id: "number", label: "Numéroter" },
    { id: "overwrite", label: "Écraser" },
  ];
  const existsLabel = $derived(EXISTS_OPTIONS.find((o) => o.id === encoder.onOutputExists)?.label);
  const defaultDir = $derived(cfg.form.default_output_dir);
  const defaultChoices = $derived([...new Set(cfg.form.output_dir_presets)]);
  /** Le dossier courant fait-il partie des chemins enregistrés ? (bascule « Enregistrer / Retirer ») */
  const currentSaved = $derived(!!encoder.outputDir && cfg.form.output_dir_presets.includes(encoder.outputDir));
  // loadDirConfig() est rappelé après chaque sauvegarde des réglages (évènement émis par la fenêtre Chemins).
  $effect(() => {
    const onConfigSaved = () => encoder.loadDirConfig();
    window.addEventListener("rencodex:config-saved", onConfigSaved);
    return () => window.removeEventListener("rencodex:config-saved", onConfigSaved);
  });

  function trigger(id: MenuId): HTMLElement | null {
    return barEl?.querySelector<HTMLElement>(`[data-menu-trigger="${id}"]`) ?? null;
  }

  function show(id: MenuId) {
    const r = trigger(id)?.getBoundingClientRect();
    if (r) {
      openMenu = { id, x: r.left, y: r.bottom + 4 }; // 4 px entre le titre et son menu
      sub = null;
      menuNow = Date.now();
      if (id === "settings") {
        void refreshBackups();
        void refreshDiscordNotif();
        void detection.load();
        void detection.refreshStats();
        void openSubtitles.load(); // état relu (import, autre fenêtre) ; une saisie en cours dans la fenêtre n'est pas écrasée
        void bot.syncSaved(); // identifiants enregistrés relus (export / import, autre fenêtre) ; ignoré si la fenêtre Bot Discord est ouverte
        if (!ffmpegSetup.busy) void ffmpegSetup.refresh(); // état de FFmpeg (version, prêt) relu pour « FFmpeg ▸ »
      }
      if (id === "encoding") void cfg.load(); // chemins enregistrés et défaut relus avant d'ouvrir « Dossier de sortie ▸ »
      if (id === "help") void about.init(); // version lue avant l'ouverture de « À propos ▸ » (idempotent)
    }
  }

  /** Ferme le menu ; `restore` rend le focus à son titre (Échap, clic en dehors). */
  async function hide(restore: boolean) {
    const id = openMenu?.id;
    openMenu = null;
    sub = null;
    if (restore && id) {
      await tick();
      trigger(id)?.focus({ preventScroll: true });
    }
  }

  function pick(id: WindowId, anchor?: string) {
    openMenu = null; // sans rendre le focus : la fenêtre qui s'ouvre le prend
    sub = null;
    // `open` remplace une AUTRE fenêtre ouverte, et consulte la garde de la fenêtre remplacée / remontée (ex. token Discord
    // non enregistré). `help-tour` ferme d'abord la fenêtre ouverte (garde consultée) puis lance la visite.
    void windows.open(anchor ? { id, anchor } : { id });
  }

  /** Choisit le préréglage global (le mode d'attribution ne change pas) ; ferme le menu. */
  function pickPreset(id: string) {
    openMenu = null;
    sub = null;
    encoder.applyPreset(id);
  }

  /**
   * « Attribution automatique » : choisit le mode (exclusif) et ferme le menu. `setAssignMode` réapplique lui-même
   * les presets automatiques (`filesStore.reapplyAutoPresets`) : pas d'appel en double ici. Mode déjà actif : rien à rejouer.
   */
  function pickAssignMode(mode: AssignMode) {
    openMenu = null;
    sub = null;
    if (mode !== encoder.assignMode) encoder.setAssignMode(mode);
  }

  /** « Configurer les profils… / les règles… » : ferme le menu, ouvre les réglages d'attribution sur la section du mode actif. */
  function configureAutoAssign(anchor?: string) {
    openMenu = null; // sans rendre le focus : la fenêtre qui s'ouvre le prend
    sub = null;
    void openPresetsSection(windows, anchor);
  }

  /** « Importer un preset… » : dialogue natif sans fenêtre ; le menu se ferme (le dialogue prend le focus), l'aperçu des conflits et le retour suivent. */
  function importPreset() {
    if (transfer.busy) return;
    openMenu = null;
    sub = null;
    void importPresetFromFile();
  }

  /** « Créer un preset… » : ferme l'éventuel autre outil (garde consultée), ouvre la fenêtre de l'éditeur en création. */
  function createPreset() {
    openMenu = null; // sans rendre le focus : la fenêtre qui s'ouvre le prend
    sub = null;
    void openPresetCreator(windows, requestNewPreset);
  }

  function neighbour(id: MenuId, delta: number): MenuId {
    const i = BAR_MENUS.findIndex((m) => m.id === id);
    return BAR_MENUS[(i + delta + BAR_MENUS.length) % BAR_MENUS.length].id;
  }

  // Menu ouvert : bascule au survol d'un autre titre et aux flèches ← / → (phase de capture : <Menu> consomme les flèches).
  $effect(() => {
    if (!isOpen) return;
    const onMove = (e: PointerEvent) => {
      for (const m of BAR_MENUS) {
        const r = trigger(m.id)?.getBoundingClientRect();
        if (!r) continue;
        if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
          if (openMenu && openMenu.id !== m.id) show(m.id);
          return;
        }
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (!openMenu || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
      // Dans le sous-menu (← revient à l'entrée) ou sur l'entrée qui l'ouvre (→ y entre) : <Menu> gère la flèche.
      const a = document.activeElement as HTMLElement | null;
      if (a?.closest(".menu-fly") || (e.key === "ArrowRight" && a?.dataset.sub)) return;
      e.preventDefault();
      e.stopPropagation();
      show(neighbour(openMenu.id, e.key === "ArrowRight" ? 1 : -1));
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("keydown", onKey, true);
    };
  });

  // Fil d'Ariane d'une fenêtre d'outils : le premier segment du titre demande l'ouverture du menu qui la porte.
  $effect(() => {
    const id = menuRequest.pending;
    if (!id) return;
    menuRequest.clear();
    show(id);
    trigger(id)?.focus();
  });

  // Menus fermés : ↓ ouvre, ← / → déplacent le focus d'un titre à l'autre.
  function onBarKeydown(e: KeyboardEvent) {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-menu-trigger]");
    if (!el || openMenu) return;
    const id = el.dataset.menuTrigger as MenuId;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      show(id);
    } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      trigger(neighbour(id, e.key === "ArrowRight" ? 1 : -1))?.focus();
    }
  }

  // Écouteur posé en code : <nav> n'est pas un élément interactif (pas d'attribut onkeydown sans avertissement a11y).
  $effect(() => {
    const el = barEl;
    if (!el) return;
    el.addEventListener("keydown", onBarKeydown);
    return () => el.removeEventListener("keydown", onBarKeydown);
  });
</script>

<nav class="menubar" aria-label="Menus" bind:this={barEl}>
  {#each BAR_MENUS as m (m.id)}
    <Button
      variant="ghost"
      size="sm"
      class={activeMenu === m.id ? "menubar-trigger menubar-trigger--on" : "menubar-trigger"}
      data-menu-trigger={m.id}
      data-tour={m.dataTour}
      aria-haspopup="menu"
      aria-expanded={openMenu?.id === m.id}
      aria-current={activeMenu === m.id ? "page" : undefined}
      title={triggerTitle(m.id, m.label)}
      aria-label={m.id === "help" && updateAvailable ? `${m.label}, mise à jour disponible`
        : m.id === "settings" && discordAlert ? `${m.label}, bot Discord en erreur` : undefined}
      onclick={() => (openMenu?.id === m.id ? void hide(true) : show(m.id))}
    >{m.label}{#if m.id === "help" && updateAvailable}<span class="menubar-dot" aria-hidden="true"></span>{:else if m.id === "settings" && discordAlert}<span class="menubar-dot menubar-dot--danger" aria-hidden="true"></span>{/if}</Button>
  {/each}
</nav>

<!-- Entrée du sous-menu qui ouvre un sous-sous-menu (2ᵉ niveau) : libellé + valeur courante + chevron. -->
{#snippet subEntry(id: string, label: string, value?: string)}
  <MenuItem sub={id} expanded={sub2 === id} {value} reserve="check" onclick={() => (sub2 = id)}>
    <span class="preset-label">{label}</span>
  </MenuItem>
{/snippet}

{#if openMenu && def}
  {#key openMenu.id}
    <Menu x={openMenu.x} y={openMenu.y} anchor="element" label={def.label} onclose={() => void hide(true)} bind:sub bind:sub2 flyRole="menu" flyLabel={flyLabelOf(sub)} fly2Label={fly2LabelOf(sub2)}>
      {#if openMenu.id === "file"}
        <MenuItem disabled={encoder.encoding} hint={shortcutLabel("add-files") ?? undefined} onclick={() => { void hide(false); runShortcut("add-files"); }}>Ouvrir des fichiers…</MenuItem>
        <MenuItem disabled={encoder.encoding} hint={shortcutLabel("scan-folder") ?? undefined} onclick={() => { void hide(false); runShortcut("scan-folder"); }}>Ouvrir un dossier…</MenuItem>
        {#if recentFolders.list.length > 0}
          <MenuItem sub="recent-folders" expanded={sub === "recent-folders"} value={String(recentFolders.list.length)} onclick={() => (sub = "recent-folders")}>{RECENT_FOLDERS_LABEL}</MenuItem>
        {/if}
      {/if}
      {#if presetsSubEntries.length > 0}
        <MenuItem sub="presets" expanded={sub === "presets"} value={presetsValue} current={currentWindow === "encoding-presets"} onclick={() => (sub = "presets")}>
          <SlidersHorizontal class="ico-sm shrink-0" aria-hidden="true" />{PRESETS_SUBMENU_LABEL}
        </MenuItem>
        <!-- Maquette L1-11 : « Créer un preset… » directement dans le menu. -->
        <MenuItem hint={shortcutLabel("create-preset") ?? undefined} onclick={() => { void hide(false); runShortcut("create-preset"); }}>
          <Plus class="ico-sm shrink-0" aria-hidden="true" />Créer un preset…
        </MenuItem>
      {/if}
      <!-- Après « Presets ▸ », avant « Règles audio » : sous-menu de bascule rapide + « Configurer… » (ouvre ses réglages). -->
      {#if presetsSubEntries.length > 0}
        <MenuItem sub="auto-assign" expanded={sub === "auto-assign"} value={autoAssignValue} onclick={() => (sub = "auto-assign")}>
          <Layers class="ico-sm shrink-0" aria-hidden="true" />{AUTO_ASSIGN_LABEL}
        </MenuItem>
      {/if}
      {#each rows as row (row.kind === "submenu" ? row.sub : row.entry.windowId)}
        {#if row.entry.separatorBefore || (openMenu.id === "encoding" && row.kind === "submenu" && row.sub === "output")}<MenuSeparator />{/if}
        {#if row.kind === "submenu"}
          {@const RowIcon = openMenu.id === "encoding" ? ENCODING_ICONS[row.sub] : undefined}
          <MenuItem
            sub={row.sub}
            expanded={sub === row.sub}
            value={inlineValue(row.sub)}
            current={row.entry.windowId === currentWindow}
            onclick={() => (sub = row.sub)}
          >
            {#if row.sub === "discord"}<span class="menu-dot" style:background={discordMenu.dotColor} aria-hidden="true"></span>{/if}
            {#if RowIcon}<RowIcon class="ico-sm shrink-0" aria-hidden="true" />{/if}
            {(openMenu.id === "encoding" ? ENCODING_LABELS[row.sub] : undefined) ?? INLINE_SUBMENU_LABELS[row.sub]}
            {#if row.sub === "about" && updateAvailable}<span class="menu-update">Mise à jour{about.latestVersion ? ` v${about.latestVersion}` : ""}</span>{/if}
          </MenuItem>
        {:else}
          <MenuItem hint={hintOf(row.entry.windowId)} current={row.entry.windowId === currentWindow} onclick={() => pick(row.entry.windowId)}>{row.entry.label}</MenuItem>
        {/if}
      {/each}
      <!-- Encodage : bascule de la revue avant le lot (même réglage que Paramètres › Notifications) ; le menu reste ouvert. -->
      {#if openMenu.id === "encoding"}
        <!-- Maquette L1-11 : « Déroulement du lot », puis Lancer / Mettre en pause ; la bascule de la revue reste ici. -->
        <MenuItem hint={hintOf("encoding-batch")} current={currentWindow === "encoding-batch"} onclick={() => pick("encoding-batch")}>
          <ListVideo class="ico-sm shrink-0" aria-hidden="true" />Déroulement du lot
        </MenuItem>
        <MenuItem checked={encoder.startRecapAuto} checkbox
          title="Afficher la revue du lot (réglages, fichiers, destinations) avant chaque lancement ; décoché : le lot démarre directement"
          onclick={() => encoder.setStartRecapAuto(!encoder.startRecapAuto)}>
          <span class="preset-label">Revue avant l'encodage</span>
        </MenuItem>
        <MenuSeparator />
        <MenuItem disabled={encoder.encoding} hint={shortcutLabel("start-encoding") ?? undefined} onclick={() => { void hide(false); runShortcut("start-encoding"); }}>
          <Play class="ico-sm shrink-0" aria-hidden="true" />Lancer l'encodage
        </MenuItem>
        <MenuItem disabled={!encoder.encoding} hint={shortcutLabel("pause-resume") ?? undefined} onclick={() => { void hide(false); runShortcut("pause-resume"); }}>
          <Pause class="ico-sm shrink-0" aria-hidden="true" />{encoder.paused ? "Reprendre" : "Mettre en pause"}
        </MenuItem>
      {/if}
      <!-- Aide : « Vider la session », confirmé dans le menu (premier clic : « Confirmer », second : exécute). -->
      {#if openMenu.id === "help"}
        <MenuSeparator />
        <ClearSessionMenuItem onclose={() => { openMenu = null; sub = null; }} />
      {/if}

      {#snippet fly()}
        {#if sub === "recent-folders"}
          {#each recentFolders.list as f (f.path)}
            <MenuItem disabled={encoder.encoding} title={f.path} value="{f.count} fichier{f.count > 1 ? 's' : ''}" onclick={() => rescanFolder(f.path)}>
              <span class="preset-label">{shortPath(f.path)}</span>
            </MenuItem>
          {/each}
          <MenuSeparator />
          <MenuItem onclick={() => { for (const f of [...recentFolders.list]) recentFolders.forget(f.path); void hide(true); }}>
            <span class="preset-label">Vider la liste</span>
          </MenuItem>
        {:else if sub === "output"}
          {#each outputChoices as dir (dir)}
            <MenuItem checked={dir === encoder.outputDir} disabled={encoder.encoding} title={dir} onclick={() => { void hide(false); setOutputDir(dir); }}>
              <span class="preset-label">{shortPath(dir)}</span>
            </MenuItem>
          {/each}
          <MenuItem reserve="check" disabled={encoder.encoding} onclick={() => { void hide(false); void pickOutputDir(); }}><span class="preset-label">Parcourir…</span></MenuItem>
          <MenuSeparator />
          {@render subEntry("output-default", "Dossier par défaut", defaultDir ? dirName(defaultDir) : "Téléchargements")}
          {@render subEntry("output-exists", "Si le fichier existe", existsLabel)}
          <MenuSeparator />
          <MenuItem reserve="check" disabled={!encoder.outputDir} onclick={() => void (currentSaved ? cfg.removePreset(encoder.outputDir) : cfg.addPreset(encoder.outputDir))}>
            <span class="preset-label">{currentSaved ? "Retirer le dossier actuel des chemins" : "Enregistrer le dossier actuel dans les chemins"}</span>
          </MenuItem>
          <MenuItem reserve="check" hint={hintOf("settings-paths")} onclick={() => pick("settings-paths")}><span class="preset-label">Gérer les chemins…</span></MenuItem>
        {:else if sub === "auto-assign"}
          {#each autoAssign.radios as r (r.mode)}
            <MenuItem checked={r.checked} disabled={encoder.encoding} onclick={() => pickAssignMode(r.mode)}>
              <span class="preset-label">{r.label}</span>
            </MenuItem>
          {/each}
          <MenuSeparator />
          <MenuItem reserve="check" hint={shortcutLabel("open-auto-assign") ?? undefined} onclick={() => configureAutoAssign(autoAssign.configure?.anchor)}>
            <span class="preset-label">{autoAssign.configure?.label ?? "Configurer…"}</span>
          </MenuItem>
        {:else if sub === "encoding-audio"}
          {@render subEntry("audio-preset", audioMenu.presetHeading, audioMenu.value)}
          {@render subEntry("audio-bitrate", audioMenu.bitrateHeading, checkedLabel(audioMenu.bitrates))}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("encoding-audio")} onclick={() => pick("encoding-audio")}>
            <span class="preset-label">{audioMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "encoding-verify"}
          {#each verifyMenu.toggles as t (t.id)}
            <MenuItem checked={t.checked} checkbox onclick={() => toggleVerify(t.id, !t.checked)}><span class="preset-label">{t.label}</span></MenuItem>
          {/each}
          <MenuSeparator />
          {@render subEntry("verify-quality", verifyMenu.qualityHeading, checkedLabel(verifyMenu.qualityRadios))}
          {@render subEntry("verify-size", verifyMenu.sizeHeading, checkedLabel(verifyMenu.sizeRadios))}
          {@render subEntry("verify-source", verifyMenu.sourceHeading, checkedLabel(verifyMenu.sourceRadios))}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("encoding-verify")} onclick={() => pick("encoding-verify")}>
            <span class="preset-label">{verifyMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "library"}
          {#if showProfiles}
            {@render subEntry("library-profile", "Profil", activeProfileName)}
            <MenuSeparator />
          {/if}
          {#each libraryMenu.toggles as t (t.id)}
            <MenuItem checked={t.checked} checkbox onclick={() => toggleLibrary(t.id, !t.checked)}>
              <span class="preset-label">{t.label}</span>
            </MenuItem>
          {/each}
          <MenuItem readonly reserve="check"><span class="preset-label">{libraryMenu.rootLine}</span></MenuItem>
          <MenuItem reserve="check" onclick={() => void pickLibraryRoot()}><span class="preset-label">{libraryMenu.rootPickLabel}</span></MenuItem>
          <MenuSeparator />
          {@render subEntry("library-review", libraryMenu.reviewHeading, checkedLabel(libraryMenu.reviewRadios))}
          {#if libraryMenu.fileRadios}
            {@render subEntry("library-file", libraryMenu.fileHeading ?? "", checkedLabel(libraryMenu.fileRadios))}
          {/if}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-library")} onclick={() => pick("settings-library")}>
            <span class="preset-label">{libraryMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "notifications"}
          {#each notificationsMenu.groups as g (g.id)}
            <MenuItem sub={g.id} expanded={sub2 === g.id} value={g.value} reserve="check" onclick={() => (sub2 = g.id)}>
              <span class="preset-label">{g.label}</span>
            </MenuItem>
          {/each}
          <MenuItem sub={notificationsMenu.row.id} expanded={sub2 === notificationsMenu.row.id} value={notificationsMenu.row.value} reserve="check" onclick={() => (sub2 = notificationsMenu.row.id)}>
            <span class="preset-label">{notificationsMenu.row.label}</span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-notifications")} onclick={() => pick("settings-notifications")}>
            <span class="preset-label">{notificationsMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "display"}
          {@render subEntry("display-mode", "Mode", THEME_MODES.find((m) => m.id === theme.mode)?.label)}
          {@render subEntry("display-theme", displayMenu.themeHeading, displayMenu.value)}
          <MenuItem checked={displayMenu.systemAccent.checked} checkbox onclick={() => appearance.setSystemAccent(!displayMenu.systemAccent.checked)}>
            <span class="preset-label">{displayMenu.systemAccent.label}</span>
          </MenuItem>
          <MenuSeparator />
          {@render subEntry("display-scale", displayMenu.uiScaleHeading, checkedLabel(displayMenu.uiScales))}
          {@render subEntry("display-font", displayMenu.fontScaleHeading, checkedLabel(displayMenu.fontScales))}
          {@render subEntry("display-density", displayMenu.densityHeading, checkedLabel(displayMenu.densities))}
          {@render subEntry("display-lines", displayMenu.listLinesHeading, checkedLabel(displayMenu.listLines))}
          {@render subEntry("display-radius", displayMenu.radiusHeading, displayMenu.radiusValue)}
          <MenuSeparator />
          {@render subEntry("display-motion", displayMenu.motionHeading, checkedLabel(displayMenu.motionLevels))}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-appearance")} onclick={() => pick("settings-appearance")}>
            <span class="preset-label">{displayMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "naming-langtags"}
          {#each langTagsMenu.toggles as t (t.id)}
            <MenuItem checked={t.checked} checkbox title={t.label} onclick={() => toggleLangTagRule(t.id)}>
              <span class="preset-label">{t.label}</span>
            </MenuItem>
          {/each}
          {#if langTagsMenu.emptyLine}<MenuItem readonly reserve="check"><span class="preset-label">{langTagsMenu.emptyLine}</span></MenuItem>{/if}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("renaming-langtags")} onclick={() => pick("renaming-langtags")}>
            <span class="preset-label">{langTagsMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "ffmpeg"}
          <MenuItem readonly reserve="check"><span class="preset-label">{ffmpegMenu.statusLine}</span></MenuItem>
          <MenuItem reserve="check" disabled={ffmpegMenu.refresh.disabled} onclick={() => void ffmpegSetup.refresh()}>
            <span class="preset-label">{ffmpegMenu.refresh.label}</span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem reserve="check" disabled={ffmpegMenu.checkUpdate.disabled} onclick={() => void ffmpegSetup.checkUpdate()}>
            <span class="preset-label">{ffmpegMenu.checkUpdate.label}</span>
          </MenuItem>
          {#if ffmpegMenu.updateLine}<MenuItem readonly reserve="check"><span class="preset-label">{ffmpegMenu.updateLine}</span></MenuItem>{/if}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-ffmpeg")} onclick={() => pick("settings-ffmpeg")}>
            <span class="preset-label">{ffmpegMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "naming-template"}
          <MenuItem readonly reserve="check"><span class="preset-label">{templateMenu.presetsHeading}</span></MenuItem>
          {#each templateMenu.presets as r (r.id)}
            <MenuItem checked={r.checked} onclick={() => { if (!r.checked) pickTemplatePreset(r.id); }}><span class="preset-label">{r.label}</span></MenuItem>
          {/each}
          <MenuSeparator />
          <MenuItem readonly reserve="check"><span class="preset-label">{templateMenu.heading}</span></MenuItem>
          {#each templateMenu.lines as l (l.kind)}
            <MenuItem readonly reserve="check"><span class="preset-label">{l.label}</span></MenuItem>
          {/each}
          <MenuItem reserve="check" onclick={() => void copyTemplates()}><span class="preset-label">{templateMenu.copyLabel}</span></MenuItem>
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("renaming-template")} onclick={() => pick("renaming-template")}>
            <span class="preset-label">{templateMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "naming-format"}
          {#each formatMenu.groups as g (g.id)}
            {@render subEntry(`format-${g.id}`, g.heading, checkedLabel(g.radios))}
          {/each}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("renaming-template")} onclick={() => pick("renaming-template")}>
            <span class="preset-label">{formatMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "naming-team"}
          <MenuItem readonly reserve="check"><span class="preset-label">{teamMenu.currentLine}</span></MenuItem>
          <MenuSeparator />
          <MenuItem checked={teamMenu.none.checked} onclick={() => pickTeam(teamMenu.none.id)}><span class="preset-label">{teamMenu.none.label}</span></MenuItem>
          {#if teamMenu.recentHeading}
            <MenuItem readonly reserve="check"><span class="preset-label">{teamMenu.recentHeading}</span></MenuItem>
            {#each teamMenu.teams as t (t.id)}
              <MenuItem checked={t.checked} onclick={() => pickTeam(t.id)}><span class="preset-label">{t.label}</span></MenuItem>
            {/each}
          {/if}
          <MenuSeparator />
          <MenuItem reserve="check" onclick={() => pick("renaming-template", "Team")}>
            <span class="preset-label">{teamMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "naming-preview"}
          <MenuItem aria-disabled={previewMenu.copy.disabled} reserve="check" onclick={() => void copyGeneratedNames()}>
            <span class="preset-label">{previewMenu.copy.label}</span>
          </MenuItem>
          {#if previewMenu.nameLine}<MenuItem readonly reserve="check"><span class="preset-label">{previewMenu.nameLine}</span></MenuItem>{/if}
          <MenuItem aria-disabled={previewMenu.regenerate.disabled} reserve="check" onclick={regenerateNames}>
            <span class="preset-label">{previewMenu.regenerate.label}</span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("renaming-preview")} onclick={() => pick("renaming-preview")}>
            <span class="preset-label">{previewMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "detection"}
          <MenuItem readonly reserve="check"><span class="preset-label">{detectionMenu.statusLine}</span></MenuItem>
          <MenuItem checked={detectionMenu.toggle.checked} checkbox aria-disabled={detectionMenu.toggle.disabled}
            onclick={() => { if (!detectionMenu.toggle.disabled) void detection.setEnabled(!detectionMenu.toggle.checked); }}>
            <span class="preset-label">{detectionMenu.toggle.label}</span>
          </MenuItem>
          <MenuItem checked={detectionMenu.cacheToggle.checked} checkbox aria-disabled={detectionMenu.cacheToggle.disabled}
            onclick={() => { if (!detectionMenu.cacheToggle.disabled) void detection.setUseCacheWhenDisabled(!detectionMenu.cacheToggle.checked); }}>
            <span class="preset-label">{detectionMenu.cacheToggle.label}</span>
          </MenuItem>
          <MenuSeparator />
          {@render subEntry("detection-key", "Clé API TMDB")}
          {@render subEntry("detection-cache", "Cache")}
          {@render subEntry("detection-history", "Historique")}
          <MenuSeparator />
          <MenuItem reserve="check" aria-disabled={detectionMenu.report.disabled} onclick={() => void copyDetectionReport()}>
            <span class="preset-label">{detectionMenu.report.label}</span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-detection")} onclick={() => pick("settings-detection")}>
            <span class="preset-label">{detectionMenu.openLabel}</span>
          </MenuItem>
        {:else if sub === "opensubtitles"}
          <MenuItem readonly reserve="check"><span class="preset-label">{openSubtitlesMenu.statusLine}</span></MenuItem>
          <MenuItem checked={openSubtitlesMenu.toggle.checked} checkbox aria-disabled={openSubtitlesMenu.toggle.disabled}
            onclick={() => { if (!openSubtitlesMenu.toggle.disabled) void openSubtitles.setEnabledNow(!openSubtitlesMenu.toggle.checked); }}>
            <span class="preset-label">{openSubtitlesMenu.toggle.label}</span>
          </MenuItem>
          <MenuSeparator />
          {@render subEntry("os-credentials", openSubtitlesMenu.credentials.heading, openSubtitlesMenu.credentials.value)}
          {@render subEntry("os-quota", openSubtitlesMenu.quota.heading, openSubtitlesMenu.quota.value)}
          {@render subEntry("os-languages", openSubtitlesMenu.languages.heading, openSubtitlesMenu.languages.value)}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-opensubtitles")} onclick={() => pick("settings-opensubtitles")}>
            <span class="preset-label">{openSubtitlesMenu.openLabel}</span>
          </MenuItem>
        {:else if sub === "discord"}
          <MenuItem readonly reserve="check"><span class="preset-label">{discordMenu.infoLine}</span></MenuItem>
          {#if discordMenu.eventLine}<MenuItem readonly reserve="check"><span class="preset-label">{discordMenu.eventLine}</span></MenuItem>{/if}
          {@render subEntry("discord-control", "Contrôle du bot")}
          {@render subEntry("discord-notif", discordMenu.notifHeading, `${discordMenu.notifications.filter((n) => n.checked).length}/${discordMenu.notifications.length}`)}
          <MenuSeparator />
          <MenuItem reserve="check" aria-disabled={discordMenu.test.disabled} onclick={() => void testDiscord()}>
            <span class="preset-label">{discordMenu.test.label}</span>
          </MenuItem>
          {#if discordMenu.testResult}
            <MenuItem readonly reserve="check" class={`menu-result menu-result--${discordMenu.testResult.tone}`}><span class="preset-label">{discordMenu.testResult.text}</span></MenuItem>
          {/if}
          {#if discordMenu.copyError}
            <MenuItem reserve="check" onclick={() => void bot.copyError()}><span class="preset-label">{discordMenu.copyError.label}</span></MenuItem>
          {/if}
          <MenuSeparator />
          <MenuItem reserve="check" hint={hintOf("settings-discord")} onclick={() => pick("settings-discord")}>
            <span class="preset-label">{discordMenu.openLabel}</span>
          </MenuItem>
        {:else if sub === "backups"}
          <MenuItem aria-disabled={backupsMenu.create.disabled} onclick={() => void backupNow()}>
            <span class="preset-label">{backupsMenu.create.label}</span>
          </MenuItem>
          <MenuItem readonly><span class="preset-label">{backupsMenu.lastLine}</span></MenuItem>
          <MenuSeparator />
          <MenuItem aria-disabled={backupsMenu.exportConfig.disabled} onclick={() => runTransfer("export")}>
            <span class="preset-label">{backupsMenu.exportConfig.label}</span>
          </MenuItem>
          <MenuItem aria-disabled={backupsMenu.exportWithPaths.disabled} onclick={() => runTransfer("export-paths")}>
            <span class="preset-label">{backupsMenu.exportWithPaths.label}</span>
          </MenuItem>
          <MenuItem aria-disabled={backupsMenu.importConfig.disabled} onclick={() => runTransfer("import")}>
            <span class="preset-label">{backupsMenu.importConfig.label}</span>
          </MenuItem>
          <MenuSeparator />
          <MenuItem hint={hintOf("settings-backups")} onclick={() => pick("settings-backups")}>
            <span class="preset-label">{backupsMenu.manageLabel}</span>
          </MenuItem>
        {:else if sub === "about"}
          <MenuItem readonly><span class="preset-label">{aboutMenu.versionLine}</span></MenuItem>
          <MenuItem aria-disabled={aboutMenu.check.disabled} onclick={checkForUpdates}>
            <span class="preset-label">{aboutMenu.check.label}</span>
          </MenuItem>
          {#if aboutMenu.result}
            <MenuItem readonly class={`menu-result menu-result--${aboutMenu.result.tone}`}><span class="preset-label">{aboutMenu.result.text}</span></MenuItem>
          {/if}
          {#if aboutMenu.update}
            <MenuItem onclick={() => pick("help-about")}><span class="preset-label">{aboutMenu.update.label}</span></MenuItem>
          {/if}
          <MenuSeparator />
          <MenuItem hint={hintOf("help-about")} onclick={() => pick("help-about")}>
            <span class="preset-label">{aboutMenu.openLabel}</span>
          </MenuItem>
        {:else}
          <!-- Colonnes : coche + icône. Pas de infobulle ni de raccourci qui n'est pas celui de l'entrée (M4). -->
          {#each presetItems as p (p.id)}
            {@const PIcon = presetIconByKey(p.iconKey)?.component}
            {#if p.readOnly}
              <MenuItem readonly checked={true} reserve="icon"><span class="preset-label">{p.label}</span></MenuItem>
              <MenuSeparator />
            {:else}
              <MenuItem checked={p.active} reserve={PIcon ? undefined : "icon"} disabled={encoder.encoding} onclick={() => pickPreset(p.id)}>
                {#if PIcon}<PIcon class="ico-sm shrink-0" />{/if}
                <span class="preset-label">{p.label}</span>
              </MenuItem>
            {/if}
          {/each}
          <MenuSeparator />
          <MenuItem reserve="check" disabled={encoder.encoding} hint={shortcutLabel("create-preset") ?? undefined} onclick={createPreset}>
            <Plus class="ico-sm shrink-0" />
            <span class="preset-label">Créer un preset…</span>
          </MenuItem>
          <MenuItem reserve="check" aria-disabled={transfer.busy} onclick={importPreset}>
            <Download class="ico-sm shrink-0" />
            <span class="preset-label">Importer un preset…</span>
          </MenuItem>
          <MenuSeparator />
          {#each presetsSubEntries as entry (entry.windowId)}
            <MenuItem reserve="both" hint={hintOf(entry.windowId)} onclick={() => pick(entry.windowId)}><span class="preset-label">{entry.label}</span></MenuItem>
          {/each}
        {/if}
      {/snippet}

      <!-- 2ᵉ niveau : Notifications › Application / Windows / Alertes codec (cases) et Alerte dans le tableau (radios). -->
      {#snippet fly2()}
        {#if sub === "notifications"}
          {#each notificationsMenu.groups as g (g.id)}
            {#if sub2 === g.id}
              {#each g.toggles as t (t.id)}
                <MenuItem checked={t.checked} checkbox onclick={() => toggleNotification(t.id, !t.checked)}>
                  <span class="preset-label">{t.label}</span>
                </MenuItem>
              {/each}
            {/if}
          {/each}
          {#if sub2 === notificationsMenu.row.id}
            {#each notificationsMenu.row.radios as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setCodecAlert({ row: r.id as CodecAlertRow })}>
                <span class="preset-label">{r.label}</span>
              </MenuItem>
            {/each}
          {/if}
        {:else if sub === "display"}
          {#if sub2 === "display-mode"}
            {#each THEME_MODES as m (m.id)}
              <MenuItem checked={theme.mode === m.id} onclick={() => theme.setMode(m.id as ThemeMode)}><span class="preset-label">{m.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-theme"}
            {#each displayMenu.themes as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => pickTheme(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            {#if displayMenu.moreLabel}<MenuItem readonly reserve="check"><span class="preset-label">{displayMenu.moreLabel}</span></MenuItem>{/if}
          {:else if sub2 === "display-density"}
            {#each displayMenu.densities as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setDensity(r.id as Density)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-scale"}
            {#each displayMenu.uiScales as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setUiScale(Number(r.id))}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-font"}
            {#each displayMenu.fontScales as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setFontScale(r.id as FontScale)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-lines"}
            {#each displayMenu.listLines as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setListLines(r.id as ListLines)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-radius"}
            {#each displayMenu.radii as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setRadius(Number(r.id))}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "display-motion"}
            {#each displayMenu.motionLevels as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => appearance.setMotion({ level: r.id as MotionLevel })}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            <MenuSeparator />
            <MenuItem readonly reserve="check"><span class="preset-label">{displayMenu.motionSpeedHeading}</span></MenuItem>
            {#each displayMenu.motionSpeeds as r (r.id)}
              <MenuItem checked={r.checked} disabled={displayMenu.motionSpeedDisabled} onclick={() => appearance.setMotion({ speed: r.id as MotionSpeed })}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {/if}
        {:else if sub === "naming-format"}
          {#each formatMenu.groups as g (g.id)}
            {#if sub2 === `format-${g.id}`}
              {#each g.radios as r (r.id)}
                <MenuItem checked={r.checked} onclick={() => pickFormat(g.id, r.id)}><span class="preset-label">{r.label}</span></MenuItem>
              {/each}
            {/if}
          {/each}
        {:else if sub === "encoding-audio"}
          {#if sub2 === "audio-preset"}
            {#each audioMenu.presets as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => pickAudioPreset(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            {#if audioMenu.customLine}<MenuItem readonly checked={true}><span class="preset-label">{audioMenu.customLine}</span></MenuItem>{/if}
          {:else if sub2 === "audio-bitrate"}
            {#each audioMenu.bitrates as r (r.id)}
              <MenuItem checked={r.checked} aria-disabled={audioMenu.bitrateDisabled} onclick={() => pickBitrate(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {/if}
        {:else if sub === "output"}
          {#if sub2 === "output-default"}
            <MenuItem checked={!defaultDir} onclick={() => void cfg.setDefaultOutputPreset(null)}><span class="preset-label">Téléchargements</span></MenuItem>
            {#each defaultChoices as dir (dir)}
              <MenuItem checked={dir === defaultDir} title={dir} onclick={() => void cfg.setDefaultOutputPreset(dir)}><span class="preset-label">{shortPath(dir)}</span></MenuItem>
            {/each}
          {:else if sub2 === "output-exists"}
            {#each EXISTS_OPTIONS as o (o.id)}
              <MenuItem checked={o.id === encoder.onOutputExists} onclick={() => encoder.setOnOutputExists(o.id)}><span class="preset-label">{o.label}</span></MenuItem>
            {/each}
          {/if}
        {:else if sub === "encoding-verify"}
          {#if sub2 === "verify-quality"}
            {#each verifyMenu.qualityRadios as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => pickQuality(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            {#if verifyMenu.qualityNote}<MenuItem readonly reserve="check"><span class="preset-label">{verifyMenu.qualityNote}</span></MenuItem>{/if}
          {:else if sub2 === "verify-size"}
            {#each verifyMenu.sizeRadios as r (r.id)}
              <MenuItem checked={r.checked} onclick={() => pickSizeGuard(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "verify-source"}
            {#each verifyMenu.sourceRadios as r (r.id)}
              <MenuItem checked={r.checked} aria-disabled={verifyMenu.sourceDisabled} onclick={() => pickSourceAction(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            {#if verifyMenu.sourceLine}<MenuItem readonly reserve="check"><span class="preset-label">{verifyMenu.sourceLine}</span></MenuItem>{/if}
          {/if}
        {:else if sub === "library"}
          {#if sub2 === "library-profile"}
            {#each libraryProfiles.items as p (p.id)}
              <MenuItem checked={p.id === libraryProfiles.active} aria-disabled={!!profileSwitchBlocked()} onclick={() => pickLibraryProfile(p.id)}>
                <span class="preset-label">{p.name}</span>
              </MenuItem>
            {/each}
            {#if profileSwitchBlocked()}<MenuItem readonly reserve="check"><span class="preset-label">{profileSwitchBlocked()}</span></MenuItem>{/if}
          {:else if sub2 === "library-review"}
            {#each libraryMenu.reviewRadios as r (r.id)}
              <MenuItem checked={r.checked} aria-disabled={libraryMenu.detailsDisabled} onclick={() => pickLibrary({ review: r.id })}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
          {:else if sub2 === "library-file" && libraryMenu.fileRadios}
            {#each libraryMenu.fileRadios as r (r.id)}
              <MenuItem checked={r.checked} aria-disabled={!!libraryMenu.fileLine?.startsWith("Plus modifiable")} onclick={() => pickLibraryFileMode(r.id)}><span class="preset-label">{r.label}</span></MenuItem>
            {/each}
            {#if libraryMenu.fileLine}<MenuItem readonly reserve="check"><span class="preset-label">{libraryMenu.fileLine}</span></MenuItem>{/if}
          {/if}
        {:else if sub === "detection"}
          {#if sub2 === "detection-key"}
            <MenuItem readonly reserve="check"><span class="preset-label">{detectionMenu.keyLine}</span></MenuItem>
            <MenuItem reserve="check" onclick={() => pick("settings-detection", detectionMenu.keyAnchor)}>
              <span class="preset-label">{detectionMenu.keyEdit.label}</span>
            </MenuItem>
            <MenuItem reserve="check" aria-disabled={detectionMenu.test.disabled} onclick={() => { if (!detectionMenu.test.disabled) void detection.testConnection(); }}>
              <span class="preset-label">{detectionMenu.test.label}</span>
            </MenuItem>
            {#if detectionMenu.testResult}
              <MenuItem readonly reserve="check" class={`menu-result menu-result--${detectionMenu.testResult.tone}`}><span class="preset-label">{detectionMenu.testResult.text}</span></MenuItem>
            {/if}
            <MenuItem reserve="check" aria-disabled={detectionMenu.removeKey.disabled} onclick={() => { if (!detectionMenu.removeKey.disabled) void detection.removeKey(); }}>
              <span class="preset-label">{detectionMenu.removeKey.label}</span>
            </MenuItem>
          {:else if sub2 === "detection-cache"}
            <MenuItem readonly reserve="check"><span class="preset-label">{detectionMenu.cacheLine}</span></MenuItem>
            <MenuItem reserve="check" aria-disabled={detectionMenu.clearCache.disabled} onclick={() => { if (!detectionMenu.clearCache.disabled) void detection.clearCache(); }}>
              <span class="preset-label">{detectionMenu.clearCache.label}</span>
            </MenuItem>
          {:else if sub2 === "detection-history"}
            <MenuItem readonly reserve="check"><span class="preset-label">{detectionMenu.historyLine}</span></MenuItem>
            <MenuItem reserve="check" aria-disabled={detectionMenu.clearHistory.disabled} onclick={() => { if (!detectionMenu.clearHistory.disabled) detectionHistory.clear(); }}>
              <span class="preset-label">{detectionMenu.clearHistory.label}</span>
            </MenuItem>
          {/if}
        {:else if sub === "opensubtitles"}
          {#if sub2 === "os-credentials"}
            <MenuItem readonly reserve="check"><span class="preset-label">{openSubtitlesMenu.credentials.keyLine}</span></MenuItem>
            <MenuItem readonly reserve="check"><span class="preset-label">{openSubtitlesMenu.credentials.userLine}</span></MenuItem>
            <MenuItem readonly reserve="check"><span class="preset-label">{openSubtitlesMenu.credentials.passLine}</span></MenuItem>
            <MenuSeparator />
            <MenuItem reserve="check" onclick={() => pick("settings-opensubtitles", openSubtitlesMenu.anchors.credentials)}>
              <span class="preset-label">{openSubtitlesMenu.credentials.edit.label}</span>
            </MenuItem>
            <MenuItem reserve="check" aria-disabled={openSubtitlesMenu.credentials.test.disabled} onclick={() => { if (!openSubtitlesMenu.credentials.test.disabled) void openSubtitles.testConnection(); }}>
              <span class="preset-label">{openSubtitlesMenu.credentials.test.label}</span>
            </MenuItem>
            {#if openSubtitlesMenu.credentials.testResult}
              <MenuItem readonly reserve="check" class={`menu-result menu-result--${openSubtitlesMenu.credentials.testResult.tone}`}><span class="preset-label">{openSubtitlesMenu.credentials.testResult.text}</span></MenuItem>
            {/if}
          {:else if sub2 === "os-quota"}
            <MenuItem readonly reserve="check"><span class="preset-label">{openSubtitlesMenu.quota.line}</span></MenuItem>
            {#if openSubtitlesMenu.quota.resetLine}<MenuItem readonly reserve="check"><span class="preset-label">{openSubtitlesMenu.quota.resetLine}</span></MenuItem>{/if}
            {#if openSubtitlesMenu.quota.errorLine}<MenuItem readonly reserve="check" class="menu-result menu-result--danger"><span class="preset-label">{openSubtitlesMenu.quota.errorLine}</span></MenuItem>{/if}
            <MenuItem reserve="check" aria-disabled={openSubtitlesMenu.quota.refresh.disabled} onclick={() => { if (!openSubtitlesMenu.quota.refresh.disabled) void openSubtitles.refreshQuota(); }}>
              <span class="preset-label">{openSubtitlesMenu.quota.refresh.label}</span>
            </MenuItem>
          {:else if sub2 === "os-languages"}
            {#each openSubtitlesMenu.languages.rows as l (l.id)}
              <MenuItem checked={l.checked} checkbox aria-disabled={l.disabled} onclick={() => { if (!l.disabled) void openSubtitles.toggleLanguageNow(l.id); }}>
                <span class="preset-label">{l.label}</span>
              </MenuItem>
            {/each}
            <MenuSeparator />
            <MenuItem readonly reserve="check"><span class="preset-label">{openSubtitlesMenu.languages.orderLine}</span></MenuItem>
            <MenuItem reserve="check" onclick={() => pick("settings-opensubtitles", openSubtitlesMenu.anchors.languages)}>
              <span class="preset-label">Changer l'ordre…</span>
            </MenuItem>
          {/if}
        {:else if sub === "discord"}
          {#if sub2 === "discord-control"}
            <MenuItem aria-disabled={discordMenu.start.disabled} onclick={() => runBot("start")}><span class="preset-label">{discordMenu.start.label}</span></MenuItem>
            <MenuItem aria-disabled={discordMenu.stop.disabled} onclick={() => runBot("stop")}><span class="preset-label">{discordMenu.stop.label}</span></MenuItem>
            <MenuItem aria-disabled={discordMenu.restart.disabled} onclick={() => runBot("restart")}><span class="preset-label">{discordMenu.restart.label}</span></MenuItem>
          {:else if sub2 === "discord-notif"}
            {#each discordMenu.notifications as n (n.id)}
              <MenuItem checked={n.checked} checkbox aria-disabled={n.disabled} onclick={() => void toggleDiscordNotif(n.id, !n.checked)}>
                <span class="preset-label">{n.label}</span>
              </MenuItem>
            {/each}
            {#if discordMenu.notifLockedLine}
              <MenuItem readonly reserve="check"><span class="preset-label">{discordMenu.notifLockedLine}</span></MenuItem>
            {/if}
          {/if}
        {/if}
      {/snippet}
    </Menu>
  {/key}
{/if}

<style>
  .menubar { display: flex; align-items: center; align-self: center; gap: 2px; }
  /* Titres de menu : discrets, sans cadre (style barre de menus Windows 11) ; le bouton ghost fournit survol et focus. */
  .menubar :global(.menubar-trigger) {
    min-height: 28px;
    padding: 0 10px;
    border-color: transparent;
    border-radius: var(--r-ctl);
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    white-space: nowrap;
  }
  .menubar-dot {
    display: inline-block;
    width: 6px;
    height: 6px;
    margin-left: 6px;
    border-radius: 50%;
    background: var(--color-accent);
    vertical-align: middle;
  }
  .menubar-dot--danger { background: var(--color-danger); }
  /* Point d'état du bot, devant « Bot Discord ▸ » (portée globale : le menu est rendu hors de ce composant). */
  :global(.menu-dot) { display: inline-block; width: 8px; height: 8px; margin-right: -2px; border-radius: 50%; flex-shrink: 0; }
  /* Pastille dans une entrée de <Menu> (portée globale : le menu est rendu hors de ce composant). */
  :global(.menu-update) {
    margin-left: auto;
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--color-accent-fill);
    color: var(--color-on-accent);
    font-size: var(--fs-2xs);
    font-weight: 700;
    white-space: nowrap;
  }
  /* Sous-menu Presets : libellé tronqué si trop long (la coche et l'icône ont leur colonne dans <MenuItem>). */
  :global(.menu-fly .preset-label) { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Action déjà en cours : atténuée comme une entrée désactivée, mais restée focalisable (le clavier du menu continue de répondre). */
  :global(.menu-fly .menu-item[aria-disabled="true"]) { color: var(--color-text-disabled); }
  :global(.menu-fly .menu-item.menu-result--success:disabled) { color: var(--color-success); }
  :global(.menu-fly .menu-item.menu-result--warning:disabled) { color: var(--color-warning); }
  :global(.menu-fly .menu-item.menu-result--danger:disabled) { color: var(--color-danger); }
  .menubar :global(.menubar-trigger:hover),
  .menubar :global(.menubar-trigger[aria-expanded="true"]) {
    background: color-mix(in srgb, var(--color-text) 8%, transparent);
    color: var(--color-text);
  }
  /* Menu de l'espace affiché : texte plein et trait d'accent court sous le titre (pendant horizontal du liseré du rail). */
  .menubar :global(.menubar-trigger--on) { position: relative; color: var(--color-text); }
  .menubar :global(.menubar-trigger--on::after) {
    content: "";
    position: absolute;
    left: 50%;
    bottom: 1px;
    width: var(--sp-6);
    height: 3px;
    border-radius: 2px;
    background: var(--color-accent);
    translate: -50% 0;
  }
</style>
