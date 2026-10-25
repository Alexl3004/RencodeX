// configTransfer.svelte.ts — export / import / restauration de la configuration, SANS fenêtre.
//
// Remplace l'ancienne fenêtre « Paramètres › Export et import » (ConfigTransfer.svelte) : ces actions sont lancées par
// Paramètres › Sauvegardes ▸ (menu) et par « Restaurer » / « Exporter » / « Importer » de la fenêtre Sauvegardes.
// Sans fenêtre pour afficher un aperçu, le choix par section et la stratégie de conflit sont remplacés par des valeurs
// sûres, annoncées dans la confirmation native avant d'écrire quoi que ce soit :
//   - sections : celles cochées par défaut (`defaultSelection`) — tout sauf les « Chemins locaux », propres à chaque ordinateur ;
//   - presets du même nom : « Conserver les deux » (`rename`) — rien n'est écrasé ni supprimé ;
//   - une sauvegarde « pre-import » de l'état actuel est toujours créée avant l'import (filet de sécurité) ;
//   - le token Discord n'est jamais exporté ni importé.
// Le retour (succès, erreur) passe par le journal de l'application (`encoder.log`), comme « Sauvegarder maintenant ».

import { invoke } from "@tauri-apps/api/core";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeTextFile } from "@tauri-apps/plugin-fs";
import { encoder } from "#lib/stores/encoder.svelte";
import { prefs } from "#lib/stores/prefs/prefs.store.svelte";
import { shortcutsStore, DEFAULTS as SHORTCUT_DEFAULTS } from "#lib/stores/prefs/shortcuts.store.svelte";
import { theme } from "#lib/stores/appearance/theme.svelte";
import { appearance } from "#lib/stores/appearance/appearance.svelte";
import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
import { columnsStore } from "#lib/fileTable/columns.store.svelte";
import { tableView } from "#lib/fileTable/tableView.store.svelte";
import { sidebar } from "#lib/stores/app/sidebar.svelte";
import { settingsConfig as cfg } from "#lib/stores/app/settingsConfig.svelte";
import { buildExportJson, createBackup, getBackupsDir } from "#lib/stores/prefs/backup";
import {
  checkExportFile, hasPlainToken, readUiData, buildSectionPreviews, defaultSelection, isBackendSection, filterExport,
  type ConflictStrategy, type SectionId, type SectionPreview,
} from "#lib/stores/prefs/configTransfer";

const SHORTCUT_IDS = new Set<string>(SHORTCUT_DEFAULTS.map((d) => d.id));

/** Presets importés du même nom qu'un preset actuel : on garde les deux (« Nom (2) »). */
const IMPORT_STRATEGY: ConflictStrategy = "rename";

/** État partagé : `busy` tant qu'un export / import / restauration est en cours (le menu et la fenêtre l'affichent inactif). */
export const transfer = $state({ busy: false });

/** Exécute `fn` seul : un deuxième lancement pendant le premier est ignoré. */
async function exclusive<T>(fn: () => Promise<T>, whenBusy: T): Promise<T> {
  if (transfer.busy) return whenBusy;
  transfer.busy = true;
  try {
    return await fn();
  } finally {
    transfer.busy = false;
  }
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch {
    return iso;
  }
}

// ── Export ───────────────────────────────────────────────────────────────────

/**
 * Exporte la configuration dans un fichier JSON choisi par l'utilisateur. Sans `withPaths`, les chemins locaux (FFmpeg,
 * dossiers de sortie) restent hors du fichier : il est transportable d'un ordinateur à l'autre.
 * `false` si l'export a échoué, `true` s'il a abouti ou si le dialogue a été annulé.
 */
