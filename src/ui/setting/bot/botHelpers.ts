// botHelpers.ts — aides de la page Bot Discord : lecture d'un lien de salon, lien d'invitation, résultats de test, ce qui manque
// pour démarrer. Pur (aucune dépendance Svelte / Tauri).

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
