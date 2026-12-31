// trackGroupsModel.ts — onglet Pistes à PLUSIEURS fichiers, logique pure : une saison se lit et se règle en une seule liste.
//
// Les fichiers qui ont exactement les mêmes pistes dans leur source forment un groupe (`groupByTracks`). Ses pistes sont
// fusionnées ligne à ligne (`mergeTracks`) ; ce qui diffère d'un fichier à l'autre après réglage est dit en toutes lettres
// (« Gardée, sauf dans E05 »). Aucun store ici : les écritures sont dans `fileTracks.ts`.

import { tracksEditable } from "#lib/stores/encoding/fileEvents";
import { streamSignature } from "#lib/stores/files/sameStructure";
import type { AppFile } from "#lib/stores/types";
import { episodeCode, parseSeasonEpisode } from "#lib/subtitles/searchModel";
import type { PisteCardMode } from "./pisteCardModel";
import { computeDelta } from "./trackDelta";
import { changeLines, lineFormat, lineLang, lineTitle, tracksHead, unmatchedText } from "./trackLinesModel";
import type { TrackContext, TrackModel, TrackView } from "./tracksModel";

type NamedFile = Pick<AppFile, "path" | "filename" | "cleaned">;

/** Ce qu'il faut d'un fichier (sous-ensemble de `FileTracks`). */
export interface GroupEntry {
  file: NamedFile & Pick<AppFile, "status" | "streams">;
  views: { after: TrackView[]; before: Map<number, TrackView> };
}

export interface TrackGroup<E extends GroupEntry = GroupEntry> {
  /** Stable tant que les sources ne changent pas : les réglages n'y entrent pas. */
  key: string;
  entries: E[];
  /** Fichier en file, encodé, en analyse… : seul dans son groupe, jamais modifiable. */
  locked: boolean;
}

/**
 * Regroupe les fichiers aux pistes identiques : même disposition (`streamSignature`), et mêmes région et drapeau « forcé »
 * dans la source, pour ne jamais régler ensemble une VFF et une VFQ, ou des sous-titres forcés et complets.
 * Le plus grand groupe d'abord, puis l'ordre de la liste ; les fichiers verrouillés à la fin.
 */
export function groupByTracks<E extends GroupEntry>(entries: readonly E[]): TrackGroup<E>[] {
  const groups = new Map<string, TrackGroup<E>>();
  for (const e of entries) {
    const locked = !tracksEditable(e.file);
    const sig = streamSignature(e.file.streams);
    const source = [...e.views.before.values()].filter((t) => t.kind !== "video").map((t) => `${t.region}${t.isForced ? "!" : ""}`).join(",");
    const key = locked || !sig ? `=${e.file.path}` : `${sig}#${source}`;
    const g = groups.get(key);
    if (g) g.entries.push(e);
    else groups.set(key, { key, entries: [e], locked });
  }
  return [...groups.values()].sort((a, b) => Number(a.locked) - Number(b.locked) || b.entries.length - a.entries.length);
}

// ── Nommer des fichiers ──────────────────────────────────────────────────────

/** « E05 », « E01 à E06, E08 » ; `null` : on ne sait nommer ces fichiers que par leur nom. */
export type FileNamer = (files: readonly NamedFile[]) => string | null;

/** Numéros d'épisode si toute la sélection est une même série ; la saison n'est écrite que s'il y en a plusieurs. */
export function fileNamer(all: readonly NamedFile[]): FileNamer {
  const codes = new Map(all.map((f) => [f.path, parseSeasonEpisode(f.cleaned?.season_episode)]));
  const titles = new Set(all.map((f) => (f.cleaned?.title ?? "").trim().toLowerCase()));
  const seen = new Set([...codes.values()].map((c) => (c ? `${c.season}/${c.episode}` : "")));
  // Deux séries mêlées, un épisode sans numéro ou en double : « E05 » serait ambigu.
  if (titles.size !== 1 || seen.has("") || seen.size !== all.length) return () => null;
  const seasons = new Set([...codes.values()].map((c) => c?.season));
  const text = (c: { season: number; episode: number }) => (seasons.size > 1 ? episodeCode(c.season, c.episode) : `E${String(c.episode).padStart(2, "0")}`);
  return (files) => {
    const list = files.flatMap((f) => codes.get(f.path) ?? []).sort((a, b) => a.season - b.season || a.episode - b.episode);
    if (list.length === 0) return null;
    const runs: (typeof list)[] = [];
    for (const c of list) {
      const run = runs.at(-1);
      const last = run?.at(-1);
      if (run && last && last.season === c.season && last.episode + 1 === c.episode) run.push(c);
      else runs.push([c]);
    }
    return runs.map((r) => (r.length > 2 ? `${text(r[0])} à ${text(r[r.length - 1])}` : r.map(text).join(", "))).join(", ");
  };
}