export function exportConfig(opts: { withPaths?: boolean } = {}): Promise<boolean> {
  return exclusive(async () => {
    try {
      const full = JSON.parse(await buildExportJson()); // même construction que les sauvegardes automatiques
      const previews = buildSectionPreviews(full, { audioPresets: [], encodePresets: [] }, SHORTCUT_IDS);
      const selection = defaultSelection(previews);
      if (opts.withPaths && previews.some((p) => p.id === "paths" && p.available)) selection.paths = true;

      const keep = new Set(previews.filter((p) => selection[p.id]).map((p) => p.id as SectionId));
      const json = JSON.stringify(filterExport(full, keep), null, 2);

      const filePath = await save({
        defaultPath: `rencodex-config-${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: "Config JSON", extensions: ["json"] }],
      });
      if (!filePath) return true; // annulé

      await writeTextFile(filePath, json);
      encoder.log(`Config exportée (${plural(keep.size, "section")}${keep.has("paths") ? ", chemins locaux inclus" : ""}) → ${filePath}`, "success");
      return true;
    } catch (e) {
      encoder.log(`Erreur export config : ${e}`, "error");
      return false;
    }
  }, true);
}

// ── Import ───────────────────────────────────────────────────────────────────

/** Texte de la confirmation native : ce qui sera appliqué, et les garanties (sauvegarde préalable, token, redémarrage). */
function importPrompt(meta: { exportedAt: string; version: number; plainToken: boolean }, applied: SectionPreview[]): string {
  const lines = [
    `Exportée le ${formatDate(meta.exportedAt)} · schéma v${meta.version}`,
    "",
    ...applied.map((p) => `• ${p.label} : ${p.summary}`),
    "",
    "Presets du même nom : les deux sont conservés (« Nom (2) »). Vos chemins locaux ne sont pas modifiés.",
    "Une sauvegarde de votre configuration actuelle est créée avant l'import, puis l'application redémarre.",
  ];
  if (meta.plainToken) {
    lines.push("", "⚠ Ce fichier contient un token Discord en clair : il sera ignoré (celui de cet ordinateur est conservé).");
  }
  return lines.join("\n");
}

/**
 * Analyse un export JSON (fichier choisi ou sauvegarde), demande confirmation, puis l'applique.
 * `false` seulement si le contenu n'est pas exploitable (message au journal) ; annuler la confirmation n'est pas une erreur.
 */
async function applyImport(json: string): Promise<boolean> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    encoder.log("Import impossible : fichier invalide — JSON illisible.", "error");
    return false;
  }
  const check = checkExportFile(raw);
  if (!check.ok) {
    encoder.log(`Import impossible : ${check.error}`, "error");
    return false;
  }

  const previews = buildSectionPreviews(
    check.parsed,
    { audioPresets: prefs.customAudioPresets, encodePresets: prefs.customPresets },
    SHORTCUT_IDS,
  );
  const selection = defaultSelection(previews);
  const applied = previews.filter((p) => selection[p.id]);
  if (applied.length === 0) {
    encoder.log("Import impossible : le fichier ne contient aucune section applicable.", "error");
    return false;
  }

  const confirmed = await ask(
    importPrompt(
      { exportedAt: check.parsed.exported_at ?? "—", version: check.version, plainToken: hasPlainToken(check.parsed) },
      applied,
    ),
    { title: `Importer ${plural(applied.length, "section")} ?`, kind: "warning", okLabel: "Importer", cancelLabel: "Annuler" },
  );
  if (!confirmed) return true;

  try {
    const ids = applied.map((p) => p.id as SectionId);
    const backendIds = ids.filter(isBackendSection);
    const ui = readUiData(check.parsed);
    const notes: string[] = [];

    // Filet de sécurité : sauvegarde de l'état actuel avant d'écraser quoi que ce soit (écrit aussi les préférences en
    // attente). Un échec est journalisé, pas bloquant.
    await createBackup("pre-import");

    // Écrire d'abord les préférences en attente (debounce) : le backend fusionne l'import par-dessus le fichier actuel.
    await prefs.flush();

    // 1) Sections backend (config, naming, langues, listes de nommage…)
    if (backendIds.length > 0) await invoke("import_config", { json, sections: backendIds });
    // Recharger les prefs backend dans le store AVANT de fusionner les presets, sinon le prochain flush écraserait
    // l'import avec l'ancien état en mémoire.
    await prefs.load();

    // 2) Presets audio (backend via le store, avec stratégie de conflit)
    if (ids.includes("audio_presets") && ui.audioPresets) {
      const r = await prefs.importCustomAudioPresets(ui.audioPresets, IMPORT_STRATEGY);
      notes.push(`presets audio : ${r.added} ajouté(s), ${r.overwritten} écrasé(s), ${r.renamed} renommé(s)`);
    }

    // 3) Presets d'encodage (localStorage)
    if (ids.includes("encode_presets")) {
      const r = prefs.importEncodeConfig(
        { presets: ui.encodePresets, hidden: ui.builtinHidden, overrides: ui.builtinOverrides, defaultPresetId: ui.defaultPresetId },
        IMPORT_STRATEGY,
      );
      notes.push(`presets d'encodage : ${r.added} ajouté(s), ${r.overwritten} écrasé(s), ${r.renamed} renommé(s)`);
    }

    // Le marqueur « préréglage actif » suit les réglages d'encodage qu'il décrit. Appliqué après les presets : l'id doit exister.
    if (ids.includes("naming_encoding") && ui.activePresetId !== undefined) prefs.restoreActivePreset(ui.activePresetId);

    // 4) Raccourcis, thème & apparence
    if (ids.includes("shortcuts") && ui.shortcuts) shortcutsStore.importOverrides(ui.shortcuts);
    if (ids.includes("appearance")) {
      if (ui.appearance) appearance.importSettings(ui.appearance);
      if (ui.theme) theme.applyCombo({ id: "imported", label: "Importé", ...ui.theme });
    }

    // 5) Espace de travail : options d'extraction, colonnes masquées, tri et largeurs, barre latérale
    if (ids.includes("workspace")) {
      if (ui.extraction) extraction.importOptions(ui.extraction);
      if (ui.hiddenColumns) columnsStore.set(ui.hiddenColumns);
      if (ui.tableView) tableView.set(ui.tableView);
      if (ui.sidebarCollapsed !== undefined) sidebar.set(ui.sidebarCollapsed);
    }

    await prefs.flush();
    encoder.log(`Config importée (${plural(ids.length, "section")})${notes.length ? " — " + notes.join(" ; ") : ""}.`, "success");
    void cfg.load(); // une fenêtre Paramètres restée ouverte repart de la config importée

    // Redémarrage : tous les stores repartent de la config importée (navigation, thème, listes de nommage…). Pas pendant
    // un encodage / une extraction : le redémarrage les tuerait — l'utilisateur redémarre alors lui-même.
    if (encoder.encoding || encoder.extractingSubs) {
      encoder.log("Redémarrez l'application pour appliquer entièrement la configuration importée.", "info");
    } else {
      encoder.log("Redémarrage de l'application…", "info");
      await new Promise((r) => setTimeout(r, 600)); // laisse le journal s'écrire
      try {
        await invoke("restart_app");
      } catch {
        window.location.reload(); // hors Tauri / permission absente
      }
    }
    return true;
  } catch (e) {
    encoder.log(`Erreur import config : ${e}`, "error");
    return true; // l'erreur est journalisée : ce n'est pas un contenu inexploitable
  }
}

/** Choisit un fichier JSON (dossier des sauvegardes proposé d'abord), puis l'importe après confirmation. */
export function importConfigFromFile(): Promise<boolean> {
  return exclusive(async () => {
    try {
      const filePath = await open({
        defaultPath: await getBackupsDir(), // sauvegardes automatiques à portée de main
        filters: [{ name: "Config JSON", extensions: ["json"] }],
        multiple: false,
      });
      if (!filePath || typeof filePath !== "string") return true; // annulé
      return await applyImport(await readTextFile(filePath));
    } catch (e) {
      encoder.log(`Erreur lecture fichier : ${e}`, "error");
      return false;
    }
  }, true);
}

/** « Restaurer » une sauvegarde de la liste : même import, confirmation comprise. `false` = sauvegarde inexploitable. */
export function restoreBackupJson(json: string): Promise<boolean> {
  return exclusive(() => applyImport(json), true);
}
