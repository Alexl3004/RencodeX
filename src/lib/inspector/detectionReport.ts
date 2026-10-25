// detectionReport.ts — rapport de mesure de la détection (Paramètres › Détection › « Copier le rapport »).
//
// Pur : transforme la liste de fichiers en tableau Markdown au format de docs/dev/mesure-detection.md
// (Fichier | Type attendu | Type obtenu | Source | Confiance | Correct ?). « Type attendu » et « Correct ? » restent
// vides : c'est l'utilisateur qui juge. Aucune décision de type ici (tout vient de `detectionView`).
// Vie privée : seul le NOM du fichier est exporté, jamais son chemin.

import type { AppFile } from "#lib/stores/types";
import { detectionView } from "./detectionView";

export interface ReportRow {
  file: string;
  obtained: string;
  source: string;
  confidence: string;
}

export interface ReportCounts {
  files: number;
  remote: number;
  heuristic: number;
  override: number;
  exact: number;
  close: number;
  ambiguous: number;
  none: number;
  unreachable: number;
  stale: number;
  fromCache: number;
}

/** Confiance telle qu'écrite dans le tableau ; « Injoignable » alimente la ligne Unreachable du score. */
function confidenceCell(file: AppFile, active: boolean): string {
  const v = detectionView(file, active);
  if (v.overridden) return "—";
  if (v.unreachable) return "Injoignable";
  if (v.disabled) return "—";
  const stored = file.remote_kind;
  const base = v.confidenceLabel ?? (stored ? "—" : "En attente");
  return stored?.stale ? `${base} (périmée)` : base;
}

export function reportRows(files: readonly AppFile[], active: boolean): ReportRow[] {
  return files.map((f) => {
    const v = detectionView(f, active);
    return { file: f.filename, obtained: v.typeLabel, source: v.sourceLabel, confidence: confidenceCell(f, active) };
  });
}

export function reportCounts(files: readonly AppFile[], active: boolean): ReportCounts {
  const c: ReportCounts = {
    files: files.length, remote: 0, heuristic: 0, override: 0, exact: 0, close: 0, ambiguous: 0, none: 0,
    unreachable: 0, stale: 0, fromCache: 0,
  };
  for (const f of files) {
    const v = detectionView(f, active);
    c[v.source]++;
    if (v.unreachable) { c.unreachable++; continue; }
    const r = f.remote_kind;
    if (!r || !active) continue;
    c[r.confidence]++;
    if (r.stale) c.stale++;
    if (r.from_cache) c.fromCache++;
  }
  return c;
}

/** Échappe `|` (séparateur de colonnes) et neutralise les retours à la ligne d'un nom de fichier. */
const cell = (s: string): string => s.replace(/[\r\n]+/g, " ").replace(/\|/g, "\\|").trim();

/** Tableau complet, prêt à coller sous « ## Jeu de test ». */
export function reportMarkdown(files: readonly AppFile[], active: boolean): string {
  const rows = reportRows(files, active);
  const head = ["| Fichier | Type attendu | Type obtenu | Source | Confiance | Correct ? |", "|---|---|---|---|---|---|"];
  const body = rows.map((r) => `| ${cell(r.file)} |  | ${cell(r.obtained)} | ${cell(r.source)} | ${cell(r.confidence)} |  |`);
  const c = reportCounts(files, active);
  const note = [
    `<!-- Détection ${active ? "active" : "désactivée"} · ${c.files} fichier${c.files > 1 ? "s" : ""} · `
      + `base ${c.remote} / heuristique ${c.heuristic} / forcé ${c.override} · exacte ${c.exact} / proche ${c.close} / `
      + `ambiguë ${c.ambiguous} / aucune ${c.none} / injoignable ${c.unreachable} · cache ${c.fromCache} / périmée ${c.stale} -->`,
  ];
  return [...head, ...body, "", ...note].join("\n");
}
