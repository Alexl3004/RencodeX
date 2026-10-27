// backup.ts — sauvegardes automatiques de la configuration.
//
// Même contenu que l'export manuel (backend + données de la webview, token Discord
// exclu), écrit dans <config>/RenCodeX/backups/ par la commande `save_config_backup`.
//  - « pre-import » / « pre-reset » : filet de sécurité avant une action destructive ;
//  - « manual » : « Sauvegarder maintenant » (Paramètres › Sauvegardes, menu ou fenêtre) ;
//  - « auto » : sauvegarde périodique, réglable (activation + fréquence, par défaut
//    une par 24 h), uniquement si la configuration a changé depuis la précédente.
// Rotation (5 par groupe) côté backend : cf. commands/backups.rs.

import { invoke } from "@tauri-apps/api/core";
import { encoder } from "#lib/stores/encoder.svelte";
import { prefs } from "./prefs.store.svelte";
import { shortcutsStore } from "./shortcuts.store.svelte";
import { theme } from "#lib/stores/appearance/theme.svelte";
import { appearance } from "#lib/stores/appearance/appearance.svelte";
import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
import { columnsStore } from "#lib/fileTable/columns.store.svelte";
import { tableView } from "#lib/fileTable/tableView.store.svelte";
import { sidebar } from "#lib/stores/app/sidebar.svelte";
import { SCHEMA_VERSION, withLibraryCustomTypes } from "./configTransfer";

export type BackupReason = "auto" | "manual" | "pre-import" | "pre-reset";

export interface BackupInfo {
  name: string;
  path: string;
  reason: BackupReason;
  createdAt: number; // ms depuis l'epoch
  size: number;
}

export interface BackupSettings {
  enabled: boolean;
  intervalHours: number;
}

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = { enabled: true, intervalHours: 24 };

const CHECK_EVERY_MS   = 60 * 60 * 1000;      // vérification toutes les heures
const STARTUP_DELAY_MS = 30 * 1000;           // laisse l'app finir de démarrer
const HASH_KEY         = "rencodex.backup.autoHash";

/**
 * Construit le JSON d'export complet (identique à l'export manuel).
 * Écrit d'abord les préférences en attente (debounce) pour que le backend les relise à jour.
 */
export async function buildExportJson(): Promise<string> {
  await prefs.flush();

  const exported = JSON.parse(await invoke<string>("export_config"));
  exported.schema_version = SCHEMA_VERSION;
  exported.encoding_prefs.audio_presets = prefs.exportCustomAudioPresets();
  // Types de contenu personnalisés : sans effet (aucune clé ajoutée) tant qu'il n'y en a pas.
  withLibraryCustomTypes(exported, prefs.librarySort.custom_types);

  exported.ui = {
    ...prefs.exportEncodeConfig(),
    shortcuts:  shortcutsStore.exportOverrides(),
    theme:      { dark: theme.dark, accent: theme.accent, bg: theme.backgroundColor },
    appearance: appearance.exportSettings(),
    extraction:        extraction.exportOptions(),
    hidden_columns:    [...columnsStore.hidden],
    table_view:        tableView.snapshot(),
    sidebar_collapsed: sidebar.collapsed,
    active_preset_id:  prefs.activePresetId ?? "custom",
  };
  return JSON.stringify(exported, null, 2);
}

/** Hash djb2 du contenu sans l'horodatage — détecte « rien n'a changé ». */
function contentHash(json: string): string {
  let obj: Record<string, unknown>;
  try { obj = JSON.parse(json); } catch { return ""; }
  delete obj.exported_at;
  const s = JSON.stringify(obj);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return String(h >>> 0);
}

/**
 * Crée une sauvegarde. Ne lève jamais : retourne le chemin du fichier, ou `null`
 * en cas d'échec (l'appelant décide s'il faut prévenir l'utilisateur).
 */
export async function createBackup(reason: BackupReason): Promise<string | null> {
  try {
    const json = await buildExportJson();
    const path = await invoke<string>("save_config_backup", { json, reason });
    if (reason === "manual") encoder.log(`Sauvegarde créée → ${path}`, "success");
    else if (reason !== "auto") encoder.log(`Sauvegarde de sécurité → ${path}`, "info");
    return path;
  } catch (e) {
    encoder.log(`Sauvegarde de la configuration impossible : ${e}`, "warn");
    return null;
  }
}

/** Dossier des sauvegardes (point de départ du sélecteur de fichier de l'import). */
export async function getBackupsDir(): Promise<string | undefined> {
  try { return await invoke<string>("get_backups_dir"); } catch { return undefined; }
}

export async function getBackupSettings(): Promise<BackupSettings> {
  try { return await invoke<BackupSettings>("get_backup_settings"); }
  catch { return { ...DEFAULT_BACKUP_SETTINGS }; }
}

/** Enregistre les réglages et retourne la valeur normalisée par le backend. */
export async function setBackupSettings(settings: BackupSettings): Promise<BackupSettings> {
  return invoke<BackupSettings>("set_backup_settings", { settings });
}

export async function listBackups(): Promise<BackupInfo[]> {
  return invoke<BackupInfo[]>("list_config_backups");
}

/** Sauvegarde automatique si elle est activée et que le délai réglé est écoulé. */
export async function runAutoBackup(): Promise<void> {
  try {
    const settings = await getBackupSettings();
    if (!settings.enabled) return;

    const list = await listBackups();
    const last = list.filter((b) => b.reason === "auto").reduce((m, b) => Math.max(m, b.createdAt), 0);
    if (Date.now() - last < settings.intervalHours * 60 * 60 * 1000) return;

    const json = await buildExportJson();
    const hash = contentHash(json);
    let previous: string | null = null;
    try { previous = localStorage.getItem(HASH_KEY); } catch { /* stockage indisponible */ }
    if (hash && hash === previous) return; // inchangé depuis la dernière sauvegarde auto

    await invoke("save_config_backup", { json, reason: "auto" });
    try { localStorage.setItem(HASH_KEY, hash); } catch { /* stockage indisponible */ }
  } catch (e) {
    console.warn("[backup] sauvegarde automatique impossible :", e);
  }
}

let started = false;

/** Démarre les sauvegardes périodiques (une seule fois par session). */
export function startBackupScheduler(): void {
  if (started) return;
  started = true;
  setTimeout(() => {
    void runAutoBackup();
    setInterval(() => void runAutoBackup(), CHECK_EVERY_MS);
  }, STARTUP_DELAY_MS);
}