/** Pour finir une phrase (« sauf dans … ») : épisodes, sinon le nom du fichier s'il est seul, sinon leur nombre. */
export const where = (files: readonly NamedFile[], name: FileNamer): string => name(files) ?? (files.length === 1 ? files[0].filename : `${files.length} fichiers`);

/** Titre d'un groupe : « 10 fichiers : E01 à E10 », « 1 fichier : E07 », « Soul.2020.mkv ». */
export function groupTitle(files: readonly NamedFile[], name: FileNamer): string {
  const count = `${files.length} fichier${files.length > 1 ? "s" : ""}`;
  const eps = name(files);
  return eps ? `${count} : ${eps}` : files.length === 1 ? files[0].filename : count;
}

// ── Fusion ───────────────────────────────────────────────────────────────────

/** Ce qu'une ligne montre en plus quand elle vaut pour plusieurs fichiers. */
export interface GroupCell {
  /** Gardée dans une partie des fichiers seulement. */
  keptPartly: boolean;
  /** Drapeau posé dans une partie des fichiers seulement : texte de l'infobulle ; "" sinon. */
  defaultPartly: string;
  forcedPartly: string;
  langDiffers: boolean;
  titleDiffers: boolean;
  formatDiffers: boolean;
  /** Une phrase par écart entre les fichiers. */
  notes: string[];
}

export interface MergedTracks {
  /** Une vue par piste, dans l'ordre du premier fichier. Un drapeau n'y est posé que s'il l'est partout. */
  tracks: TrackView[];
  before: Map<number, TrackView>;
  cells: Map<number, GroupCell>;
  /** Écarts d'un fichier avec la majorité du groupe : « Français audio retiré ». Absent = aucun. */
  exceptions: Map<string, string[]>;
}

/** Valeur la plus fréquente (la première en cas d'égalité) et rang des fichiers qui s'en écartent. */
export function majority<T>(values: readonly T[]): { value: T; odd: number[] } {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  const value = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  return { value, odd: values.flatMap((v, i) => (v === value ? [] : [i])) };
}

