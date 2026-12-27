// mediaHead.ts — titre et sous-ligne de la tête de l'inspecteur (« fiche média »), logique pure.
//  - un fichier : « Frieren · S01E01 », puis « 2023 · Animé · 23 min 40 s » ; le nom exact du fichier est en infobulle ;
//  - plusieurs : « 6 fichiers sélectionnés », puis l'œuvre commune (s'il y en a une) et la durée totale ;
//  - aucun : l'invite à choisir un fichier.

import type { AppFile } from "#lib/stores/types";
import { infoBlock, longClock } from "./inspectorSummary";

/** « 3 fichiers sélectionnés » / « 1 fichier sélectionné ». */
export function selectionTitle(count: number): string {
  return `${count} fichier${count > 1 ? "s" : ""} sélectionné${count > 1 ? "s" : ""}`;
}

export interface MediaHead {
  title: string;
  /** « S01E01 » : à part du titre, pour rester lisible quand un titre long est coupé. */
  episode: string;
  sub: string;
}

type HeadFile = Pick<AppFile, "filename" | "output_name" | "duration_secs" | "remote_kind" | "cleaned">;

const join = (parts: readonly string[]) => parts.filter(Boolean).join(" · ");
const SEASON = /^S(\d{1,3})E\d+/i;

/** Durée d'une sélection : « 2 h 22 min » au-delà d'une heure (les secondes n'apportent rien), sinon « 23 min 40 s ». */
export function totalClock(secs: number): string {
  if (!(secs > 0) || !Number.isFinite(secs)) return "";
  return secs >= 3600 ? longClock(secs).replace(/ \d{2} s$/, "") : longClock(secs);
}

const infoOf = (f: HeadFile) =>
  infoBlock({
    remote: f.remote_kind ?? null,
    cleanedTitle: f.cleaned?.title ?? "",
    cleanedYear: f.cleaned?.year ?? "",
    seasonEpisode: "",
    outputName: f.output_name || f.filename,
    general: [],
  });

/** « Frieren, saison 1 » si toute la sélection vient de la même œuvre (et de la même saison), sinon "". */
export function commonWork(files: readonly HeadFile[]): string {
  const titles = new Set(files.map((f) => (f.remote_kind?.title?.trim() || f.cleaned?.title?.trim()) ?? ""));
  const [title] = titles;
  if (titles.size !== 1 || !title) return "";
  const seasons = new Set(files.map((f) => SEASON.exec(f.cleaned?.season_episode ?? "")?.[1] ?? ""));
  const [season] = seasons;
  return seasons.size === 1 && season ? `${title}, saison ${Number(season)}` : title;
}

export function mediaHead(files: readonly HeadFile[], kindLabel: string): MediaHead {
  if (files.length === 0) return { title: "Aucun fichier sélectionné", episode: "", sub: "Cliquez sur un fichier de la file" };
  if (files.length > 1) {
    const total = files.reduce((n, f) => n + (f.duration_secs > 0 ? f.duration_secs : 0), 0);
    return { title: selectionTitle(files.length), episode: "", sub: join([commonWork(files), totalClock(total)]) };
  }
  const [f] = files;
  const info = infoOf(f);
  return {
    title: info.title,
    episode: f.cleaned?.season_episode?.trim() ?? "",
    sub: join([info.sub, kindLabel, f.duration_secs > 0 ? longClock(f.duration_secs) : ""]),
  };
}
