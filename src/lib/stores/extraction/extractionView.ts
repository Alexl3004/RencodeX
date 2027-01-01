// extractionView.ts — textes et regroupements de la fenêtre d'extraction, logique pure.
//
// Une saison se lit et se coche en une seule liste : les fichiers d'une même série forment un groupe, et leurs pistes de même
// langue, même rôle et même titre une seule ligne. Ce qui diffère d'un épisode à l'autre est dit en toutes lettres
// (« Dans 11 épisodes, absent de E05 »). Aucune écriture ici : cocher passe par le store.

import { fileNamer, where, type FileNamer } from "#lib/inspector/trackGroupsModel";
import { subtitleCodecName } from "#lib/inspector/infosModel";
import { lineTitle } from "#lib/inspector/trackLinesModel";
import { langName } from "#lib/stores/naming";
import { parseSeasonEpisode } from "#lib/subtitles/searchModel";
import type { AppFile } from "#lib/stores/types";
import { fileName } from "./extractionModel";
import { trackId, type ExtractPhase, type ExtractSummary, type PlanFile, type PlanTrack, type TrackRunStatus } from "./extraction.types";
import type { SubExtractFormat, SubExtractNaming, SubExtractPathMode } from "#lib/stores/types";

const plural = (n: number, one: string): string => `${n} ${one}${n > 1 ? "s" : ""}`;

type NamedFile = Pick<AppFile, "path" | "filename" | "cleaned">;

/** Une piste d'un fichier précis. */
export interface TrackRef { path: string; track: PlanTrack }

export interface TrackRow {
  key: string;
  /** « Français », « Langue inconnue ». */
  lang: string;
  /** « Forcés, par défaut » ; "" si rien à préciser. */
  role: string;
  refs: TrackRef[];
  /** Fichiers du groupe qui n'ont pas cette piste. */
  missing: NamedFile[];
}

export interface FileGroup {
  key: string;
  title: string;
  /** « 12 épisodes », « 3 sous-titres ». */
  detail: string;
  files: { file: NamedFile; refs: TrackRef[] }[];
  rows: TrackRow[];
  name: FileNamer;
}

export interface ExtractionList {
  groups: FileGroup[];
  /** Fichiers sans rien à extraire : illisibles, ou sans sous-titre. */
  empty: { path: string; text: string; error: boolean }[];
}

const isUnd = (code: string): boolean => !code.trim() || code === "und";
export const extractLang = (code: string): string => (isUnd(code) ? "Langue inconnue" : langName(code));

/** Piste que l'on peut cocher : extractible, et pas déjà sur le disque avec la règle « laisser tel quel ». */
export const isPickable = (t: PlanTrack): boolean => t.extractable && t.collision !== "exists_skip";

export function trackRole(t: PlanTrack): string {
  const lang = extractLang(t.language);
  const full = lineTitle({ title: t.title, titleEdited: false, lang: t.language, langLabel: lang, region: "", isForced: t.forced });
  // « Français complet » à côté de « Français » : la langue est déjà écrite.
  const title = full.toLowerCase().startsWith(`${lang.toLowerCase()} `) ? full.slice(lang.length + 1).trim() : full;
  const parts = [t.forced && "forcés", t.sdh && !/malentendant/i.test(title) && "pour malentendants", title, t.default && "par défaut"].filter(Boolean).join(", ");
  return parts.charAt(0).toUpperCase() + parts.slice(1);
}

/** Même ligne d'un fichier à l'autre : langue, rôle, image ou texte, titre. Deux pistes identiques dans un fichier : par rang. */
function rowKeys(tracks: readonly PlanTrack[]): string[] {
  const seen = new Map<string, number>();
  return tracks.map((t) => {
    const base = [t.language, t.forced, t.sdh, t.is_image, t.title.trim().toLowerCase()].join("|");
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `${base}|${n}`;
  });
}