export function mergeTracks(entries: readonly GroupEntry[], mode: PisteCardMode, name: FileNamer): MergedTracks {
  const files = entries.map((e) => e.file);
  const out: MergedTracks = { tracks: [], before: new Map(), cells: new Map(), exceptions: new Map() };
  const except = (i: number, text: string) => out.exceptions.set(files[i].path, [...(out.exceptions.get(files[i].path) ?? []), text]);
  const at = (ranks: readonly number[]) => where(ranks.map((i) => files[i]), name);
  const source = mode === "before";
  const byIndex = entries.map((e) => (source ? e.views.before : new Map(e.views.after.map((t) => [t.index, t]))));

  for (const first of entries[0]?.views.after ?? []) {
    const views = byIndex.map((m) => m.get(first.index));
    // La vidéo n'entre pas dans la signature : elle peut manquer, ou ne pas avoir le même rang.
    const present = views.flatMap((v, i) => (v && v.kind === first.kind ? [{ v, i }] : []));
    if (present.length === 0) continue;
    const pick = <T>(get: (v: TrackView) => T, from = present) => {
      const m = majority(from.map((p) => get(p.v)));
      return { value: m.value, odd: m.odd.map((k) => from[k].i) };
    };
    const kept = present.filter((p) => p.v.included);
    const inc = pick((v) => v.included);
    const lang = pick(lineLang);
    const title = pick((v) => v.title.trim());
    const format = pick((v) => { const f = lineFormat({ ...v, included: true }, mode); return `${f.text}|${f.from}`; });
    const delay = pick((v) => v.delayMs);
    const isDefault = pick((v) => v.isDefault, kept.length ? kept : present);
    const isForced = pick((v) => v.isForced, kept.length ? kept : present);

    const base = present.find((p) => lineLang(p.v) === lang.value)!.v;
    const tech = present.find((p) => !format.odd.includes(p.i))!.v;
    const every = (get: (v: TrackView) => boolean) => present.every((p) => get(p.v));
    const partly = (get: (v: TrackView) => boolean) => {
      const n = present.filter((p) => get(p.v)).length;
      return n > 0 && n < present.length ? `dans ${n} fichier${n > 1 ? "s" : ""} sur ${present.length}` : "";
    };

    out.tracks.push({
      ...base,
      included: kept.length > 0,
      isDefault: every((v) => v.isDefault), isForced: every((v) => v.isForced), isCommentary: every((v) => v.isCommentary),
      isOriginal: every((v) => v.isOriginal), isSdh: every((v) => v.isSdh), isAudioDescription: every((v) => v.isAudioDescription),
      title: title.odd.length ? "" : base.title,
      delayMs: delay.odd.length ? 0 : base.delayMs,
      warned: present.some((p) => p.v.warned),
      codec: tech.codec, output: tech.output,
    });
    const before = entries[present[0].i].views.before.get(first.index);
    if (before) out.before.set(first.index, before);

    // ── Écarts, en phrases ──
    const notes: string[] = [];
    const what = `${lang.value} ${first.kind === "audio" ? "audio" : first.kind === "video" ? "vidéo" : "(sous-titres)"}`;
    const setting = (m: { value: boolean; odd: number[] }, yes: string, on: string, off: string) => {
      if (m.odd.length === 0) return;
      notes.push(m.value ? `${yes}, sauf dans ${at(m.odd)}` : `${yes} seulement dans ${at(m.odd)}`);
      for (const i of m.odd) except(i, `${what} ${m.value ? off : on}`);
    };
    setting(inc, "Gardée", "gardé", "retiré");
    if (kept.length > 0) {
      setting(isDefault, "Par défaut", "par défaut", "pas par défaut");
      setting(isForced, first.kind === "subtitle" ? "Forcés" : "Forcée", "forcé", "pas forcé");
    }
    if (lang.odd.length) { notes.push(`Langue différente dans ${at(lang.odd)}`); for (const i of lang.odd) except(i, `${what} : autre langue`); }
    // Deux titres qui ne font que répéter la langue ou le format ne sont pas une différence à signaler.
    if (new Set(present.map((p) => lineTitle(p.v))).size > 1) notes.push("Titre différent selon les fichiers");
    if (kept.length && format.odd.length && first.kind !== "video") notes.push(`Format différent dans ${at(format.odd)}`);
    if (kept.length && delay.odd.length) notes.push(delay.value === 0 ? `Décalée dans ${at(delay.odd)}` : "Décalage différent selon les fichiers");
    if (mode === "diff") {
      const by = new Map<string, number[]>();
      for (const { v, i } of present) {
        const b = entries[i].views.before.get(v.index);
        for (const line of b ? changeLines(v.kind, computeDelta(b, v)) : []) by.set(line, [...(by.get(line) ?? []), i]);
      }
      for (const [line, ranks] of by) notes.push(ranks.length === present.length ? line : `${line} (${at(ranks)})`);
    }

    out.cells.set(first.index, {
      keptPartly: inc.odd.length > 0,
      defaultPartly: partly((v) => v.isDefault),
      forcedPartly: partly((v) => v.isForced),
      langDiffers: lang.odd.length > 0,
      titleDiffers: title.odd.length > 0,
      formatDiffers: format.odd.length > 0,
      notes,
    });
  }

  // Ordre de sortie propre à un fichier : la liste montre celui du premier.
  const order = majority(entries.map((e) => e.views.after.map((t) => t.index).join(",")));
  if (!source) for (const i of order.odd) except(i, "ordre des pistes différent");
  return out;
}

// ── Textes de tête ───────────────────────────────────────────────────────────

