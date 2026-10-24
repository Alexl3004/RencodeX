// resetApp.ts — réinitialisation de l'application, totale ou par parties.
//
// Deux familles de sections (cf. resetModel.ts) :
//  - backend (chemins, Discord, interface, sources, providers, tags, groupes) :
//    appliquées par la commande Tauri `reset_config` ;
//  - interface (apparence, raccourcis, espace de travail, presets, réglages
//    d'encodage) : leurs valeurs d'usine complètes vivent dans les stores.

import { invoke } from "@tauri-apps/api/core";
import { encoder } from "#lib/stores/encoder.svelte";
import { filesStore } from "#lib/stores/files/files.store.svelte";
import { prefs } from "./prefs.store.svelte";
import { createBackup } from "./backup";
import { shortcutsStore } from "./shortcuts.store.svelte";
import { theme, DARK_COMBOS } from "#lib/stores/appearance/theme.svelte";
import { appearance } from "#lib/stores/appearance/appearance.svelte";
import { extraction } from "#lib/stores/extraction/extraction.store.svelte";
import { columnsStore } from "#lib/fileTable/columns.store.svelte";
import { tableView } from "#lib/fileTable/tableView.store.svelte";
import { sidebar } from "#lib/stores/app/sidebar.svelte";
import { splitResetSelection, fullResetIds } from "./resetModel";

/**
 * Remet à zéro les sections demandées (ids de `resetModel`).
 * Ne touche ni aux fichiers chargés, ni à l'historique / aux statistiques.
 */
export async function resetSections(ids: readonly string[]): Promise<void> {
  const { backend, frontend } = splitResetSelection(ids);
  if (backend.length === 0 && frontend.length === 0) return;
  const has = (id: string) => backend.includes(id) || (frontend as string[]).includes(id);

  // Filet de sécurité avant toute remise à zéro (couvre aussi `resetEverything`).
  // Un échec est journalisé par `createBackup`, il ne bloque pas la réinitialisation.
  await createBackup("pre-reset");

  // Le backend relit ses fichiers : on écrit d'abord les préférences en attente.
  await prefs.flush();

  if (backend.length > 0) {
    await invoke("reset_config", { sections: backend });
    // Navigation, dossiers de sortie… relus depuis la config fraîchement écrite.
    await encoder.loadDirConfig();
  }
  // Recharge le store de préférences AVANT d'en modifier les valeurs : sinon le
  // prochain flush réécrirait l'ancien état en mémoire par-dessus la remise à zéro.
  await prefs.load();

  // Presets d'abord : le « préréglage par défaut » doit être celui d'usine avant
  // de repartir de lui pour les réglages d'encodage.
  if (has("encode_presets")) prefs.resetEncodePresets();
  if (has("audio_presets")) prefs.resetAudioPresets();
  if (has("naming_encoding")) {
    prefs.resetToDefault(true);
    filesStore.refreshOutputNames();
  }

  if (has("shortcuts")) shortcutsStore.reset();
  if (has("appearance")) {
    appearance.resetAll();
    theme.applyCombo(DARK_COMBOS[0]);
  }
  if (has("workspace")) {
    extraction.resetOptions();
    columnsStore.set([]);
    tableView.reset();
    sidebar.set(false);
  }

  await prefs.flush();
}

/**
 * Remise à zéro totale : toutes les parties, le token Discord, puis nettoyage
 * du stockage local et redémarrage de l'application (état 100 % neuf).
 * L'historique et les statistiques (base de données) sont conservés.
 */
export async function resetEverything(): Promise<void> {
  await resetSections(fullResetIds());

  // La session (liste de fichiers) est réécrite à la fermeture : on la vide avant
  // de nettoyer le stockage, sinon elle serait restaurée au prochain lancement.
  filesStore.clearAll();
  try { localStorage.clear(); } catch { /* stockage indisponible */ }

  try {
    await invoke("restart_app");
  } catch {
    window.location.reload(); // hors Tauri / permission absente
  }
}
