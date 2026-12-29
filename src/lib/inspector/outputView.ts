// outputView.ts — textes de l'onglet Sortie de l'inspecteur : résultat annoncé, titre que donnerait chaque réglage, partie du nom
// qui change d'un fichier à l'autre, conflit de nom. Lecture seule ; la décision du nom reste dans #lib/stores/tmdbNaming.
// Pur → testable seul (tests/outputView.test.ts).

import type { AppFile, TitleSource } from "#lib/stores/types";
import { tmdbIdTag, tmdbNamingOf } from "#lib/stores/tmdbNaming";
import type { BatchSummary, NameIssue, SizeView } from "./apercuModel";

type TitleFile = Pick<AppFile, "filename" | "cleaned" | "remote_kind" | "remote_state">;

const plural = (n: number, one: string, many: string) => (n > 1 ? many : one);

// ── Titre utilisé ────────────────────────────────────────────────────────────

export interface TitleChoice {
  value: TitleSource;
  label: string;
  /** Titre obtenu avec ce choix, ou pourquoi il ne change rien. */
  result: string;
}

const TITLE_LABELS: Record<TitleSource, string> = {
  file: "Celui du nom de fichier",
  tmdb_exact: "Celui de TMDB, si la correspondance est exacte",
  tmdb_close: "Celui de TMDB, même approchant",
};

const fileTitle = (f: TitleFile) => f.cleaned?.title || f.filename;

function titleWith(f: TitleFile, source: TitleSource, active: boolean): { title: string; tmdb: boolean } {
  const t = source === "file" || !active ? null : tmdbNamingOf(f.remote_kind, f.remote_state, source);
  return t?.title ? { title: t.title, tmdb: true } : { title: fileTitle(f), tmdb: false };
}

function titleResult(files: readonly TitleFile[], source: TitleSource, active: boolean): string {
  const used = files.map((f) => titleWith(f, source, active));
  const same = new Set(used.map((u) => u.title)).size === 1;
  const fromTmdb = used.filter((u) => u.tmdb).length;
  if (source === "file") return same ? used[0].title : "Un titre par fichier";
  if (!active) return same ? `${used[0].title}, car la détection TMDB est désactivée` : "Ceux des fichiers, car la détection TMDB est désactivée";
  if (fromTmdb === files.length && same) return used[0].title;
  if (files.length > 1) return `${fromTmdb} ${plural(fromTmdb, "titre", "titres")} sur ${files.length} pris sur TMDB`;
  return `${used[0].title}, faute de correspondance${source === "tmdb_exact" ? " exacte" : ""}`;
}

/** Les trois réglages de titre, avec ce que chacun donnerait pour ces fichiers. `active` : détection TMDB utilisable. */
export function titleChoices(files: readonly TitleFile[], active: boolean): TitleChoice[] {
  if (files.length === 0) return [];
  return (["file", "tmdb_exact", "tmdb_close"] as const).map((value) => ({ value, label: TITLE_LABELS[value], result: titleResult(files, value, active) }));
}

/** Ce que « Ajouter l'identifiant TMDB au nom » ajouterait. */
export function idSample(files: readonly TitleFile[], source: TitleSource): string {
  const tags = files.map((f) => tmdbIdTag(tmdbNamingOf(f.remote_kind, f.remote_state, source))).filter(Boolean);
  if (tags.length === 0) return files.length > 1 ? "Aucune correspondance sûre pour ces fichiers" : "Aucune correspondance sûre pour ce fichier";
  if (tags.length === files.length && new Set(tags).size === 1) return tags[0];
  return `Pour ${tags.length} ${plural(tags.length, "fichier", "fichiers")} sur ${files.length}`;
}

// ── Noms d'une sélection ─────────────────────────────────────────────────────

/** Nom découpé autour de l'épisode, seule partie qui change dans une saison ; `key` vide s'il n'y figure pas. */
export function nameParts(name: string, seasonEpisode: string | null | undefined): { head: string; key: string; tail: string } {
  const at = seasonEpisode ? name.toUpperCase().indexOf(seasonEpisode.toUpperCase()) : -1;
  if (!seasonEpisode || at < 0) return { head: name, key: "", tail: "" };
  const end = at + seasonEpisode.length;
  return { head: name.slice(0, at), key: name.slice(at, end), tail: name.slice(end) };
}

/** « 12 fichiers seront renommés » ; au passé une fois tous traités. */
export function renameTitle(b: Pick<BatchSummary, "count" | "readyCount" | "renamedCount">): string {
  if (b.renamedCount === 0) return "Aucun nom ne change";
  const n = b.renamedCount;
  const who = n === b.count ? `${n} ${plural(n, "fichier", "fichiers")}` : `${n} ${plural(n, "fichier", "fichiers")} sur ${b.count}`;
  return b.readyCount > 0 ? `${who} ${plural(n, "sera renommé", "seront renommés")}` : `${who} ${plural(n, "renommé", "renommés")}`;
}

// ── Taille ───────────────────────────────────────────────────────────────────

/** « Environ 410 Mo au lieu de 900 Mo, 3 min d'encodage ». */
export function sizeLine(s: SizeView): string {
  const time = s.timeLabel ? `, ${s.timeLabel.replace(/^≈\s*/, "").replace(/^environ\s+/i, "")} d'encodage` : "";
  if (!s.outputLabel) return `Taille finale non estimable, source de ${s.sourceLabel}${time}`;
  const out = s.outputLabel.replace(/^≈\s*/, "Environ ");
  if (!s.deltaLabel) return `${out.charAt(0).toUpperCase()}${out.slice(1)}, source de ${s.sourceLabel}${time}`;
  return `${out} au lieu de ${s.sourceLabel}${s.indicative ? " (ordre de grandeur)" : ""}${time}`;
}

// ── Conflit de nom ───────────────────────────────────────────────────────────

export interface ConflictView {
  title: string;
  /** Conséquence du réglage choisi ; `null` = le fichier est simplement numéroté. */
  effect: string | null;
}

const ONE: Record<NameIssue["reason"], string> = {
  exists: "Ce nom existe déjà",
  duplicate: "Même nom qu'un autre fichier",
  source: "Même nom que l'original",
};

/** Conflits de nom de la sélection, en une phrase ; `null` s'il n'y en a pas. */
export function conflictView(issues: readonly NameIssue[], count: number): ConflictView | null {
  const n = issues.length;
  if (n === 0) return null;
  const blocked = issues.filter((i) => i.outcome === "blocked").length;
  const replaced = issues.filter((i) => i.outcome === "overwritten").length;
  if (count === 1) {
    return { title: ONE[issues[0].reason], effect: blocked ? "Ce fichier ne sera pas encodé." : replaced ? "L'ancien fichier sera remplacé." : null };
  }
  const exists = issues.every((i) => i.reason === "exists");
  return {
    title: exists ? `${n} ${plural(n, "nom existe", "noms existent")} déjà` : `${n} ${plural(n, "nom", "noms")} en conflit`,
    effect: [
      blocked ? `${blocked} ${plural(blocked, "fichier ne sera pas encodé", "fichiers ne seront pas encodés")}.` : "",
      replaced ? `${replaced} ${plural(replaced, "ancien fichier sera remplacé", "anciens fichiers seront remplacés")}.` : "",
    ].filter(Boolean).join(" ") || null,
  };
}