/** Ce qui mérite l'attention dans la sortie d'un fichier. */
export function fileAlerts(ctx: Pick<TrackContext, "audioUnmatched" | "subUnmatched">, model: Pick<TrackModel, "warnings">, after: readonly TrackView[]): string[] {
  return [
    ctx.audioUnmatched ? unmatchedText("audio", ctx.audioUnmatched) : "",
    ctx.subUnmatched ? unmatchedText("subtitle", ctx.subUnmatched) : "",
    after.some((t) => t.kind === "audio" && t.included) ? "" : "Le fichier final n'aura pas de son.",
    ...[...model.warnings.audio, ...model.warnings.subtitle].map((w) => w.message),
  ].filter(Boolean);
}

/** Alertes d'un groupe, chacune une fois ; les fichiers concernés sont nommés s'ils ne le sont pas tous. */
export function groupAlerts(list: readonly { file: NamedFile; alerts: readonly string[] }[], name: FileNamer): string[] {
  const by = new Map<string, NamedFile[]>();
  for (const { file, alerts } of list) for (const a of new Set(alerts)) by.set(a, [...(by.get(a) ?? []), file]);
  return [...by].map(([a, files]) => (files.length === list.length ? a : `${where(files, name)} : ${a}`));
}

const names = (tracks: readonly TrackView[], kind: "audio" | "subtitle"): string =>
  [...new Set(tracks.filter((t) => t.kind === kind && t.included).map((t) => lineLang({ ...t, region: "" }).toLowerCase()))].join(", ");

/** Groupe replié, un seul fichier : « Audio : japonais. Sous-titres : anglais ». */
export const langSummary = (tracks: readonly TrackView[], external: readonly string[] = []): string => {
  const subs = [...new Set([names(tracks, "subtitle"), ...external.map((l) => l.toLowerCase())].filter(Boolean))].join(", ");
  return `Audio : ${names(tracks, "audio") || "aucun"}. Sous-titres : ${subs || "aucun"}`;
};

/** « 2 pistes audio, 1 sous-titre, 2 retirées ». `external` : sous-titres ajoutés. */
export function countSummary(tracks: readonly TrackView[], external: number, mode: PisteCardMode): string {
  const removed = mode === "before" ? 0 : tracks.filter((t) => t.kind !== "video" && !t.included).length;
  return `${tracksHead(tracks, external, mode).title}${removed ? `, ${removed} retirée${removed > 1 ? "s" : ""}` : ""}`;
}

/** Tête de l'onglet. `odd` : fichiers du groupe unique réglés autrement que les autres. */
export function groupsHead(groups: readonly TrackGroup[], first: readonly TrackView[], external: number, mode: PisteCardMode, odd: number): { title: string; note: string } {
  const open = groups.filter((g) => !g.locked);
  const total = groups.reduce((n, g) => n + g.entries.length, 0);
  const locked = groups.length - open.length;
  const big = open[0]?.entries.length ?? 0;
  if (big === 0) return { title: `${total} fichiers verrouillés`, note: "Leurs pistes ne changent plus" };
  if (big === total) {
    return {
      title: tracksHead(first, external, mode).title,
      note: `Mêmes pistes dans les ${total} fichiers${odd ? `, ${odd} réglé${odd > 1 ? "s" : ""} autrement` : ""}`,
    };
  }
  if (big > 1) return { title: `${big} fichiers sur ${total} ont les mêmes pistes`, note: total - big > 1 ? `${total - big} fichiers sont à part, plus bas` : "1 fichier est à part, plus bas" };
  const rest = locked ? `. ${locked} autre${locked > 1 ? "s ne sont" : " n'est"} plus modifiable${locked > 1 ? "s" : ""}` : "";
  return {
    title: open.length > 1 ? `${open.length} fichiers, tous différents` : `1 fichier modifiable sur ${total}`,
    note: `Cliquez sur un fichier pour voir ses pistes${rest}`,
  };
}

/** Pourquoi un fichier verrouillé ne se règle pas. */
export function lockedText(status: AppFile["status"]): string {
  switch (status) {
    case "done": return "Déjà encodé : ses pistes ne changent plus";
    case "error": return "L'encodage ou l'analyse a échoué";
    case "encoding": return "Encodage en cours : ses pistes ne changent plus";
    case "queued": return "En file d'attente : retirez-le de la file pour le régler";
    case "pending":
    case "analysing": return "Analyse en cours…";
    default: return "Ses pistes ne sont pas modifiables";
  }
}
