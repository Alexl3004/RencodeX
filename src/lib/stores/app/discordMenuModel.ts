// ─────────────────────────────────────────────────────────────────────────────
// discordMenuModel.ts — contenu du sous-menu « Paramètres › Bot Discord ▸ ». Logique pure, testable (aucune dépendance
// Svelte / Tauri / DOM) : MenuBar fournit l'état de la connexion unique du bot (`getBotConnection()`) et reçoit les
// lignes à dessiner.
//
// Lignes : état en lecture seule (nom du bot, durée de connexion, dernier événement) · Démarrer · Arrêter · Redémarrer ·
// séparateur · cases « Notifications envoyées » (une par type, réglage enregistré tout de suite) · séparateur ·
// « Tester la connexion » (+ son résultat) · « Copier la dernière erreur » (seulement après une erreur) · séparateur ·
// « Ouvrir Bot Discord… ». Mêmes règles que la carte d'état de la fenêtre : « Démarrer » seulement hors connexion et avec
// token + salon ; « Arrêter » / « Redémarrer » seulement connecté ou en connexion (« Redémarrer » exige un token) ; tout
// est inactif pendant qu'une action (démarrage, arrêt, redémarrage) est en cours.
// Les cases de notification sont inactives tant que la fenêtre Bot Discord est ouverte : son formulaire (non enregistré)
// réécrirait la valeur au prochain « Enregistrer ». Un type désactivé s'applique au prochain lot lancé.
// ─────────────────────────────────────────────────────────────────────────────

import { statusColor, statusLabel, type BotStatus } from "../../../ui/setting/bot/botModel";
import { relativeAgo } from "./settingsMenuModel";

/** Types de notification, dans l'ordre de la fenêtre ; l'id est le suffixe de `discord_notify_<id>` dans la configuration. */
export type DiscordNotifId = "start" | "file_done" | "progress" | "summary" | "error";

export const DISCORD_NOTIF_IDS: readonly DiscordNotifId[] = ["start", "file_done", "progress", "summary", "error"];

/** Libellés repris de la fenêtre (`NOTIF_ROWS`) : le modèle reste pur, sans importer de store Svelte. */
export const DISCORD_NOTIF_LABELS: Readonly<Record<DiscordNotifId, string>> = {
  start: "Début d'encodage",
  file_done: "Fichier terminé",
  progress: "Progression",
  summary: "Résumé global",
  error: "Erreur d'encodage",
};

/** Clé de configuration d'un type de notification (`discord_notify_file_done`…). */
export const discordNotifKey = (id: DiscordNotifId): string => `discord_notify_${id}`;

/** Résultat de « Tester la connexion » : ce que la dernière vérification a trouvé. */
export interface DiscordTestResult { ok: boolean; message: string }

export interface DiscordMenuInput {
  status: BotStatus;
  botName: string | null;
  /** Durée de connexion déjà formatée (« 1h 05m »), « — » sans connexion. */
  uptime: string;
  /** Arrêté manuellement depuis l'interface. */
  botStopped: boolean;
  starting: boolean;
  stopping: boolean;
  restarting: boolean;
  /** Discord activé dans la configuration. */
  enabled: boolean;
  hasToken: boolean;
  /** Token ET salon de commandes renseignés. */
  canStart: boolean;
  /** Types de notification activés dans la configuration enregistrée. */
  notify: Readonly<Record<DiscordNotifId, boolean>>;
  /** La fenêtre Bot Discord est ouverte : ses valeurs saisies priment, les cases du menu n'agissent plus. */
  windowOpen: boolean;
  /** Dernier événement de connexion (« Reconnecté », « Arrêté manuellement »…), horodaté en ms ; `null` s'il n'y en a pas. */
  lastEvent: { msg: string; at: number } | null;
  /** Horloge du menu (ms), pour « il y a 3 min ». */
  now: number;
  /** Message de la dernière erreur de connexion, ou `null`. */
  lastError: string | null;
  /** Un test de connexion est en cours / son résultat. */
  testing: boolean;
  testResult: DiscordTestResult | null;
}

