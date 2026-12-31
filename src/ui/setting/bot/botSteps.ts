// botSteps.ts — les quatre étapes et les outils de la page Bot Discord : résumé et état de chaque ligne, lecture
// d'un lien de salon, lien d'invitation, étape à ouvrir depuis la recherche. Pur (aucune dépendance Svelte / Tauri).

import { DISCORD_NOTIF_IDS, DISCORD_NOTIF_LABELS, type DiscordNotifId } from "../../../lib/stores/app/discordMenuModel";
import type { BotLogEntry, BotStatus } from "./botModel";

export type StepId = "token" | "channels" | "access" | "messages" | "commands" | "check" | "calendar" | "log";

/** État d'une étape : `done` = coche à la place du numéro. */
export interface StepState { done: boolean; text: string; tone?: "warn" | "error" }

const SNOWFLAKE = /^\d{17,20}$/;
export const isSnowflake = (v: string): boolean => SNOWFLAKE.test(v.trim());

/**
 * Identifiant d'un salon collé sous n'importe quelle forme : lien du salon ou d'un de ses messages, mention `<#id>`,
 * identifiant seul. Ce qui n'est pas reconnu est rendu tel quel (l'utilisateur est peut-être en train de taper).
 */
export function channelIdFrom(raw: string): string {
  const v = raw.trim();
  return /\/channels\/(?:\d{17,20}|@me)\/(\d{17,20})/.exec(v)?.[1] ?? /^<#(\d{17,20})>$/.exec(v)?.[1] ?? (SNOWFLAKE.test(v) ? v : raw);
}

/** Identifiant du bot, lisible dans la première partie du token (base64). `null` si ce n'est pas un token de bot. */
export function botIdFromToken(token: string): string | null {
  const parts = token.trim().replace(/^Bot\s+/i, "").split(".");
  if (parts.length !== 3) return null;
  try {
    const id = atob(parts[0].replace(/-/g, "+").replace(/_/g, "/"));
    return SNOWFLAKE.test(id) ? id : null;
  } catch { return null; }
}

export const DISCORD_PORTAL = "https://discord.com/developers/applications";
/** Voir le salon (1024) + envoyer des messages (2048) + intégrer des liens (16384). */
const INVITE_PERMISSIONS = 1024 + 2048 + 16384;
export const inviteUrl = (botId: string): string =>
  `https://discord.com/oauth2/authorize?client_id=${botId}&scope=bot%20applications.commands&permissions=${INVITE_PERMISSIONS}`;

