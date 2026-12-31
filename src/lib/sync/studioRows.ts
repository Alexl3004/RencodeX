// studioRows.ts — Studio : la liste unique (répliques, chapitres et passages retirés dans l'ordre de la vidéo).
//
// Logique pure, testée. Les chapitres servent de titres à leurs répliques ; un passage retiré vient avant les répliques
// qu'il retire, elles-mêmes marquées `removed`. Les textes restent bruts : la liste ne met en forme que les lignes visibles.

import { filterCues } from "#lib/subtitles/syncModel";
import type { SubtitleCue } from "#lib/subtitles/subtitleModel";
import type { SyncEntry } from "#lib/inspector/syncEntries";

export type RowKind = "chapter" | "cut" | "cue";

export interface StudioRow {
  kind: RowKind;
  /** Rang dans la liste de l'outil (réplique, chapitre ou passage). */
  index: number;
  startMs: number;
  endMs: number;
  text: string;
  /** Réplique qui commence dans un passage retiré. */
  removed: boolean;
}

type Span = { startMs: number; endMs: number };

const ORDER: Record<RowKind, number> = { chapter: 0, cut: 1, cue: 2 };

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function studioRows(src: {
  cues?: readonly SubtitleCue[] | null;
  chapters?: readonly (Span & { title: string })[] | null;
  cuts?: readonly Span[] | null;
  query?: string;
  /** Ne montrer que les chapitres et les coupes (une recherche montre toujours les répliques trouvées). */
  hideCues?: boolean;
}): StudioRow[] {
  const q = fold((src.query ?? "").trim());
  const cuts = src.cuts ?? [];
  const inCut = (ms: number) => cuts.some((c) => ms >= c.startMs && ms < c.endMs);
  const out: StudioRow[] = [];
  (src.chapters ?? []).forEach((c, index) => {
    if (!q || fold(c.title).includes(q)) out.push({ kind: "chapter", index, startMs: c.startMs, endMs: c.endMs, text: c.title, removed: false });
  });
  if (!q) cuts.forEach((c, index) => out.push({ kind: "cut", index, startMs: c.startMs, endMs: c.endMs, text: "", removed: false }));
  if (q || !src.hideCues) {
    for (const { cue, index } of filterCues(src.cues ?? [], src.query ?? "")) {
      out.push({ kind: "cue", index, startMs: cue.startMs, endMs: cue.endMs, text: cue.text, removed: inCut(cue.startMs) });
    }
  }
  return out.sort((a, b) => a.startMs - b.startMs || ORDER[a.kind] - ORDER[b.kind] || a.index - b.index);
}

/** Rang de la ligne d'un élément ; −1 si elle n'est pas affichée. */
export const rowOf = (rows: readonly StudioRow[], kind: RowKind, index: number | null): number =>
  index === null ? -1 : rows.findIndex((r) => r.kind === kind && r.index === index);

/** Ligne où aller avec ↑ / ↓ : la voisine ; sans ligne choisie, la première qui commence à la position ou après. */
export function stepRow(rows: readonly StudioRow[], from: number, dir: 1 | -1, atMs: number): number {
  if (rows.length === 0) return -1;
  if (from >= 0) return Math.min(rows.length - 1, Math.max(0, from + dir));
  const next = rows.findIndex((r) => r.startMs >= atMs);
  if (dir === 1) return next < 0 ? rows.length - 1 : next;
  return next < 0 ? rows.length - 1 : Math.max(0, next - 1);
}

/** Temps court : « 1:10,6 », « 1:02:03,250 » ; `decimals` 0 = sans fraction. Tronqué, jamais arrondi au-dessus. */
export function clock(ms: number, decimals = 1): string {
  const t = Math.max(0, Math.round(ms));
  const h = Math.floor(t / 3_600_000);
  const m = Math.floor(t / 60_000) % 60;
  const s = String(Math.floor(t / 1000) % 60).padStart(2, "0");
  const frac = decimals > 0 ? `,${String(t % 1000).padStart(3, "0").slice(0, decimals)}` : "";
  return `${h > 0 ? `${h}:${String(m).padStart(2, "0")}` : m}:${s}${frac}`;
}

/** Choix de piste de la frise : « Français · SRT » (sans « Sous-titre 2 »), sauf si deux pistes portaient le même nom. */
export function trackOptions(entries: readonly SyncEntry[]): { value: string; label: string }[] {
  const short = entries.map((e) => e.label.split(" · ").slice(1).join(" · ") || e.label);
  return entries.map((e, i) => ({ value: e.key, label: short.filter((s) => s === short[i]).length > 1 ? e.label : short[i] }));
}
