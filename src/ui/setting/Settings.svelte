<script lang="ts">
  import Loader from "$components/Loader.svelte";
  import { sidebarCollapsed } from "$lib/stores/app/sidebar.svelte";
  import SidebarToggle from "$components/SidebarToggle.svelte";
  import { onMount, tick } from "svelte";
  import { invoke } from "@tauri-apps/api/core";
  import { downloadDir } from "@tauri-apps/api/path";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { resetEverything } from "$lib/stores/prefs/resetApp";
  import { navMemory } from "$lib/stores/app/nav.svelte";
  import { Check } from "@lucide/svelte";
  import { ask } from "@tauri-apps/plugin-dialog";
  import {
    Monitor,
    Cpu,
    FolderOpen,
    MessageSquare,
    Bot,
    ArrowLeftRight,
    Wifi,
    Bell,
    Keyboard,
    Info,
  } from "@lucide/svelte";

  import AppearanceTab from "./AppearanceTab.svelte";
  import NotificationsTab from "./NotificationsTab.svelte";
  import FfmpegTab from "./FfmpegTab.svelte";
  import PresetsTab from "./PresetsTab.svelte";
  import OutputExistsGroup from "./OutputExistsGroup.svelte";
  import DiscordTab from "./DiscordTab.svelte";
  import BotTab from "./BotTab.svelte";
  import ConfigTransfer from "./ConfigTransfer.svelte";
  import ShortcutsTab from "./ShortcutsTab.svelte";
  import AboutTab from "./AboutTab.svelte";
  import SettingsSearch from "./SettingsSearch.svelte";
  import { searchSettings, type SettingsEntry } from "$lib/stores/prefs/settingsIndex";
  import { highlight } from "$lib/searchHighlight";
  import { windows } from "$lib/stores/app/windows.svelte";
  import { canLeaveBot as botMayLeave, switchGuarded } from "$lib/stores/app/botGuard";

  // ── Types ──────────────────────────────────────────────────────────────────

  type TabId = "appearance" | "notifications" | "ffmpeg" | "presets" | "discord" | "transfer" | "shortcuts" | "about";
  type DiscordSubTab = "bot" | "notifs";

  type FieldDef = { id: string; label: string; default?: boolean };

  type EffectiveConfig = {
    ffmpeg_path: string;
    dark_mode: boolean;
    discord_token_set: boolean;
    discord_log_channel_id: string;
    discord_cmd_channel_id: string;
    discord_enabled: boolean;
    discord_notify_start: boolean;
    discord_notify_file_done: boolean;
    discord_notify_summary: boolean;
    discord_notify_error: boolean;
    discord_notify_progress: boolean;
    discord_progress_interval: number;
  };

  type SavedConfig = {
    ffmpeg_path: string;
    dark_mode: boolean;
    discord_bot_token: string;
    discord_log_channel_id: string;
    discord_cmd_channel_id: string;
    discord_enabled: boolean;
    discord_notify_start: boolean;
    discord_notify_file_done: boolean;
    discord_notify_summary: boolean;
    discord_notify_error: boolean;
    discord_notify_progress: boolean;
    discord_progress_interval: number;
    nav_layout: "vertical" | "horizontal";
    inner_nav_layout: "vertical" | "horizontal";
    discord_fields: Record<string, string[]>;
    discord_custom_notes: Record<string, string>;
    output_dir_presets: string[];
    default_output_dir: string;
    discord_bot_stopped: boolean;
    /** ID Discord (chaîne de chiffres) de l'utilisateur / du rôle à mentionner. */
    discord_mention_user_id: string;
    discord_mention_role_id: string;
    discord_mention_on_error: boolean;
    discord_mention_on_summary: boolean;
    /** IDs Discord (snowflakes) en chaînes : un snowflake dépasse 2^53. */
    allowed_user_ids: string[];
    restrict_access: boolean;
  };

  type FfmpegCheckResult = {
    path: string;
    exists: boolean;
    executable: boolean;
    version: string | null;
  };

  // ── Constantes UI ──────────────────────────────────────────────────────────

  type TabDef = { id: TabId; label: string; icon: any; desc: string };
  type GroupDef = { label: string; tabs: TabDef[] };

  const GROUPS: GroupDef[] = [
    {
      label: "Application",
      tabs: [
        { id: "appearance", label: "Apparence", icon: Monitor,     desc: "Thème · animations"  },
        { id: "notifications", label: "Notifications", icon: Bell, desc: "Bulles · position · durée" },
        { id: "ffmpeg",    label: "FFmpeg",    icon: Cpu,          desc: "Binaire · version"   },
        { id: "presets",   label: "Chemins",   icon: FolderOpen,   desc: "Dossiers de sortie"  },
        { id: "shortcuts", label: "Raccourcis", icon: Keyboard,    desc: "Touches · bindings"  },
      ],
    },
    {
      label: "Intégrations",
      tabs: [
        { id: "discord",   label: "Discord",   icon: MessageSquare, desc: "Bot · notifications" },
      ],
    },
    {
      label: "Système",
      tabs: [
        { id: "transfer",  label: "Transfert",     icon: ArrowLeftRight, desc: "Export · Import"   },
        { id: "about",     label: "À propos",      icon: Info,           desc: "Version · mises à jour" },
      ],
    },
  ];

  // Flat list for convenience (used in content rendering)
  const TABS = GROUPS.flatMap((g) => g.tabs);

  // Discord sub-navigation
  const DISCORD_SUBTABS: { id: DiscordSubTab; label: string; icon: any }[] = [
    { id: "bot",   label: "Connexion",     icon: Wifi },
    { id: "notifs", label: "Notifications", icon: Bell },
  ];

  const NOTIF_ROWS: Array<{
    key: keyof SavedConfig;
    notifType: string;
    label: string;
    desc: string;
    icon: string;
    embedTitle: string;
  }> = [
    {
      key: "discord_notify_start",
      notifType: "start",
      label: "Début d'encodage",
      desc: "Envoi au démarrage",
      icon: "🎬",
      embedTitle: "🎬 Encodage démarré",
    },
    {
      key: "discord_notify_file_done",
      notifType: "file_done",
      label: "Fichier terminé",
      desc: "Après chaque fichier",
      icon: "✅",
      embedTitle: "✅ Fichier encodé",
    },
    {
      key: "discord_notify_progress",
      notifType: "progress",
      label: "Progression",
      desc: "Mise à jour périodique",
      icon: "📈",
      embedTitle: "📈 Encodage en cours",
    },
    {
      key: "discord_notify_summary",
      notifType: "summary",
      label: "Résumé global",
      desc: "Bilan de session",
      icon: "🏁",
      embedTitle: "✅ Encodage terminé",
    },
    {
      key: "discord_notify_error",
      notifType: "error",
      label: "Erreur d'encodage",
      desc: "En cas d'échec",
      icon: "⚠️",
      embedTitle: "❌ Erreur d'encodage",
    },
  ];

  // ── État ───────────────────────────────────────────────────────────────────

  let activeTab = $state<TabId>(navMemory.settings as TabId);
  $effect(() => { navMemory.settings = activeTab; });
  let discordSubTab = $state<DiscordSubTab>(navMemory.settingsDiscord as DiscordSubTab);
  $effect(() => { navMemory.settingsDiscord = discordSubTab; });
  let saving = $state(false);
  let testing = $state(false);
  let testResult = $state<"ok" | "error" | null>(null);
  let testMessage = $state<string | null>(null);
  let effective = $state<EffectiveConfig | null>(null);
  // Chemin FFmpeg tel que sauvegardé (le champ `form` est modifié en direct).
  let savedFfmpegPath = $state("");

  async function refreshEffective() {
    try { effective = await invoke<EffectiveConfig>("get_effective_config"); } catch { /* garde l'ancien état */ }
  }

  let form = $state<SavedConfig>({
    ffmpeg_path: "",
    dark_mode: true,
    discord_bot_token: "",
    discord_log_channel_id: "",
    discord_cmd_channel_id: "",
    discord_enabled: false,
    discord_notify_start: true,
    discord_notify_file_done: true,
    discord_notify_summary: true,
    discord_notify_error: true,
    discord_notify_progress: false,
    discord_progress_interval: 30,
    discord_fields: {},
    discord_custom_notes: {},
    output_dir_presets: [],
    default_output_dir: "",
    discord_bot_stopped: false,
    discord_mention_user_id: "",
    discord_mention_role_id: "",
    discord_mention_on_error: false,
    discord_mention_on_summary: false,
    allowed_user_ids: [],
    restrict_access: false,
    nav_layout: "horizontal",
    inner_nav_layout: "vertical",
  });

  // Une variable d'environnement agit quand la valeur effective diffère de la valeur
  // sauvegardée : FFmpeg est toujours surchargé, Discord n'est repris que si le champ est vide.
  const envSource = $derived({
    ffmpeg: !!effective?.ffmpeg_path && effective.ffmpeg_path !== savedFfmpegPath,
    token: !!effective?.discord_token_set && !form.discord_bot_token,
    cmd: !!effective?.discord_cmd_channel_id && !form.discord_cmd_channel_id,
    log: !!effective?.discord_log_channel_id && !form.discord_log_channel_id,
  });
  let confirmReset = $state(false);
  let catalog = $state<Record<string, FieldDef[]>>({});

  let textareaRefs = $state<Record<string, HTMLTextAreaElement>>({});


  // ── FFmpeg live check ──────────────────────────────────────────────────────

  let ffmpegCheck = $state<FfmpegCheckResult | null>(null);
  let ffmpegChecking = $state(false);
  let ffmpegCheckTimer: ReturnType<typeof setTimeout> | null = null;

  async function runFfmpegCheck(path: string) {
    ffmpegChecking = true;
    try {
      ffmpegCheck = await invoke<FfmpegCheckResult>("check_ffmpeg", { path });
    } catch {
      ffmpegCheck = null;
    } finally {
      ffmpegChecking = false;
    }
  }

  function scheduleFfmpegCheck(path: string) {
    if (ffmpegCheckTimer) clearTimeout(ffmpegCheckTimer);
    ffmpegCheckTimer = setTimeout(() => runFfmpegCheck(path), 500);
  }

  $effect(() => {
    if (activeTab === "ffmpeg") runFfmpegCheck(form.ffmpeg_path);
  });

  // ── Chargement ─────────────────────────────────────────────────────────────

  async function loadSettings() {
    try {
      const [rawSaved, eff, cat] = await Promise.all([
        invoke<Record<string, any>>("load_config"),
        invoke<EffectiveConfig>("get_effective_config"),
        invoke<Record<string, FieldDef[]>>("get_discord_field_catalog"),
      ]);
      const g = (snake: string, camel: string) =>
        rawSaved[snake] ?? rawSaved[camel];

      form = {
        ...form,
        ffmpeg_path: g("ffmpeg_path", "ffmpegPath") ?? form.ffmpeg_path,
        dark_mode: g("dark_mode", "darkMode") ?? form.dark_mode,
        discord_bot_token:
          g("discord_bot_token", "discordBotToken") ?? form.discord_bot_token,
        discord_log_channel_id:
          g("discord_log_channel_id", "discordLogChannelId") ??
          form.discord_log_channel_id,
        discord_cmd_channel_id:
          g("discord_cmd_channel_id", "discordCmdChannelId") ??
          form.discord_cmd_channel_id,
        discord_enabled:
          g("discord_enabled", "discordEnabled") ?? form.discord_enabled,
        discord_notify_start:
          g("discord_notify_start", "discordNotifyStart") ??
          form.discord_notify_start,
        discord_notify_file_done:
          g("discord_notify_file_done", "discordNotifyFileDone") ??
          form.discord_notify_file_done,
        discord_notify_summary:
          g("discord_notify_summary", "discordNotifySummary") ??
          form.discord_notify_summary,
        discord_notify_error:
          g("discord_notify_error", "discordNotifyError") ??
          form.discord_notify_error,
        discord_notify_progress:
          g("discord_notify_progress", "discordNotifyProgress") ??
          form.discord_notify_progress,
        discord_progress_interval:
          g("discord_progress_interval", "discordProgressInterval") ??
          form.discord_progress_interval,
        discord_fields:
          g("discord_fields", "discordFields") ?? form.discord_fields,
        discord_custom_notes:
          g("discord_custom_notes", "discordCustomNotes") ??
          form.discord_custom_notes,
        output_dir_presets:
          g("output_dir_presets", "outputDirPresets") ??
          form.output_dir_presets,
        default_output_dir:
          g("default_output_dir", "defaultOutputDir") ??
          form.default_output_dir,
        discord_bot_stopped:
          g("discord_bot_stopped", "discordBotStopped") ??
          form.discord_bot_stopped,
        discord_mention_user_id:
          g("discord_mention_user_id", "discordMentionUserId") ??
          form.discord_mention_user_id,
        discord_mention_role_id:
          g("discord_mention_role_id", "discordMentionRoleId") ??
          form.discord_mention_role_id,
        discord_mention_on_error:
          g("discord_mention_on_error", "discordMentionOnError") ??
          form.discord_mention_on_error,
        discord_mention_on_summary:
          g("discord_mention_on_summary", "discordMentionOnSummary") ??
          form.discord_mention_on_summary,
        allowed_user_ids: (
          g("allowed_user_ids", "allowedUserIds") ?? form.allowed_user_ids
        ).map(String),
        restrict_access:
          g("restrict_access", "restrictAccess") ?? form.restrict_access,
        nav_layout: "horizontal",
        inner_nav_layout:
          g("inner_nav_layout", "innerNavLayout") ?? form.inner_nav_layout,
      };

      // Types jamais configurés : champs par défaut du catalogue (mêmes que ceux du backend).
      for (const row of NOTIF_ROWS) {
        if (!form.discord_fields[row.notifType]) {
          form.discord_fields[row.notifType] = (cat[row.notifType] ?? [])
            .filter((f) => f.default !== false)
            .map((f) => f.id);
        }
      }
      form.discord_fields = { ...form.discord_fields };

      effective = eff;
      savedFfmpegPath = form.ffmpeg_path;
      catalog = { ...cat };

      if (form.output_dir_presets.length === 0) {
        try {
          const dl = await downloadDir();
          if (dl) await persistPresets([dl]);
        } catch {
          /* pas critique */
        }
      }
    } catch (e) {
      encoder.log(`Erreur chargement config : ${e}`, "error");
    }
  }

  // ── Sauvegarde ─────────────────────────────────────────────────────────────

  function buildConfigPayload(
    overridePresets?: string[],
    overrideDefaultOutputDir?: string,
  ) {
    return {
      ffmpeg_path: form.ffmpeg_path,
      dark_mode: form.dark_mode,
      discord_bot_token: form.discord_bot_token,
      discord_log_channel_id: form.discord_log_channel_id,
      discord_cmd_channel_id: form.discord_cmd_channel_id,
      discord_enabled: form.discord_enabled,
      discord_notify_start: form.discord_notify_start,
      discord_notify_file_done: form.discord_notify_file_done,
      discord_notify_summary: form.discord_notify_summary,
      discord_notify_error: form.discord_notify_error,
      discord_notify_progress: form.discord_notify_progress,
      discord_progress_interval: form.discord_progress_interval,
      discord_fields: form.discord_fields,
      discord_custom_notes: form.discord_custom_notes,
      output_dir_presets: overridePresets ?? form.output_dir_presets,
      default_output_dir: overrideDefaultOutputDir !== undefined
        ? overrideDefaultOutputDir
        : form.default_output_dir,
      discord_bot_stopped: form.discord_bot_stopped,
      discord_mention_user_id: form.discord_mention_user_id,
      discord_mention_role_id: form.discord_mention_role_id,
      discord_mention_on_error: form.discord_mention_on_error,
      discord_mention_on_summary: form.discord_mention_on_summary,
      allowed_user_ids: form.allowed_user_ids,
      restrict_access: form.restrict_access,
      nav_layout: "horizontal", // navigation verticale supprimée : champ conservé pour la compatibilité du fichier de config
      inner_nav_layout: form.inner_nav_layout,
    };
  }

  async function save() {
    saving = true;
    try {
      await invoke("save_config", { config: buildConfigPayload() });
      encoder.innerNavLayout = form.inner_nav_layout;
      savedFfmpegPath = form.ffmpeg_path;
      effective = await invoke<EffectiveConfig>("get_effective_config");
      encoder.log("Configuration sauvegardée", "success");
      window.dispatchEvent(new CustomEvent("rencodex:config-saved"));
    } catch (e) {
      encoder.log(`Erreur sauvegarde : ${e}`, "error");
    } finally {
      saving = false;
    }
  }

  // ── Réinitialisation ───────────────────────────────────────────────────────

  /** Remise à zéro totale (confirmation en deux clics) : efface tout puis redémarre l'application. */
  let resetting = $state(false);

  async function handleReset() {
    if (resetting) return;
    if (!confirmReset) {
      confirmReset = true;
      setTimeout(() => (confirmReset = false), 5000);
      return;
    }
    confirmReset = false;
    resetting = true;
    try {
      await resetEverything(); // redémarre l'application en cas de succès
    } catch (e) {
      resetting = false;
      encoder.log(`Erreur remise à zéro complète : ${e}`, "error");
    }
  }

  // ── Test Discord ───────────────────────────────────────────────────────────

  /** Envoie un exemple de chaque type de notification activé, avec la configuration affichée. */
  async function testDiscord() {
    testing = true;
    testResult = null;
    testMessage = null;
    const types = NOTIF_ROWS.filter((r) => form[r.key] as boolean).map((r) => r.notifType);
    let sent = 0;
    try {
      for (const notifType of types) {
        await invoke("send_discord_test_notification", {
          botToken: form.discord_bot_token,
          logChannelId: form.discord_log_channel_id,
          notifType,
          fields: form.discord_fields[notifType] ?? [],
          note: form.discord_custom_notes[notifType] ?? "",
        });
        sent++;
      }
      testResult = "ok";
      testMessage = `${sent} exemple${sent > 1 ? "s" : ""} envoyé${sent > 1 ? "s" : ""} dans le salon de logs.`;
      encoder.log(`Test Discord : ${testMessage}`, "success");
    } catch (e) {
      testResult = "error";
      testMessage = sent > 0 ? `${sent} exemple${sent > 1 ? "s" : ""} envoyé${sent > 1 ? "s" : ""}, puis : ${e}` : String(e);
      encoder.log(`Erreur Discord : ${e}`, "error");
    } finally {
      testing = false;
      setTimeout(() => (testResult = null), 4000);
    }
  }

  // ── Helpers Discord ────────────────────────────────────────────────────────

  function toggleField(notifType: string, fieldId: string) {
    const current = form.discord_fields[notifType] ?? [];
    form.discord_fields[notifType] = current.includes(fieldId)
      ? current.filter((id) => id !== fieldId)
      : [...current, fieldId];
    form.discord_fields = { ...form.discord_fields };
  }

  function toggleAllFields(notifType: string, enable: boolean) {
    form.discord_fields[notifType] = enable
      ? (catalog[notifType] ?? []).map((f) => f.id)
      : [];
    form.discord_fields = { ...form.discord_fields };
  }

  function insertVariable(notifType: string, variable: string) {
    const current = form.discord_custom_notes[notifType] ?? "";
    const el = textareaRefs[notifType];

    if (!el) {
      form.discord_custom_notes[notifType] = current + variable;
      form.discord_custom_notes = { ...form.discord_custom_notes };
      return;
    }

    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    form.discord_custom_notes[notifType] =
      current.slice(0, start) + variable + current.slice(end);
    form.discord_custom_notes = { ...form.discord_custom_notes };

    const cursorPos = start + variable.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(cursorPos, cursorPos);
    });
  }

  // ── Helpers Presets ────────────────────────────────────────────────────────

  async function persistPresets(presets: string[], nextDefault?: string) {
    form.output_dir_presets = presets;
    if (nextDefault !== undefined) form.default_output_dir = nextDefault;
    try {
      await invoke("save_config", {
        config: buildConfigPayload(presets, nextDefault),
      });
      window.dispatchEvent(new CustomEvent("rencodex:config-saved"));
    } catch (e) {
      encoder.log(`Erreur sauvegarde presets : ${e}`, "error");
    }
  }

  async function addPreset(path: string) {
    if (!path || form.output_dir_presets.includes(path)) return;
    await persistPresets([...form.output_dir_presets, path]);
  }

  async function removePreset(path: string) {
    // Si on supprime le chemin actuellement défini comme dossier par défaut,
    // on efface aussi ce défaut — sinon la config pointerait vers un chemin
    // qui n'est même plus dans la liste des presets.
    const nextDefault = form.default_output_dir === path ? "" : undefined;
    await persistPresets(
      form.output_dir_presets.filter((p) => p !== path),
      nextDefault,
    );
  }

  async function setDefaultOutputPreset(path: string | null) {
    const value = path ?? "";
    form.default_output_dir = value;
    try {
      await invoke("save_config", {
        config: buildConfigPayload(undefined, value),
      });
      window.dispatchEvent(new CustomEvent("rencodex:config-saved"));
      encoder.log(
        value
          ? `Dossier de sortie par défaut : ${value}`
          : "Dossier de sortie par défaut réinitialisé (Téléchargements)",
        "info",
      );
    } catch (e) {
      encoder.log(`Erreur sauvegarde du dossier par défaut : ${e}`, "error");
    }
  }

  // ── Init ───────────────────────────────────────────────────────────────────

  // ── Garde-fou : modifications du bot non sauvegardées ───────────────────────
  // BotTab se démonte quand on change d'onglet ; ses champs seraient perdus.
  let botDirty = $state(false);

  /**
   * true = on peut quitter l'onglet Bot (rien à perdre, ou l'utilisateur a confirmé). Même garde pour le changement
   * d'onglet ET pour la fermeture / le remplacement de la fenêtre (enregistrée ci-dessous, voir windows.svelte.ts).
   */
  const canLeaveBot = (): Promise<boolean> =>
    botMayLeave({ dirty: botDirty, tab: activeTab, sub: discordSubTab }, () =>
      ask("Des modifications du bot Discord ne sont pas sauvegardées. Quitter quand même ?", {
        title: "Modifications non sauvegardées",
        kind: "warning",
        okLabel: "Quitter",
        cancelLabel: "Rester",
      }),
    );

  async function selectTab(id: TabId) {
    activeTab = await switchGuarded(activeTab, id, canLeaveBot);
  }

  async function selectDiscordSub(id: DiscordSubTab) {
    discordSubTab = await switchGuarded(discordSubTab, id, canLeaveBot);
  }

  // Garde de la fenêtre Paramètres : seule garde de l'app (Discord › Connexion). Désinscrite au démontage ; `canLeaveBot`
  // est passée à `unregisterGuard` pour ne retirer que la garde de CETTE instance (remontage de la page).
  onMount(() => {
    windows.registerGuard("settings", canLeaveBot);
    return () => windows.unregisterGuard("settings", canLeaveBot);
  });

  // ── Recherche globale : navigation + surlignage ─────────────────────────────
  let contentEl = $state<HTMLDivElement | null>(null);

  async function goToEntry(e: SettingsEntry) {
    if ((e.tab !== activeTab || (e.sub && e.sub !== discordSubTab)) && !(await canLeaveBot())) return;
    activeTab = e.tab;
    if (e.sub) discordSubTab = e.sub;
    await tick();
    highlight(
      () => contentEl?.querySelector<HTMLElement>(".content-inner, .discord-content"),
      e.anchor ?? e.label,
    );
  }

  onMount(() => loadSettings());
