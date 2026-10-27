// ─────────────────────────────────────────────────────────────────────────────
// detectionMenuModel.ts — contenu du sous-menu « Paramètres › Détection ▸ ». Logique pure, testable (aucune dépendance
// Svelte / Tauri / DOM) : MenuBar fournit l'état de la détection et reçoit les lignes à dessiner.
//
// Lignes : état en lecture seule · case « Détecter avec TMDB » · case « Utiliser le cache même désactivée » · séparateur · clé API (état, Saisir / modifier…, Tester,
// Supprimer) · séparateur · cache (entrées + taille, Vider) · séparateur · historique (résumé, Effacer) · séparateur ·
// « Copier le rapport de détection » · séparateur · « Ouvrir Détection… ».
// « Enregistrer » la clé n'est pas dans le menu (il faut saisir la clé) : « Saisir la clé… » ouvre la fenêtre sur sa ligne.
// ─────────────────────────────────────────────────────────────────────────────

import { activationStatus, formatCacheSize, formatEntries, type CacheStats, type DetectionConfig } from "../prefs/detectionModel";
import { summarizeHistory, type HistoryEntry } from "../prefs/detectionHistory";

export interface DetectionMenuInput {
  config: Pick<DetectionConfig, "enabled" | "tmdb_api_key"> & Partial<Pick<DetectionConfig, "use_cache_when_disabled">>;
  /** Réglages lus (sinon l'interrupteur n'agit pas encore). */
  loaded: boolean;
  /** Une écriture de config (interrupteur, clé) est en cours. */
  saving: boolean;
  testing: boolean;
  clearing: boolean;
  /** Dernier test de connexion, ou `null`. */
  testResult: { ok: boolean; message: string } | null;
  stats: CacheStats | null;
  history: readonly HistoryEntry[];
  /** Fichiers actuellement dans la liste (le rapport en a besoin d'au moins un). */
  fileCount: number;
  /** Texte saisi dans le champ clé de la fenêtre, non enregistré (permet de tester sans enregistrer). */
  keyDraft: string;
}

export interface DetectionAction { label: string; disabled: boolean }

export interface DetectionMenuModel {
  /** Valeur à droite de « Détection ▸ » : « Activée », « Désactivée » ou « Sans clé ». */
  value: string;
  /** Ligne d'état (lecture seule), mêmes mots que la page. */
  statusLine: string;
  toggle: { label: string; checked: boolean; disabled: boolean };
  /** Case « Utiliser le cache même désactivée » (juste sous l'interrupteur, pour basculer vite). */
  cacheToggle: { label: string; checked: boolean; disabled: boolean };
  keyLine: string;
  /** « Saisir la clé… » / « Modifier la clé… » : ouvre la fenêtre sur la ligne de la clé. */
  keyEdit: { label: string; anchor: string };
  test: DetectionAction;
  testing: boolean;
  testResult: { text: string; tone: "success" | "danger" } | null;
  removeKey: DetectionAction;
  cacheLine: string;
  clearCache: DetectionAction;
  historyLine: string;
  clearHistory: DetectionAction;
  report: DetectionAction;
  openLabel: string;
  /** Ancre de la ligne « Clé API TMDB » dans la fenêtre (titre du groupe). */
  keyAnchor: string;
}

export const DETECTION_KEY_ANCHOR = "Clé API TMDB";

export function detectionValue(c: Pick<DetectionConfig, "enabled" | "tmdb_api_key">): string {
  if (!c.enabled) return "Désactivée";
  return c.tmdb_api_key.trim() === "" ? "Sans clé" : "Activée";
}

export function buildDetectionMenu(i: DetectionMenuInput): DetectionMenuModel {
  const hasKey = i.config.tmdb_api_key.trim() !== "";
  const entries = i.stats?.entries ?? 0;
  const busy = i.saving || i.testing;
  return {
    value: detectionValue(i.config),
    statusLine: activationStatus(i.config),
    toggle: { label: "Détecter le type avec TMDB", checked: i.config.enabled, disabled: !i.loaded || i.saving },
    cacheToggle: { label: "Utiliser le cache même désactivée", checked: i.config.use_cache_when_disabled ?? true, disabled: !i.loaded || i.saving },
    keyLine: hasKey ? "Clé API : enregistrée (chiffrée sur ce PC)" : "Clé API : aucune",
    keyEdit: { label: hasKey ? "Modifier la clé…" : "Saisir la clé…", anchor: DETECTION_KEY_ANCHOR },
    test: { label: i.testing ? "Test en cours…" : "Tester la connexion", disabled: busy || (!hasKey && i.keyDraft.trim() === "") },
    testing: i.testing,
    testResult: i.testResult ? { text: i.testResult.message, tone: i.testResult.ok ? "success" : "danger" } : null,
    removeKey: { label: "Supprimer la clé", disabled: !hasKey || busy },
    cacheLine: i.stats ? `Cache : ${formatEntries(i.stats.entries)} · ${formatCacheSize(i.stats.size_bytes)}` : "Cache : lecture…",
    clearCache: { label: i.clearing ? "Vidage en cours…" : "Vider le cache", disabled: i.clearing || entries === 0 },
    historyLine: summarizeHistory(i.history),
    clearHistory: { label: "Effacer l'historique", disabled: i.history.length === 0 },
    report: { label: "Copier le rapport de détection", disabled: i.fileCount === 0 },
    openLabel: "Ouvrir Détection…",
    keyAnchor: DETECTION_KEY_ANCHOR,
  };
}
