// logFeed.ts — fil d'activité du journal : entrées rangées par moment (démarrage, lot, entre deux lots), messages
// identiques consécutifs regroupés (« ×4 »), filtres « Problèmes » et recherche. Pur (aucune dépendance Svelte) :
// le journal garde toutes ses lignes, seul l'affichage est regroupé.

import { plural } from "#lib/utils";

export type FeedLevel = "info" | "warn" | "error" | "success";
export type SectionKind = "start" | "batch" | "idle";

export interface FeedEntry {
  id: number;
  msg: string;
  level: FeedLevel;
  detail?: string;
  at?: number;
  section?: { id: number; kind: SectionKind; at: number };
}

export interface FeedLine {
  /** Id de la première entrée du groupe (clé d'affichage, détail déplié). */
  key: number;
  level: FeedLevel;
  /** Heure « 20:12 » (vide si inconnue). */
  time: string;
  text: string;
  detail?: string;
  /** Nombre d'entrées identiques regroupées (1 = seule). */
  count: number;
  /** Heures complètes (« 20:12:04 ») de chaque occurrence, pour l'infobulle. */
  times: string[];
}

export interface FeedSection {
  key: number;
  kind: SectionKind;
  /** « Démarrage · 00:12 », « Lot de 20:03 », « Hors lot · 20:12 ». */
  label: string;
  /** « 1 alerte · 12 messages ». */
  summary: string;
  lines: FeedLine[];
}

export interface FeedOptions {
  problemsOnly?: boolean;
  query?: string;
}

const TIME_RE = /^\[(\d{1,2}:\d{2}:\d{2})\]\s*/;

/** Sépare l'heure posée par le store (« [13:22:04] … ») du message. */
export function splitTime(msg: string): { time: string; text: string } {
  const m = TIME_RE.exec(msg);
  return m ? { time: m[1], text: msg.slice(m[0].length) } : { time: "", text: msg };
}

/** Texte affiché : sans les filets décoratifs (« ── … ── ») ni l'indentation des sous-lignes. */
export function cleanText(text: string): string {
  return text.replace(/^[\s─]+/, "").replace(/[\s─]+$/, "");
}

const hhmm = (time: string) => time.replace(/^(\d{1,2}:\d{2}):\d{2}$/, "$1");
const clockOf = (ms: number) => new Date(ms).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

export function sectionLabel(kind: SectionKind, at: number): string {
  const t = clockOf(at);
  if (kind === "batch") return `Lot de ${t}`;
  if (kind === "idle") return `Hors lot · ${t}`;
  return `Démarrage · ${t}`;
}

export const isProblem = (level: FeedLevel) => level === "warn" || level === "error";

function sectionSummary(entries: readonly FeedEntry[]): string {
  const warn = entries.filter((e) => e.level === "warn").length;
  const error = entries.filter((e) => e.level === "error").length;
  return [
    error > 0 ? plural(error, "erreur") : "",
    warn > 0 ? plural(warn, "alerte") : "",
    plural(entries.length, "message"),
  ].filter(Boolean).join(" · ");
}

/** Regroupe les entrées (dans l'ordre du journal) en sections, puis fusionne les messages identiques consécutifs. */
export function buildFeed(entries: readonly FeedEntry[], opts: FeedOptions = {}): FeedSection[] {
  const q = (opts.query ?? "").trim().toLowerCase();
  const keep = (e: FeedEntry) =>
    (!opts.problemsOnly || isProblem(e.level)) &&
    (q === "" || e.msg.toLowerCase().includes(q) || (e.detail?.toLowerCase().includes(q) ?? false));

  // Sections dans l'ordre d'apparition ; une entrée sans section (ancienne) rejoint celle qui la précède.
  const groups: { key: number; kind: SectionKind; at: number; all: FeedEntry[] }[] = [];
  for (const e of entries) {
    const s = e.section;
    const last = groups[groups.length - 1];
    if (!s) {
      if (last) last.all.push(e);
      else groups.push({ key: 0, kind: "start", at: e.at ?? 0, all: [e] });
    } else if (last && last.key === s.id) {
      last.all.push(e);
    } else {
      groups.push({ key: s.id, kind: s.kind, at: s.at, all: [e] });
    }
  }

  const out: FeedSection[] = [];
  for (const g of groups) {
    const lines: FeedLine[] = [];
    for (const e of g.all) {
      if (!keep(e)) continue;
      const { time, text } = splitTime(e.msg);
      const clean = cleanText(text);
      const prev = lines[lines.length - 1];
      // Fusion : même niveau, même texte, sans détail (un détail est propre à son entrée).
      if (prev && !prev.detail && !e.detail && prev.level === e.level && prev.text === clean) {
        prev.count++;
        prev.times.push(time);
        continue;
      }
      lines.push({ key: e.id, level: e.level, time: hhmm(time), text: clean, detail: e.detail, count: 1, times: [time] });
    }
    if (lines.length === 0) continue;
    out.push({ key: g.key, kind: g.kind, label: sectionLabel(g.kind, g.at), summary: sectionSummary(g.all), lines });
  }
  return out;
}

/** Texte copié : toutes les entrées gardées par les filtres, une par ligne, détail indenté (rapport de bug). */
export function feedCopyText(entries: readonly FeedEntry[], opts: FeedOptions = {}): string {
  const q = (opts.query ?? "").trim().toLowerCase();
  return entries
    .filter((e) => (!opts.problemsOnly || isProblem(e.level)) &&
      (q === "" || e.msg.toLowerCase().includes(q) || (e.detail?.toLowerCase().includes(q) ?? false)))
    .map((e) => (e.detail ? `${e.msg}\n${e.detail.replace(/^/gm, "    ")}` : e.msg))
    .join("\n");
}