function buildRows(files: readonly { file: NamedFile; tracks: readonly PlanTrack[] }[]): TrackRow[] {
  const rows = new Map<string, TrackRef[]>();
  for (const f of files) {
    const keys = rowKeys(f.tracks);
    f.tracks.forEach((track, i) => {
      const refs = rows.get(keys[i]) ?? [];
      refs.push({ path: f.file.path, track });
      rows.set(keys[i], refs);
    });
  }
  return [...rows].map(([key, refs]) => {
    const has = new Set(refs.map((r) => r.path));
    const everyDefault = refs.every((r) => r.track.default);
    return {
      key, refs,
      lang: extractLang(refs[0].track.language),
      role: trackRole({ ...refs[0].track, default: everyDefault }),
      missing: files.filter((f) => !has.has(f.file.path)).map((f) => f.file),
    };
  });
}

/** Regroupe le plan par série et par saison ; un film, ou un fichier sans numéro d'épisode, reste seul. */
export function buildList(plan: readonly PlanFile[], fileOf: (path: string) => NamedFile | undefined): ExtractionList {
  const groups = new Map<string, { file: NamedFile; tracks: PlanTrack[] }[]>();
  const empty: ExtractionList["empty"] = [];
  const seasons = new Map<string, Set<number>>();
  const titleKey = (f: NamedFile) => (f.cleaned?.title ?? "").trim().toLowerCase();
  for (const p of plan) {
    const file = fileOf(p.path) ?? { path: p.path, filename: fileName(p.path) };
    if (p.error || p.tracks.length === 0) {
      empty.push({ path: p.path, error: !!p.error, text: p.error ? `${file.filename} : ${p.error}` : `${file.filename} ne contient aucun sous-titre.` });
      continue;
    }
    const ep = parseSeasonEpisode(file.cleaned?.season_episode);
    const title = titleKey(file);
    const key = ep && title ? `${title}#${ep.season}` : `=${p.path}`;
    if (ep && title) seasons.set(title, (seasons.get(title) ?? new Set()).add(ep.season));
    const g = groups.get(key);
    if (g) g.push({ file, tracks: p.tracks });
    else groups.set(key, [{ file, tracks: p.tracks }]);
  }
  return {
    empty,
    groups: [...groups].map(([key, files]) => {
      const first = files[0].file;
      const ep = parseSeasonEpisode(first.cleaned?.season_episode);
      const title = first.cleaned?.title?.trim();
      const many = files.length > 1;
      const count = files.reduce((n, f) => n + f.tracks.length, 0);
      return {
        key,
        // Un épisode seul garde son nom de fichier : le titre de la série ne dirait pas lequel.
        title: !title || (first.cleaned?.season_episode && !many) ? first.filename : ep && (seasons.get(titleKey(first))?.size ?? 0) > 1 ? `${title}, saison ${ep.season}` : title,
        detail: many ? plural(files.length, "épisode") : plural(count, "sous-titre"),
        files: files.map((f) => ({ file: f.file, refs: f.tracks.map((track) => ({ path: f.file.path, track })) })),
        rows: buildRows(files),
        name: fileNamer(files.map((f) => f.file)),
      };
    }),
  };
}

export const refsOf = (g: FileGroup): TrackRef[] => g.files.flatMap((f) => f.refs);

// ── Cases ────────────────────────────────────────────────────────────────────

export interface PickState {
  /** Pistes que l'on peut cocher, et celles qui le sont. */
  can: number;
  on: number;
  all: boolean;
  some: boolean;
}

export function pickState(refs: readonly TrackRef[], picked: ReadonlySet<string>): PickState {
  const list = refs.filter((r) => isPickable(r.track));
  const on = list.filter((r) => picked.has(trackId(r.path, r.track.key))).length;
  return { can: list.length, on, all: on > 0 && on === list.length, some: on > 0 && on < list.length };
}

/** Cases « par langue », la plus fréquente d'abord : utiles seulement quand la liste a plusieurs groupes. */
export function langPicks(groups: readonly FileGroup[]): { lang: string; refs: TrackRef[] }[] {
  if (groups.length < 2) return [];
  const m = new Map<string, TrackRef[]>();
  for (const r of groups.flatMap(refsOf)) {
    if (!isPickable(r.track)) continue;
    const lang = extractLang(r.track.language);
    m.set(lang, [...(m.get(lang) ?? []), r]);
  }
  return [...m].map(([lang, refs]) => ({ lang, refs })).sort((a, b) => b.refs.length - a.refs.length || a.lang.localeCompare(b.lang, "fr"));
}

