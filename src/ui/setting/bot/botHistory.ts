// botHistory.ts — derniers messages envoyés (encodage : application ; calendrier : Worker) et explication des erreurs du
// bot. Pur (aucune dépendance Svelte / Tauri).

export interface SentMessage { at: number; kind: string; text: string; channel: string; error?: string }

const KINDS: Record<string, string> = {
  start: "Début du lot", file_done: "Fichier terminé", progress: "Avancement", summary: "Fin du lot", error: "Erreur",
  stats: "Statistiques", daily: "Message du jour",
  list_release: "Ma liste : sortie", list_postpone: "Ma liste : report", list_weekly: "Ma liste : semaine",
};
export const kindLabel = (kind: string): string => KINDS[kind] ?? "Message";

/** Les deux historiques réunis, le plus récent en tête. */
export const mergeHistory = (...lists: (readonly SentMessage[] | undefined)[]): SentMessage[] =>
  lists.flatMap((l) => l ?? []).sort((a, b) => b.at - a.at);

const WEEK_MS = 7 * 86_400_000;
export const recentFailures = (list: readonly SentMessage[], now: number): number =>
  list.filter((m) => m.error && now - m.at < WEEK_MS).length;

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
/** « 21:40 » aujourd'hui, « 30/12 » sinon. */
export function shortTime(at: number, now: number): string {
  const d = new Date(at);
  return sameDay(d, new Date(now))
    ? d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
}

export interface BotProblem { title: string; advice: string; /** Le token est en cause : proposer de le changer. */ token: boolean }

/** Erreur du bot en clair : ce qui s'est passé, et quoi faire. Le texte d'origine reste copiable. */
export function explainBotError(raw: string): BotProblem {
  if (/\b(401|4004)\b/.test(raw)) return { title: "Discord a refusé le token.", advice: "Il a sans doute été réinitialisé. Copiez le nouveau depuis le portail Discord.", token: true };
  if (/\b4014\b/.test(raw)) return { title: "Discord refuse une autorisation du bot.", advice: "Activez les « Privileged Gateway Intents » du bot sur le portail Discord.", token: false };
  if (/\b(403|50001|50013)\b|droits/i.test(raw)) return { title: "Le bot n'a pas les droits nécessaires.", advice: "Autorisez-le à voir le salon, à y écrire et à intégrer des liens.", token: false };
  if (/réseau|dns|connect|timed? ?out|unreachable/i.test(raw)) return { title: "Discord est injoignable.", advice: "Vérifiez votre connexion à Internet. Le bot réessaie tout seul.", token: false };
  return { title: "Le bot a rencontré une erreur.", advice: raw, token: false };
}
