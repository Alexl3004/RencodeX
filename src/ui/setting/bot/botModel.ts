// botModel.ts — types, constantes et fonctions pures de l'onglet Bot Discord
// (validation d'ID, durées, libellés d'état, détection de modifications).

export type BotStatus = "connecting" | "connected" | "disconnected" | "error";

export interface BotProgress {
  file_index: number;
  file_total: number;
  file_name: string;
  percent: number;
  speed: number;
  remaining_file: number;
  remaining_total: number;
}

export type TestResult = { ok: boolean; message: string };

export type LogType = "info" | "error" | "success";

export interface BotLogEntry {
  /** Identifiant stable : clé d'affichage (deux messages identiques à la même seconde sont fréquents). */
  id: number;
  time: string;
  msg: string;
  type: LogType;
}

export type LogFilter = "all" | "error";

/** Dernier événement de connexion, horodaté (affiché « Reconnecté il y a 3 min »). */
export interface BotEvent { msg: string; at: number; kind: LogType }

export type BotAction = "pause" | "resume" | "cancel" | "skip";

/** Commandes slash : garder aligné avec `SLASH_COMMANDS` (src-tauri/src/services/discord_bot.rs). */
export const BOT_COMMANDS = [
  { cmd: "/status",  desc: "Progression de l'encodage en cours" },
  { cmd: "/queue",   desc: "Liste des fichiers en attente" },
  { cmd: "/skip",    desc: "Passer au fichier suivant" },
  { cmd: "/pause",   desc: "Mettre l'encodage en pause" },
  { cmd: "/resume",  desc: "Reprendre l'encodage" },
  { cmd: "/cancel",  desc: "Annuler l'encodage (avec confirmation)" },
  { cmd: "/panel",   desc: "Publier le panneau de contrôle en direct" },
  { cmd: "/history", desc: "Derniers encodages terminés (option : nombre)" },
  { cmd: "/stats",   desc: "Bilan global des encodages" },
  { cmd: "/fin",     desc: "Veille ou arrêt du PC à la fin du lot (liste blanche requise)" },
  { cmd: "/help",    desc: "Afficher l'aide" },
] as const;

// Cache UI seulement (évite le flash « Déconnecté » → « Connecté » au montage) :
// la source de vérité est get_bot_status() côté Rust.
export const LS_STATUS_KEY  = "rencodex:bot:status";
export const LS_BOTNAME_KEY = "rencodex:bot:name";
export const LS_SINCE_KEY   = "rencodex:bot:since";
export const LS_LOG_KEY     = "rencodex:bot:log";
export const LS_EVENT_KEY   = "rencodex:bot:lastEvent";

const U64_MAX = 18446744073709551615n;

/** Valide un ID Discord : numérique, 17–20 chiffres, tient dans un u64. Renvoie l'ID normalisé ou null. */
export function parseUserId(raw: string): string | null {
  const v = raw.trim();
  if (!/^\d{17,20}$/.test(v)) return null;
  const n = BigInt(v);
  if (n === 0n || n > U64_MAX) return null;
  return n.toString();
}

/** Durée de connexion : « 1h 05m » au-delà d'une heure, sinon « 4m 09s » ; « — » sans connexion. */
export function formatUptime(connectedSince: number | null, now: number): string {
  if (!connectedSince) return "—";
  const secs = Math.max(0, Math.floor((now - connectedSince) / 1000));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return h > 0
    ? `${h}h ${m.toString().padStart(2, "0")}m`
    : `${m}m ${s.toString().padStart(2, "0")}s`;
}

/** Secondes restantes → « 3m 05s » / « 42s » ; « — » si nul, négatif ou non fini. */
export function fmtSecs(s: number): string {
  if (!isFinite(s) || s <= 0) return "—";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return m > 0 ? `${m}m ${sec.toString().padStart(2, "0")}s` : `${sec}s`;
}

export function statusLabel(status: BotStatus): string {
  return status === "connected"  ? "Connecté"   :
         status === "connecting" ? "Connexion…" :
         status === "error"      ? "Erreur"     :
                                   "Déconnecté";
}

export function statusColor(status: BotStatus): string {
  return status === "connected"  ? "var(--color-success)"  :
         status === "connecting" ? "var(--color-accent)"   :
         status === "error"      ? "var(--color-danger)"   :
                                   "var(--color-subtext)";
}

export const sameIds = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x, i) => x === b[i]);

/** Le bot peut-il être démarré avec ces identifiants ? */
export const canStartBot = (token: string, cmdChannel: string) => !!token && !!cmdChannel;

/** Texte brut d'un journal (ancien → récent), une ligne par entrée. */
export function formatLogText(entries: BotLogEntry[]): string {
  return [...entries].reverse().map((l) => `${l.time} [${l.type}] ${l.msg}`).join("\n");
}

export function filterLog(entries: BotLogEntry[], filter: LogFilter): BotLogEntry[] {
  return filter === "error" ? entries.filter((e) => e.type === "error") : entries;
}

/** « à l'instant » / « il y a 3 min » / « il y a 2 h » / « il y a 4 j ». */
export function formatAgo(at: number, now: number): string {
  const s = Math.max(0, Math.floor((now - at) / 1000));
  if (s < 10) return "à l'instant";
  if (s < 60) return `il y a ${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `il y a ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `il y a ${h} h`;
  return `il y a ${Math.floor(h / 24)} j`;
}

/** Faut-il proposer « Sauvegarder et redémarrer » (bot actif ou en cours de connexion) ? */
export const canRestartAfterSave = (status: BotStatus) => status === "connected" || status === "connecting";

/** Ligne affichée du journal : les événements identiques qui se suivent n'en font qu'une. */
export interface LogGroup { entry: BotLogEntry; count: number; /** Heure du plus ancien. */ since: string; }

/** Regroupe les lignes identiques qui se suivent (journal récent en tête : `entry` est la plus récente). */
export function groupLog(entries: readonly BotLogEntry[]): LogGroup[] {
  const out: LogGroup[] = [];
  for (const entry of entries) {
    const last = out.at(-1);
    if (last && last.entry.msg === entry.msg && last.entry.type === entry.type) { last.count++; last.since = entry.time; }
    else out.push({ entry, count: 1, since: entry.time });
  }
  return out;
}
