// ─────────────────────────────────────────────────────────────────────────────
// settingsConfig.svelte.ts — configuration persistée (`load_config` / `save_config`) partagée par les fenêtres
// Paramètres qui l'éditent : FFmpeg, Chemins, Discord, Transfert (et Apparence pour son rechargement).
//
// Avant (1/3) cette logique vivait dans la page `Settings.svelte` (coquille à barre latérale, supprimée au 2/3).
// Elle est déplacée ici À L'IDENTIQUE : mêmes commandes Tauri, mêmes payloads, mêmes messages. Chaque fenêtre
// appelle `load()` à son montage ; l'état est partagé (une seule fenêtre est ouverte à la fois).
// ─────────────────────────────────────────────────────────────────────────────

import { invoke } from "@tauri-apps/api/core";
import { downloadDir } from "@tauri-apps/api/path";
import { encoder } from "#lib/stores/encoder.svelte";
import { notice } from "#lib/stores/app/notice.svelte";

export type FieldDef = { id: string; label: string; default?: boolean };

export type EffectiveConfig = {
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

export type SavedConfig = {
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
  discord_fields: Record<string, string[]>;
  discord_custom_notes: Record<string, string>;
  output_dir_presets: string[];
  default_output_dir: string;
  /** Fonction « Encodage » du bot coupée : ni messages, ni commandes. */
  discord_encoding_off: boolean;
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

export type FfmpegCheckResult = {
  path: string;
  exists: boolean;
  executable: boolean;
  version: string | null;
};

export const NOTIF_ROWS: Array<{
  key: keyof SavedConfig;
  notifType: string;
  label: string;
  desc: string;
  icon: string;
  embedTitle: string;
}> = [
  { key: "discord_notify_start", notifType: "start", label: "Début d'encodage", desc: "Envoi au démarrage", icon: "🎬", embedTitle: "🎬 Encodage démarré" },
  { key: "discord_notify_file_done", notifType: "file_done", label: "Fichier terminé", desc: "Après chaque fichier", icon: "✅", embedTitle: "✅ Fichier encodé" },
  { key: "discord_notify_progress", notifType: "progress", label: "Progression", desc: "Mise à jour périodique", icon: "📈", embedTitle: "📈 Encodage en cours" },
  { key: "discord_notify_summary", notifType: "summary", label: "Résumé global", desc: "Bilan de session", icon: "🏁", embedTitle: "✅ Encodage terminé" },
  { key: "discord_notify_error", notifType: "error", label: "Erreur d'encodage", desc: "En cas d'échec", icon: "⚠️", embedTitle: "❌ Erreur d'encodage" },
];

function defaultForm(): SavedConfig {
  return {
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
    discord_encoding_off: false,
    discord_bot_stopped: false,
    discord_mention_user_id: "",
    discord_mention_role_id: "",
    discord_mention_on_error: false,
    discord_mention_on_summary: false,
    allowed_user_ids: [],
    restrict_access: false,
    nav_layout: "horizontal",
  };
}

class SettingsConfig {
  form = $state<SavedConfig>(defaultForm());
  effective = $state<EffectiveConfig | null>(null);
  catalog = $state<Record<string, FieldDef[]>>({});
  /** Chemin FFmpeg tel que sauvegardé (le champ `form` est modifié en direct). */
  savedFfmpegPath = $state("");

  saving = $state(false);

  testing = $state(false);
  testResult = $state<"ok" | "error" | null>(null);
  testMessage = $state<string | null>(null);
  /** Le dernier test global a échoué (le message reste affiché après `testResult`). */
  testFailed = $state(false);

  ffmpegCheck = $state<FfmpegCheckResult | null>(null);
  ffmpegChecking = $state(false);
  #ffmpegCheckTimer: ReturnType<typeof setTimeout> | null = null;

  // Une variable d'environnement agit quand la valeur effective diffère de la valeur
  // sauvegardée : FFmpeg est toujours surchargé, Discord n'est repris que si le champ est vide.
  envSource = $derived({
    ffmpeg: !!this.effective?.ffmpeg_path && this.effective.ffmpeg_path !== this.savedFfmpegPath,
    token: !!this.effective?.discord_token_set && !this.form.discord_bot_token,
    cmd: !!this.effective?.discord_cmd_channel_id && !this.form.discord_cmd_channel_id,
    log: !!this.effective?.discord_log_channel_id && !this.form.discord_log_channel_id,
  });

  async refreshEffective(): Promise<void> {
    try { this.effective = await invoke<EffectiveConfig>("get_effective_config"); } catch { /* garde l'ancien état */ }
  }

  // ── FFmpeg live check ──────────────────────────────────────────────────────

  runFfmpegCheck = async (path: string): Promise<void> => {
    this.ffmpegChecking = true;
    try {
      this.ffmpegCheck = await invoke<FfmpegCheckResult>("check_ffmpeg", { path });
    } catch {
      this.ffmpegCheck = null;
    } finally {
      this.ffmpegChecking = false;
    }
  };

  scheduleFfmpegCheck = (path: string): void => {
    if (this.#ffmpegCheckTimer) clearTimeout(this.#ffmpegCheckTimer);
    this.#ffmpegCheckTimer = setTimeout(() => this.runFfmpegCheck(path), 500);
  };

  /** À appeler au démontage d'une fenêtre : plus de vérification FFmpeg différée. */
  cancelPendingChecks = (): void => {
    if (this.#ffmpegCheckTimer) clearTimeout(this.#ffmpegCheckTimer);
    this.#ffmpegCheckTimer = null;
  };

  // ── Chargement ─────────────────────────────────────────────────────────────

  load = async (): Promise<void> => {
    try {
      const [rawSaved, eff, cat] = await Promise.all([
        invoke<Record<string, any>>("load_config"),
        invoke<EffectiveConfig>("get_effective_config"),
        invoke<Record<string, FieldDef[]>>("get_discord_field_catalog"),
      ]);
      const g = (snake: string, camel: string) => rawSaved[snake] ?? rawSaved[camel];
      const f = this.form;

      this.form = {
        ...f,
        ffmpeg_path: g("ffmpeg_path", "ffmpegPath") ?? f.ffmpeg_path,
        dark_mode: g("dark_mode", "darkMode") ?? f.dark_mode,
        discord_bot_token: g("discord_bot_token", "discordBotToken") ?? f.discord_bot_token,
        discord_log_channel_id: g("discord_log_channel_id", "discordLogChannelId") ?? f.discord_log_channel_id,
        discord_cmd_channel_id: g("discord_cmd_channel_id", "discordCmdChannelId") ?? f.discord_cmd_channel_id,
        discord_enabled: g("discord_enabled", "discordEnabled") ?? f.discord_enabled,
        discord_notify_start: g("discord_notify_start", "discordNotifyStart") ?? f.discord_notify_start,
        discord_notify_file_done: g("discord_notify_file_done", "discordNotifyFileDone") ?? f.discord_notify_file_done,
        discord_notify_summary: g("discord_notify_summary", "discordNotifySummary") ?? f.discord_notify_summary,
        discord_notify_error: g("discord_notify_error", "discordNotifyError") ?? f.discord_notify_error,
        discord_notify_progress: g("discord_notify_progress", "discordNotifyProgress") ?? f.discord_notify_progress,
        discord_progress_interval: g("discord_progress_interval", "discordProgressInterval") ?? f.discord_progress_interval,
        discord_fields: g("discord_fields", "discordFields") ?? f.discord_fields,
        discord_custom_notes: g("discord_custom_notes", "discordCustomNotes") ?? f.discord_custom_notes,
        output_dir_presets: g("output_dir_presets", "outputDirPresets") ?? f.output_dir_presets,
        default_output_dir: g("default_output_dir", "defaultOutputDir") ?? f.default_output_dir,
        discord_encoding_off: g("discord_encoding_off", "discordEncodingOff") ?? f.discord_encoding_off,
        discord_bot_stopped: g("discord_bot_stopped", "discordBotStopped") ?? f.discord_bot_stopped,
        discord_mention_user_id: g("discord_mention_user_id", "discordMentionUserId") ?? f.discord_mention_user_id,
        discord_mention_role_id: g("discord_mention_role_id", "discordMentionRoleId") ?? f.discord_mention_role_id,
        discord_mention_on_error: g("discord_mention_on_error", "discordMentionOnError") ?? f.discord_mention_on_error,
        discord_mention_on_summary: g("discord_mention_on_summary", "discordMentionOnSummary") ?? f.discord_mention_on_summary,
        allowed_user_ids: (g("allowed_user_ids", "allowedUserIds") ?? f.allowed_user_ids).map(String),
        restrict_access: g("restrict_access", "restrictAccess") ?? f.restrict_access,
        nav_layout: "horizontal",
      };

      // Types jamais configurés : champs par défaut du catalogue (mêmes que ceux du backend).
      for (const row of NOTIF_ROWS) {
        if (!this.form.discord_fields[row.notifType]) {
          this.form.discord_fields[row.notifType] = (cat[row.notifType] ?? [])
            .filter((fd) => fd.default !== false)
            .map((fd) => fd.id);
        }
      }
      this.form.discord_fields = { ...this.form.discord_fields };

      this.effective = eff;
      this.savedFfmpegPath = this.form.ffmpeg_path;
      this.catalog = { ...cat };

      if (this.form.output_dir_presets.length === 0) {
        try {
          const dl = await downloadDir();
          if (dl) await this.persistPresets([dl]);
        } catch {
          /* pas critique */
        }
      }
    } catch (e) {
      encoder.log(`Erreur chargement config : ${e}`, "error");
    }
  };

  // ── Sauvegarde ─────────────────────────────────────────────────────────────

  buildConfigPayload(overridePresets?: string[], overrideDefaultOutputDir?: string) {
    const form = this.form;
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
      default_output_dir: overrideDefaultOutputDir !== undefined ? overrideDefaultOutputDir : form.default_output_dir,
      discord_encoding_off: form.discord_encoding_off,
      discord_bot_stopped: form.discord_bot_stopped,
      discord_mention_user_id: form.discord_mention_user_id,
      discord_mention_role_id: form.discord_mention_role_id,
      discord_mention_on_error: form.discord_mention_on_error,
      discord_mention_on_summary: form.discord_mention_on_summary,
      allowed_user_ids: form.allowed_user_ids,
      restrict_access: form.restrict_access,
      nav_layout: "horizontal", // navigation verticale supprimée : champ conservé pour la compatibilité du fichier de config
    };
  }

  save = async (): Promise<void> => {
    this.saving = true;
    try {
      await invoke("save_config", { config: this.buildConfigPayload() });
      this.savedFfmpegPath = this.form.ffmpeg_path;
      this.effective = await invoke<EffectiveConfig>("get_effective_config");
      encoder.log("Configuration sauvegardée", "success");
      window.dispatchEvent(new CustomEvent("rencodex:config-saved"));
    } catch (e) {
      encoder.log(`Erreur sauvegarde : ${e}`, "error");
      notice.show(String(e));
    } finally {
      this.saving = false;
    }
  };

  // ── Test Discord ───────────────────────────────────────────────────────────

  /** Envoie un exemple de chaque type de notification activé, avec les valeurs affichées (`creds` : même non enregistrées). */
  testDiscord = async (creds: { token: string; logChannel: string }): Promise<void> => {
    this.testing = true;
    this.testResult = null;
    this.testMessage = null;
    const form = this.form;
    const types = NOTIF_ROWS.filter((r) => form[r.key] as boolean).map((r) => r.notifType);
    let sent = 0;
    try {
      for (const notifType of types) {
        await invoke("send_discord_test_notification", {
          botToken: creds.token,
          logChannelId: creds.logChannel,
          notifType,
          fields: form.discord_fields[notifType] ?? [],
          note: form.discord_custom_notes[notifType] ?? "",
        });
        sent++;
      }
      this.testResult = "ok";
      this.testFailed = false;
      this.testMessage = `${sent} exemple${sent > 1 ? "s" : ""} envoyé${sent > 1 ? "s" : ""} dans le salon des messages.`;
      encoder.log(`Test Discord : ${this.testMessage}`, "success");
    } catch (e) {
      this.testResult = "error";
      this.testFailed = true;
      this.testMessage = sent > 0 ? `${sent} exemple${sent > 1 ? "s" : ""} envoyé${sent > 1 ? "s" : ""}, puis : ${e}` : String(e);
      encoder.log(`Erreur Discord : ${e}`, "error");
    } finally {
      this.testing = false;
      setTimeout(() => (this.testResult = null), 4000);
    }
  };

  // ── Helpers Discord ────────────────────────────────────────────────────────

  toggleField = (notifType: string, fieldId: string): void => {
    const current = this.form.discord_fields[notifType] ?? [];
    this.form.discord_fields[notifType] = current.includes(fieldId)
      ? current.filter((id) => id !== fieldId)
      : [...current, fieldId];
    this.form.discord_fields = { ...this.form.discord_fields };
  };

  toggleAllFields = (notifType: string, enable: boolean): void => {
    this.form.discord_fields[notifType] = enable ? (this.catalog[notifType] ?? []).map((f) => f.id) : [];
    this.form.discord_fields = { ...this.form.discord_fields };
  };

  // ── Helpers Chemins ────────────────────────────────────────────────────────

  persistPresets = async (presets: string[], nextDefault?: string): Promise<void> => {
    this.form.output_dir_presets = presets;
    if (nextDefault !== undefined) this.form.default_output_dir = nextDefault;
    try {
      await invoke("save_config", { config: this.buildConfigPayload(presets, nextDefault) });
      window.dispatchEvent(new CustomEvent("rencodex:config-saved"));
    } catch (e) {
      encoder.log(`Erreur sauvegarde préréglages : ${e}`, "error");
    }
  };

  addPreset = async (path: string): Promise<void> => {
    if (!path || this.form.output_dir_presets.includes(path)) return;
    await this.persistPresets([...this.form.output_dir_presets, path]);
  };

  /**
   * Dossier où iront les prochaines vidéos : pris tout de suite, gardé au prochain démarrage et ajouté à la liste.
   * `null` = Téléchargements. Un seul geste : avant, « Parcourir » ne faisait que remplir un champ et « Définir par
   * défaut » laissait la session sur l'ancien dossier.
   */
  useOutputDir = async (path: string | null): Promise<void> => {
    const dir = path?.trim() ?? "";
    const list = this.form.output_dir_presets;
    await this.persistPresets(dir && !list.includes(dir) ? [...list, dir] : list, dir);
    if (dir) encoder.outputDir = dir;
    else { await encoder.setDefaultOutputDir(null); await encoder.resetOutputDirToDefault(); }
    encoder.log(`Vos prochaines vidéos iront dans : ${encoder.outputDir}`, "info");
  };

  /** « Changer… » : choix du dossier dans une fenêtre Windows, puis `useOutputDir`. */
  pickOutputDir = async (): Promise<void> => {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const dir = await open({ directory: true, title: "Dossier des prochaines vidéos", defaultPath: encoder.outputDir || undefined });
    if (typeof dir !== "string" || !dir) return;
    await this.load();   // appelé hors de Paramètres : sans relire la config, l'enregistrement écraserait le reste
    await this.useOutputDir(dir);
  };

  removePreset = async (path: string): Promise<void> => {
    // Si on supprime le chemin actuellement défini comme dossier par défaut,
    // on efface aussi ce défaut — sinon la config pointerait vers un chemin
    // qui n'est même plus dans la liste des préréglages.
    const nextDefault = this.form.default_output_dir === path ? "" : undefined;
    await this.persistPresets(this.form.output_dir_presets.filter((p) => p !== path), nextDefault);
  };
}

export const settingsConfig = new SettingsConfig();
