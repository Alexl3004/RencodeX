// ─────────────────────────────────────────────────────────────────────────────
// discordMenuModel.ts — contenu du sous-menu « Paramètres › Bot Discord ▸ ». Logique pure, testable (aucune dépendance
// Svelte / Tauri / DOM) : MenuBar fournit l'état de la connexion unique du bot (`getBotConnection()`) et reçoit les
// lignes à dessiner.
//
// Lignes : état en lecture seule (nom du bot, durée de connexion) · Démarrer · Arrêter · Redémarrer · séparateur ·
// « Ouvrir Bot Discord… ». Mêmes règles que la carte d'état de la fenêtre : « Démarrer » seulement hors connexion et avec
// token + salon ; « Arrêter » / « Redémarrer » seulement connecté ou en connexion (« Redémarrer » exige un token) ; tout
// est inactif pendant qu'une action (démarrage, arrêt, redémarrage) est en cours.
// ─────────────────────────────────────────────────────────────────────────────

import { statusColor, statusLabel, type BotStatus } from "../../../ui/setting/bot/botModel";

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
  start: DiscordAction;
  stop: DiscordAction;
  restart: DiscordAction;
  openLabel: string;
  /** Point d'alerte sur le titre « Paramètres » : seulement en erreur, et seulement si Discord est activé (pas de bruit pour qui n'utilise pas le bot). */
  titleAlert: boolean;
}

export const DISCORD_OPEN_LABEL = "Ouvrir Bot Discord…";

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
    start: { label: i.starting ? "Démarrage…" : "Démarrer", disabled: busy || live || !i.canStart },
    stop: { label: i.stopping ? "Arrêt…" : "Arrêter", disabled: busy || !live },
    restart: { label: i.restarting ? "Redémarrage…" : "Redémarrer", disabled: busy || !live || !i.hasToken },
    openLabel: DISCORD_OPEN_LABEL,
    titleAlert: i.enabled && i.status === "error",
  };
}