// ── Une ligne ────────────────────────────────────────────────────────────────

export interface RowNote { text: string; tone: "" | "error" }

const COLLISIONS = [
  ["exists_skip", "Déjà extrait", "laissé tel quel"],
  ["exists_overwrite", "Déjà extrait", "sera remplacé"],
  ["renamed", "Nom déjà pris", "un numéro sera ajouté"],
] as const;

function blockedText(t: PlanTrack): string {
  if (t.action === "sup") return "Image : copié tel quel, sans conversion";
  if (t.extractable) return "";
  if (!t.is_image) return "Format non pris en charge";
  return t.codec === "hdmv_pgs_subtitle" ? "Image : ne peut pas devenir du texte" : "Image : extraction impossible";
}

/** Ce qu'il faut savoir d'une ligne, en phrases. `errors` : échecs du dernier lot. */
export function rowNotes(row: TrackRow, g: FileGroup, errors: Readonly<Record<string, string>> = {}): RowNote[] {
  const byPath = new Map(g.files.map((f) => [f.file.path, f.file]));
  const at = (refs: readonly TrackRef[]) => where(refs.flatMap((r) => byPath.get(r.path) ?? []), g.name);
  const many = g.files.length > 1;
  const out: RowNote[] = [];
  const add = (text: string, tone: RowNote["tone"] = "") => { if (text) out.push({ text, tone }); };

  add(blockedText(row.refs[0].track));
  if (row.missing.length > 0) {
    add(row.missing.length < row.refs.length ? `Dans ${plural(row.refs.length, "épisode")}, absent de ${where(row.missing, g.name)}` : `Seulement dans ${at(row.refs)}`);
  }
  for (const [id, what, then] of COLLISIONS) {
    const hit = row.refs.filter((r) => r.track.collision === id);
    if (hit.length > 0) add(many && hit.length < row.refs.length ? `${what} pour ${at(hit)}, ${then}` : `${what}, ${then}`);
  }
  // Une phrase par raison : la même erreur sur dix épisodes ne fait pas dix lignes.
  const reasons = new Map<string, TrackRef[]>();
  for (const r of row.refs) {
    const e = errors[trackId(r.path, r.track.key)];
    if (e) reasons.set(e, [...(reasons.get(e) ?? []), r]);
  }
  for (const [reason, refs] of reasons) add(many ? `${at(refs)} : ${reason}` : reason, "error");
  return out;
}

export interface RowAside { from: string; text: string; tone: "" | "ok" | "error" | "muted" }
const aside = (text: string, tone: RowAside["tone"] = "", from = ""): RowAside => ({ from, text, tone });

/** À droite, dans une colonne de largeur fixe : le format écrit, l'écart entre les épisodes, ou l'avancement. */
export function rowAside(row: TrackRow, g: FileGroup, picked: ReadonlySet<string>, statuses: Readonly<Record<string, TrackRunStatus>>, phase: ExtractPhase): RowAside {
  const ids = (refs: readonly TrackRef[]) => refs.map((r) => trackId(r.path, r.track.key));
  if (phase === "running" || phase === "paused" || phase === "done") {
    const ran = ids(row.refs).flatMap((id) => statuses[id] ?? []);
    const n = (...s: TrackRunStatus[]) => ran.filter((x) => s.includes(x)).length;
    if (ran.length === 0) return aside("Non demandé", "muted");
    if (n("error") > 0) return aside(`${n("error")} échec${n("error") > 1 ? "s" : ""}`, "error");
    if (phase !== "done") {
      if (ran.length > 1) return aside(`${ran.length - n("pending", "running")} sur ${ran.length}`);
      if (n("running")) return aside(phase === "paused" ? "En pause" : "En cours");
      if (n("pending")) return aside("En attente", "muted");
    }
    if (n("ok") === ran.length) return aside(ran.length > 1 ? "Extraits" : "Extrait", "ok");
    return n("ok") > 0 ? aside(`${n("ok")} sur ${ran.length}`) : aside(n("cancelled", "pending") > 0 ? "Arrêté" : "Ignoré", "muted");
  }
  const can = row.refs.filter((r) => isPickable(r.track));
  const off = can.filter((r) => !picked.has(trackId(r.path, r.track.key)));
  if (off.length > 0 && off.length < can.length) {
    const only = off.length === 1 ? g.name(g.files.filter((f) => f.file.path === off[0].path).map((f) => f.file)) : null;
    return aside(only ? `Sauf ${only}` : `${can.length - off.length} sur ${can.length}`);
  }
  const t = row.refs[0].track;
  const source = subtitleCodecName(t.codec);
  if (!t.extractable) return aside(source, "muted");
  const ext = /\.([^.\\/]+)$/.exec(t.out_path)?.[1]?.toUpperCase() ?? source;
  const same = row.refs.every((r) => r.track.codec === t.codec);
  return aside(ext, off.length === can.length ? "muted" : "", same && t.action === "text" && source !== ext ? `${source} →` : "");
}