/** Message d'un test sans ce qui n'aide pas à l'écran : identifiants, nom du salon testé (déjà dans le libellé), tirets longs. Le journal garde tout. */
export function tidyResult(msg: string): string {
  const t = msg.replace(/\s*\((?:id )?\d{17,20}\)/g, "").replace(/ — /g, " : ").replace(/^Salon (?:de commandes|des messages) : /, "")
    .replace(" : cliquez sur un bouton pour tester les interactions", ", essayez un bouton");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Verdict d'un test d'accès (le test « réussit » aussi quand la personne est refusée : c'est le message qui le dit). */
export function accessVerdict(ok: boolean, message: string): { allowed: boolean; text: string } {
  if (!ok) return { allowed: false, text: tidyResult(message) };
  const allowed = !message.includes("REFUSÉ");
  return { allowed, text: allowed ? "Accès autorisé" : "Accès refusé" };
}

/** Ce qui manque pour démarrer le bot ; `null` = rien. */
export function missingToStart(token: string, cmd: string): string | null {
  const m = [token.trim() ? "" : "le token", cmd.trim() ? "" : "le salon de commandes"].filter(Boolean);
  return m.length ? `Il manque ${m.join(" et ")}` : null;
}

export function tokenStep(i: {
  token: string; env: boolean; dirty: boolean; status: BotStatus; botName: string | null; tested?: boolean;
}): StepState {
  if (!i.token.trim() && !i.env) return { done: false, text: "Collez le token de votre bot Discord" };
  if (i.tested === false) return { done: false, text: "Token refusé par Discord", tone: "error" };
  if (i.tested) return { done: true, text: i.botName ? `${i.botName}, token vérifié` : "Token vérifié" };
  if (i.dirty) return { done: false, text: "Token à tester" };
  if (i.status === "connected") return { done: true, text: i.botName ? `${i.botName}, connecté` : "Connecté" };
  if (i.status === "error") return { done: false, text: "Le bot n'arrive pas à se connecter", tone: "error" };
  return { done: true, text: i.token.trim() ? "Token enregistré" : "Token fourni par une variable d'environnement" };
}

/** Un salon : `name` = nom sur Discord (`undefined` = pas encore connu, `null` = introuvable), `tested` = dernier test. */
export interface ChannelInput { id: string; env: boolean; name: string | null | undefined; tested?: boolean }
const isSet = (c: ChannelInput) => !!c.id.trim() || c.env;
const isBad = (c: ChannelInput) => !!c.id.trim() && (c.name === null || c.tested === false || !isSnowflake(c.id));

export function channelsStep(cmd: ChannelInput, log: ChannelInput): StepState {
  if (!isSet(cmd) && !isSet(log)) return { done: false, text: "Un salon pour les commandes, un pour les messages" };
  if (isBad(cmd)) return { done: false, text: "Salon de commandes à corriger", tone: "warn" };
  if (isBad(log)) return { done: false, text: "Salon des messages à corriger", tone: "warn" };
  const c = isSet(cmd) ? (cmd.name ? `Commandes dans #${cmd.name}` : "Salon de commandes choisi") : "Pas de salon de commandes";
  const l = isSet(log) ? (log.name ? `messages dans #${log.name}` : "salon des messages choisi") : "pas de salon pour les messages";
  return { done: isSet(cmd), text: `${c}, ${l}` };
}

export function accessStep(restrict: boolean, ids: string[], names: Record<string, string>): StepState {
  if (!restrict || ids.length === 0) return { done: false, text: "Tout le salon peut piloter vos encodages", tone: "warn" };
  const shown = ids.slice(0, 3).map((id) => names[id] ?? id);
  const rest = ids.length - shown.length;
  return { done: true, text: shown.join(", ") + (rest > 0 ? ` et ${rest} autre${rest > 1 ? "s" : ""}` : "") };
}

export function messagesStep(i: {
  on: Record<DiscordNotifId, boolean>; hasChannel: boolean; onError: boolean; onSummary: boolean; hasTarget: boolean;
}): StepState {
  const on = DISCORD_NOTIF_IDS.filter((id) => i.on[id]);
  if (on.length === 0) return { done: false, text: "Aucun message" };
  if (!i.hasChannel) return { done: false, text: "Choisissez d'abord le salon des messages" };
  const list = on.map((id, n) => (n ? DISCORD_NOTIF_LABELS[id].toLowerCase() : DISCORD_NOTIF_LABELS[id])).join(", ");
  const when = [i.onError ? "en cas d'erreur" : "", i.onSummary ? "à la fin du lot" : ""].filter(Boolean).join(" et ");
  if (when && !i.hasTarget) return { done: false, text: `${list}. Personne à mentionner`, tone: "warn" };
  return { done: true, text: when ? `${list}. Mention ${when}` : list };
}

export function logSummary(entries: BotLogEntry[]): string {
  const n = entries.length, e = entries.filter((x) => x.type === "error").length;
  if (n === 0) return "Aucun événement";
  return `${n} événement${n > 1 ? "s" : ""}${e ? `, ${e} erreur${e > 1 ? "s" : ""}` : ""}`;
}

/** Étape qui contient le texte cherché (palette, recherche des paramètres) ; sans texte reconnu, celle de la vue demandée. */
export function stepFor(sub: string | undefined, anchor: string | undefined): StepId | null {
  const a = anchor ?? "";
  if (/^(connecter|token)/i.test(a)) return "token";
  if (/^(choisir les salons|salon)/i.test(a)) return "channels";
  if (/^choisir qui/i.test(a)) return "access";
  if (/^commandes/i.test(a)) return "commands";
  if (/^vérifier/i.test(a)) return "check";
  if (/^journal/i.test(a)) return "log";
  return sub === "notifs" ? "messages" : null;
}