</script>

<div
  class="page-root"
  class:page-root--horizontal={encoder.innerNavLayout === "horizontal"}
>
  <!-- ── Sidebar ──────────────────────────────────────────────────────────── -->
  <aside class="sidebar" class:sidebar--collapsed={sidebarCollapsed(encoder.innerNavLayout)}>
    <div class="sidebar-header">
      <span class="sidebar-title">Paramètres</span>
      <span class="sidebar-sub">Config · Outils</span>
      <SidebarToggle />
    </div>

    <nav class="sidebar-nav" aria-label="Navigation paramètres">
      {#each GROUPS as group, gi}
        {#if gi > 0}
          <div class="nav-sep" aria-hidden="true"></div>
        {/if}
        <div class="nav-group-label">{group.label}</div>
        {#each group.tabs as tab}
          <button
            type="button"
            onclick={() => selectTab(tab.id)}
            class="nav-item {activeTab === tab.id ? 'nav-item--active' : ''}"
            aria-label={tab.label}
            title={sidebarCollapsed(encoder.innerNavLayout) ? tab.label : undefined}
            aria-current={activeTab === tab.id ? "page" : undefined}
          >
            <div class="nav-item-icon">
              <tab.icon class="w-3.5 h-3.5" />
            </div>
            <div class="nav-item-text">
              <span class="nav-item-label">{tab.label}</span>
              <span class="nav-item-desc">{tab.desc}</span>
            </div>
            {#if activeTab === tab.id}
              <div class="nav-item-indicator" aria-hidden="true"></div>
            {/if}
          </button>
        {/each}
      {/each}
    </nav>

    <div class="sidebar-footer">
      <button
        onclick={save}
        disabled={saving}
        class="save-btn"
        title="Sauvegarder les paramètres"
        aria-label={saving
          ? "Sauvegarde en cours"
          : "Sauvegarder les paramètres"}
      >
        {#if saving}
          <Loader size={12} />
          <span class="collapsible-label">Sauvegarde…</span>
        {:else}
          <Check class="w-3.5 h-3.5" />
          <span class="collapsible-label">Sauvegarder</span>
        {/if}
      </button>
    </div>
  </aside>

  <!-- ── Content panel ────────────────────────────────────────────────────── -->
  <div class="content-panel" bind:this={contentEl}>
    <SettingsSearch search={(q) => searchSettings(q)} onSelect={goToEntry} />

    {#if activeTab === "discord"}
      <!-- Discord hors de content-inner pour pouvoir remplir la hauteur -->
      <div class="discord-shell">
        <nav class="discord-subnav" aria-label="Sections Discord">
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
        <div class="discord-content" data-anchor-root>
          {#if discordSubTab === "bot"}
            <BotTab
              discordEnabled={form.discord_enabled}
              discordBotToken={form.discord_bot_token}
              discordCmdChannelId={form.discord_cmd_channel_id}
              discordLogChannelId={form.discord_log_channel_id}
              discordBotStopped={form.discord_bot_stopped}
              allowedUserIds={form.allowed_user_ids}
              restrictAccess={form.restrict_access}
              envToken={envSource.token}
              envCmd={envSource.cmd}
              envLog={envSource.log}
              onDirtyChange={(d) => (botDirty = d)}
              onAccessChange={(ids, restrict) => {
                form.allowed_user_ids = ids;
                form.restrict_access = restrict;
              }}
              onConfigChange={(token, cmdChannelId, logChannelId, enabled, botStopped) => {
                form.discord_bot_token = token;
                form.discord_cmd_channel_id = cmdChannelId;
                form.discord_log_channel_id = logChannelId;
                form.discord_enabled = enabled;
                form.discord_bot_stopped = botStopped;
                void refreshEffective();
              }}
            />
          {:else}
            <DiscordTab
              bind:form
              {effective}
              {catalog}
              {testing}
              {testResult}
              {testMessage}
              onTestDiscord={testDiscord}
              onToggleField={toggleField}
              onToggleAllFields={toggleAllFields}
              onInsertVariable={insertVariable}
              bind:textareaRefs
            />
          {/if}
        </div>
      </div>
    {:else}
      <div class="content-inner" data-anchor-root>
        {#if activeTab === "appearance"}
          <AppearanceTab
            {form}
            {confirmReset}
            {resetting}
            onReset={handleReset}
            onResetPartDone={loadSettings}
            onSave={save}
          />
        {:else if activeTab === "notifications"}
          <NotificationsTab />
        {:else if activeTab === "ffmpeg"}
          <FfmpegTab
            bind:ffmpegPath={form.ffmpeg_path}
            envOverride={envSource.ffmpeg}
            {ffmpegCheck}
            {ffmpegChecking}
            onInput={(path) => scheduleFfmpegCheck(path)}
            onBrowse={(path) => {
              form.ffmpeg_path = path;
              runFfmpegCheck(path);
            }}
          />
        {:else if activeTab === "presets"}
          <PresetsTab
            presets={form.output_dir_presets}
            defaultPath={form.default_output_dir}
            onAdd={addPreset}
            onRemove={removePreset}
            onSetDefault={setDefaultOutputPreset}
          />
          <div class="paths-extra"><OutputExistsGroup /></div>
        {:else if activeTab === "shortcuts"}
          <ShortcutsTab />
        {:else if activeTab === "transfer"}
          <div class="transfer-wrapper">
            <header class="transfer-page-header">
              <h2 class="transfer-page-title">Transfert de configuration</h2>
              <p class="transfer-page-desc">
                Exportez ou importez la configuration complète pour synchroniser RencodeX entre plusieurs machines.
              </p>
            </header>
            <ConfigTransfer onImported={loadSettings} />
          </div>
        {:else if activeTab === "about"}
          <AboutTab />
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  /* ── Layout ──────────────────────────────────────────────────────────────── */

  .page-root {
    display: flex;
    height: 100%;
    overflow: hidden;
    background: var(--color-surface);
  }

  /* ── Sidebar ─────────────────────────────────────────────────────────────── */

  .sidebar {
    width: 200px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    background: var(--color-panel);
    border-right: 1px solid var(--color-border);
    overflow: hidden;
  }

  .sidebar-header {
    padding: 20px 16px 14px;
    border-bottom: 1px solid var(--color-border);
    flex-shrink: 0;
  }

  .sidebar-title {
    display: block;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-md);
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
  }

  .sidebar-sub {
    display: block;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    margin-top: 2px;
  }

  .sidebar-nav {
    flex: 1;
    display: flex;
    flex-direction: column;
    padding: 8px 0;
    gap: 1px;
    overflow-y: auto;
  }

  .sidebar-footer {
    padding: 12px;
    border-top: 1px solid var(--color-border);
    flex-shrink: 0;
  }

  /* ── Nav items ───────────────────────────────────────────────────────────── */

  .nav-item {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 14px;
    min-height: 48px;
    width: 100%;
    background: transparent;
    border: none;
    border-left: 2px solid transparent;
    cursor: pointer;
    text-align: left;
    transition:
      background calc(0.12s * var(--motion-scale, 1)),
      border-color calc(0.12s * var(--motion-scale, 1));
  }

  .nav-item:hover {
    background: color-mix(in srgb, var(--color-accent) 6%, transparent);
  }

  .nav-item--active {
    background: color-mix(in srgb, var(--color-accent) 10%, transparent);
    border-left-color: var(--color-accent);
  }

  .nav-item-icon {
    color: var(--color-subtext);
    flex-shrink: 0;
    display: flex;
    align-items: center;
  }
  .nav-item--active .nav-item-icon {
    color: var(--color-accent);
  }

  .nav-item-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .nav-item-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    color: var(--color-subtext);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .nav-item--active .nav-item-label {
    color: var(--color-text);
  }

  .nav-item-desc {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-subtext2);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .nav-item-indicator {
    position: absolute;
    right: 0;
    top: 50%;
    transform: translateY(-50%);
    width: 3px;
    height: 16px;
    border-radius: 2px 0 0 2px;
    background: var(--color-accent);
  }

  /* ── Save button ─────────────────────────────────────────────────────────── */

  .save-btn {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 8px 12px;
    border-radius: var(--radius-sm);
    background: color-mix(in srgb, var(--color-accent) 15%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 30%, transparent);
    color: var(--color-accent);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 500;
    cursor: pointer;
    transition:
      background calc(0.15s * var(--motion-scale, 1)),
      border-color calc(0.15s * var(--motion-scale, 1));
  }

  .save-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--color-accent) 22%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 45%, transparent);
  }

  .save-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  /* ── Nav groups ──────────────────────────────────────────────────────────── */

  .nav-sep {
    height: 1px;
    background: var(--color-border);
    margin: 6px 14px;
    opacity: 0.6;
  }

  .nav-group-label {
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--color-subtext2);
    padding: 8px 14px 3px;
  }

  /* ── Discord shell ────────────────────────────────────────────────────────── */

  .discord-shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }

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

  .discord-content {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
  }

  /* ── Content panel ────────────────────────────────────────────────────────────────────── */

  .content-panel {
    flex: 1 1 0;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  /* Onglets normaux : scroll + centrage */
  .content-inner {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
    width: 100%;
  }




  /* ── Transfer tab wrapper ────────────────────────────────────────────────── */

  .transfer-wrapper {
    padding: 28px 32px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .transfer-page-header {
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border);
    margin-bottom: 4px;
  }

  .transfer-page-title {
    font-size: var(--fs-lg);
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--color-text);
    margin: 0 0 6px;
  }

  .transfer-page-desc {
    font-size: var(--fs-sm);
    color: var(--color-subtext);
    margin: 0;
    max-width: 420px;
    line-height: 1.6;
  }

  /* ── Layout horizontal ──────────────────────────────────────────────────── */

  .page-root--horizontal {
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  .page-root--horizontal .sidebar {
    width: 100%;
    height: auto;
    flex-direction: row;
    align-items: center;
    border-right: none;
    border-bottom: 1px solid var(--color-border);
    padding: 0 12px;
    gap: 0;
    overflow-x: auto;
    overflow-y: visible;
    flex-shrink: 0;
  }

  .page-root--horizontal .sidebar-header,
  .page-root--horizontal .sidebar-footer {
    display: none;
  }

  .page-root--horizontal .sidebar-nav {
    flex-direction: row;
    padding: 0;
    gap: 2px;
    overflow: visible;
    flex: 1;
    justify-content: center;
  }

  .page-root--horizontal .nav-item {
    flex-direction: row;
    min-height: 36px;
    width: auto;
    padding: 6px 14px;
    gap: 6px;
    border-left: none;
    border-bottom: none;
    border-radius: var(--radius-sm);
    white-space: nowrap;
  }

  .page-root--horizontal .nav-item--active {
    border-left-color: transparent;
  }
  .page-root--horizontal .nav-item-indicator {
    display: none;
  }

  .page-root--horizontal .nav-item-text {
    flex-direction: row;
    align-items: center;
    gap: 6px;
  }

  .page-root--horizontal .nav-item-desc {
    display: none;
  }

  .page-root--horizontal .content-panel {
    flex: 1 1 0;
    min-height: 0;
    min-width: 0;
    overflow-y: auto;
  }

  .page-root--horizontal .content-panel > *,
  .page-root--horizontal .content-inner {
    width: 100%;
  }
  .paths-extra { padding: 0 32px 40px; }
</style>