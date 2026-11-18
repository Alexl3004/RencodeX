// analysisModel.ts — logique pure de l'onglet « Analyse » (Inspecteur › Avancé) : comment le nom du fichier a été découpé,
// d'où vient le titre cherché sur TMDB, et les métadonnées lues dans la source.
//
// Le découpage lui-même est fait côté Rust (`CleanedName`) ; il ne renvoie que les valeurs extraites, pas leur position.
// Ici on RETROUVE chaque valeur dans le nom (mots dans l'ordre, séparateurs . _ - espace indifférents, casse ignorée)
// pour l'afficher en segments : lecture seule, aucune décision de nommage ou de détection n'est prise ici.

import type { AppFile, CleanedName } from "#lib/stores/types";
import { lookupTitleOf } from "#lib/stores/files/remoteLookup";

/** Champs extraits du nom, dans l'ordre d'affichage. */
export const NAME_FIELDS = [
  "title", "year", "season_episode", "edition", "resolution", "source", "hdr", "provider", "audio_tags",
] as const satisfies readonly (keyof CleanedName)[];
export type NameField = (typeof NAME_FIELDS)[number];

export const NAME_FIELD_LABELS: Record<NameField, string> = {
  title: "Titre",
  year: "Année",
  season_episode: "Saison / Épisode",
  edition: "Édition",
  resolution: "Résolution",
  source: "Source",
  hdr: "HDR",
  provider: "Provider",
  audio_tags: "Tags audio",
};

/** Morceau du nom : une valeur extraite (`field`), un mot non retenu (`ignored`), ou un séparateur (`sep`). */
export type NameSegment =
  | { kind: "field"; text: string; field: NameField }
  | { kind: "ignored"; text: string }
  | { kind: "sep"; text: string };

export interface NameRow {
  field: NameField;
  label: string;
  /** Valeur extraite (vide = rien trouvé pour ce champ). */
  value: string;
  /** La valeur a été retrouvée telle quelle dans le nom (sinon : normalisée par l'analyse, pas de segment). */
  located: boolean;
}

export interface NameBreakdown {
  /** Nom analysé (sans extension). */
  stem: string;
  segments: NameSegment[];
  rows: NameRow[];
  /** Mots du nom qui ne correspondent à aucun champ. */
  ignored: string[];
}

const SEP_CHARS = "\\s._\\-";
const SEP_RE = new RegExp(`[${SEP_CHARS}\\[\\](){}+,]+`);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Expression qui retrouve une valeur dans le nom : ses mots dans l'ordre, n'importe quels séparateurs entre eux. */
function valuePattern(value: string): RegExp | null {
  const words = value.split(new RegExp(`[${SEP_CHARS}]+`)).filter(Boolean);
  if (words.length === 0) return null;
  return new RegExp(`(?<![A-Za-z0-9])${words.map(escapeRe).join(`[${SEP_CHARS}]+`)}(?![A-Za-z0-9])`, "i");
}

export function nameBreakdown(filename: string, cleaned: CleanedName | undefined | null): NameBreakdown {
  const stem = filename.replace(/\.[^.\\/]+$/, "");
  const claimed: { start: number; end: number; field: NameField }[] = [];
  const rows: NameRow[] = [];

  for (const field of NAME_FIELDS) {
    const value = (cleaned?.[field] ?? "").trim();
    let located = false;
    // Plusieurs tags audio possibles (« VOSTFR MULTI ») : chacun est cherché séparément.
    const parts = field === "audio_tags" ? value.split(/\s+/).filter(Boolean) : value ? [value] : [];
    for (const part of parts) {
      const re = valuePattern(part);
      if (!re) continue;
      // Première occurrence libre (une valeur déjà attribuée à un autre champ n'est pas reprise).
      let from = 0;
      while (from <= stem.length) {
        const m = re.exec(stem.slice(from));
        if (!m) break;
        const start = from + m.index, end = start + m[0].length;
        if (!claimed.some((c) => start < c.end && end > c.start)) {
          claimed.push({ start, end, field });
          located = true;
          break;
        }
        from = start + 1;
      }
    }
    rows.push({ field, label: NAME_FIELD_LABELS[field], value, located });
  }

  claimed.sort((a, b) => a.start - b.start);
  const segments: NameSegment[] = [];
  const ignored: string[] = [];
  const pushLoose = (text: string) => {
    // Reste du nom : mots non retenus et séparateurs, dans l'ordre.
    const re = new RegExp(SEP_RE.source, "g");
    let last = 0;
    for (const m of text.matchAll(re)) {
      if (m.index! > last) { const w = text.slice(last, m.index); segments.push({ kind: "ignored", text: w }); ignored.push(w); }
      segments.push({ kind: "sep", text: m[0] });
      last = m.index! + m[0].length;
    }
    if (last < text.length) { const w = text.slice(last); segments.push({ kind: "ignored", text: w }); ignored.push(w); }
  };
  let pos = 0;
  for (const c of claimed) {
    if (c.start > pos) pushLoose(stem.slice(pos, c.start));
    segments.push({ kind: "field", text: stem.slice(c.start, c.end), field: c.field });
    pos = c.end;
  }
  if (pos < stem.length) pushLoose(stem.slice(pos));
  return { stem, segments, rows, ignored };
}

/** D'où vient le titre envoyé à TMDB : le nom du fichier, un dossier parent, ou rien d'exploitable. */
export function lookupOrigin(file: Pick<AppFile, "cleaned" | "path">): { title: string | null; origin: string } {
  const title = lookupTitleOf(file);
  if (!title) return { title: null, origin: "Aucun titre exploitable (ni dans le nom, ni dans les dossiers)" };
  const own = (file.cleaned?.title ?? "").trim();
  return { title, origin: title === own ? "Titre extrait du nom du fichier" : "Nom du dossier parent (le titre du nom est inexploitable)" };
}

/** Tags globaux du conteneur, triés par clé (clé en minuscules pour la lecture). */
export function containerTags(tags: Record<string, string> | undefined | null): { key: string; value: string }[] {
  return Object.entries(tags ?? {})
    .filter(([, v]) => v !== undefined && v !== null && String(v).trim() !== "")
    .map(([k, v]) => ({ key: k.toLowerCase(), value: String(v) }))
    .sort((a, b) => a.key.localeCompare(b.key));
}