export interface DiscordAction {
  label: string;
  /** Action impossible ou déjà en cours : l'entrée reste affichée mais n'agit plus. */
  disabled: boolean;
}

export interface DiscordMenuModel {
  /** Couleur (variable CSS) du point d'état. */
  dotColor: string;
  /** Valeur courante à droite de « Bot Discord ▸ » : « Connecté », « Arrêté », « Erreur »… */
  value: string;
  /** Ligne d'état (lecture seule) : « Connecté : MonBot · 1h 05m ». */
  infoLine: string;
  /** Dernier événement en lecture seule (« Dernier événement : Reconnecté · il y a 3 min »), `null` s'il n'y en a pas. */
  eventLine: string | null;
  start: DiscordAction;
  stop: DiscordAction;
  restart: DiscordAction;
  notifHeading: string;
  notifications: { id: DiscordNotifId; label: string; checked: boolean; disabled: boolean }[];
  /** Raison, en lecture seule, pour laquelle les cases sont inactives ; `null` quand elles agissent. */
  notifLockedLine: string | null;
  /** « Tester la connexion » : token valide, puis message de test dans le salon de logs. Inactif sans token ou en cours de test. */
  test: DiscordAction;
  /** Résultat du dernier test (ligne colorée, lecture seule), `null` avant le premier test. */
  testResult: { tone: "success" | "danger"; text: string } | null;
  /** « Copier la dernière erreur » : présent seulement quand une erreur de connexion est connue. */
  copyError: { label: string } | null;
  openLabel: string;
  /** Point d'alerte sur le titre « Paramètres » : seulement en erreur, et seulement si Discord est activé (pas de bruit pour qui n'utilise pas le bot). */
  titleAlert: boolean;
}

export const DISCORD_OPEN_LABEL = "Ouvrir Bot Discord…";
export const DISCORD_NOTIF_HEADING = "Notifications envoyées";
export const DISCORD_TEST_LABEL = "Tester la connexion";
export const DISCORD_COPY_ERROR_LABEL = "Copier la dernière erreur";

export function buildDiscordMenu(i: DiscordMenuInput): DiscordMenuModel {
  const live = i.status === "connected" || i.status === "connecting";
  const busy = i.starting || i.stopping || i.restarting;

  const value = i.botStopped && i.status !== "connected" ? "Arrêté" : statusLabel(i.status);

  let infoLine: string;
  if (i.status === "connected") {
    infoLine = `Connecté : ${i.botName ?? "bot"}${i.uptime && i.uptime !== "—" ? ` · ${i.uptime}` : ""}`;
  } else if (i.status === "connecting") infoLine = "Connexion en cours…";
  else if (i.status === "error") infoLine = "Erreur de connexion";
  else infoLine = i.botStopped ? "Bot arrêté" : "Bot déconnecté";

  return {
    dotColor: statusColor(i.status),
    value,
    infoLine,
    eventLine: i.lastEvent ? `Dernier événement : ${i.lastEvent.msg} · ${relativeAgo(i.lastEvent.at, i.now)}` : null,
    start: { label: i.starting ? "Démarrage…" : "Démarrer", disabled: busy || live || !i.canStart },
    stop: { label: i.stopping ? "Arrêt…" : "Arrêter", disabled: busy || !live },
    restart: { label: i.restarting ? "Redémarrage…" : "Redémarrer", disabled: busy || !live || !i.hasToken },
    notifHeading: DISCORD_NOTIF_HEADING,
    notifications: DISCORD_NOTIF_IDS.map((id) => ({ id, label: DISCORD_NOTIF_LABELS[id], checked: i.notify[id], disabled: i.windowOpen })),
    notifLockedLine: i.windowOpen ? "Modifiables après fermeture de la fenêtre" : null,
    test: { label: i.testing ? "Test en cours…" : DISCORD_TEST_LABEL, disabled: i.testing || !i.hasToken },
    testResult: i.testResult ? { tone: i.testResult.ok ? "success" : "danger", text: i.testResult.message } : null,
    copyError: i.lastError ? { label: DISCORD_COPY_ERROR_LABEL } : null,
    openLabel: DISCORD_OPEN_LABEL,
    titleAlert: i.enabled && i.status === "error",
  };
}