// ── Colonne de droite et pied ─────────────────────────────────────────

export interface OutputOptions { format: SubExtractFormat; naming: SubExtractNaming; pathMode: SubExtractPathMode; zip: boolean }

/** Réglages d'une extraction lancée, en lecture seule. */
export const usedSettings = (o: OutputOptions): { label: string; value: string }[] => [
  { label: "Dossier", value: { source: "À côté de chaque vidéo", downloads: "Téléchargements", custom: "Autre dossier" }[o.pathMode] },
  { label: "Format", value: `${o.format.toUpperCase()}${o.zip ? ", dans un .zip" : ""}` },
  { label: "Nom", value: o.naming === "source" ? "Le même que la vidéo" : "Titre et épisode seulement" },
];

/** Échecs du dernier lot, un par raison : où (ou combien), et pourquoi. */
export function failures(s: ExtractSummary, list: ExtractionList): { where: string; reason: string }[] {
  const reasons = new Map<string, string[]>();
  const at = s.results.filter((r) => r.status === "error").map((r) => {
    const g = list.groups.find((x) => x.files.some((f) => f.file.path === r.path));
    const f = g?.files.find((x) => x.file.path === r.path);
    const t = f?.refs.find((x) => x.track.key === r.key)?.track;
    const name = (f && g && g.files.length > 1 && g.name([f.file]) && `${g.title} ${g.name([f.file])}`) || (g?.files.length === 1 ? g.title : fileName(r.path));
    const role = t ? trackRole(t) : "";
    return { where: [name, t && [extractLang(t.language), role.toLowerCase()].filter(Boolean).join(" ")].filter(Boolean).join(" · "), reason: r.error ?? "Raison inconnue" };
  });
  for (const f of at) reasons.set(f.reason, [...(reasons.get(f.reason) ?? []), f.where]);
  return [...reasons].map(([reason, w]) => ({ reason, where: w.length > 1 ? plural(w.length, "sous-titre") : w[0] }));
}

/** Phrase du pied une fois le lot terminé. */
export function doneLine(s: ExtractSummary): { text: string; tone: "ok" | "warn" } {
  const ok = `${s.ok} extrait${s.ok > 1 ? "s" : ""}`;
  if (s.cancelled) return { text: `Arrêté : ${s.ok > 0 ? `${plural(s.ok, "sous-titre")} déjà extrait${s.ok > 1 ? "s" : ""}` : "rien n'a été extrait"}`, tone: "warn" };
  if (s.errors > 0) return { text: `${ok}, ${s.errors} échec${s.errors > 1 ? "s" : ""}`, tone: "warn" };
  if (s.zip_error) return { text: `Archive non créée, fichiers laissés en place : ${s.zip_error}`, tone: "warn" };
  if (s.zip_path) return { text: `${ok} dans ${fileName(s.zip_path)}`, tone: "ok" };
  return { text: `${plural(s.ok, "sous-titre")} extrait${s.ok > 1 ? "s" : ""}${s.skipped ? `, ${s.skipped} ignoré${s.skipped > 1 ? "s" : ""}` : ""}`, tone: s.ok > 0 ? "ok" : "warn" };
}
