// subtitleFilesModel.ts — onglet Pistes, sous-titres qui viennent d'un FICHIER (.srt / .ass) et non de la vidéo : ceux que
// l'utilisateur a ajoutés, et ceux trouvés à côté de la vidéo, proposés décochés. Pur : aucun store, aucun Svelte.
//
// Un ou plusieurs fichiers : une ligne vaut pour toutes les vidéos qui ont le même sous-titre à côté (même langue, mêmes rôles,
// même format), chacune gardant son propre fichier.

import { defaultSubTitle, guessSubFile } from "#lib/stores/files/externalSub";
import { langName } from "#lib/stores/naming";
import type { AppFile, ExternalSubtitleTrack } from "#lib/stores/types";
import { formatOffsetLabel } from "./externalSubsModel";
import { langCode } from "./pisteCardModel";
import { where, type FileNamer } from "./trackGroupsModel";
import type { TrackView } from "./tracksModel";

/** Sous-titre trouvé à côté d'une vidéo (commande `find_side_subtitles`). */
export interface SideFound {
  path: string;
  /** Depuis le dossier de la vidéo : « Subs\2_French.srt ». */
  name: string;
  /** Même nom que la vidéo, ou même titre et même épisode ; « episode » (le numéro seul) et « alone » (seule vidéo du dossier) sont à vérifier. */
  link: "name" | "title" | "episode" | "alone";
}

export interface SideSub extends SideFound {
  /** Tel qu'il sera ajouté : ce que dit son nom, puis les réglages faits avant de le cocher. */
  draft: ExternalSubtitleTrack;
}

export const UNKNOWN_LANG = "und";

/** Titre donné d'office ; "" sans langue. */
export function autoSubTitle(track: Pick<ExternalSubtitleTrack, "path" | "language" | "forced">): string {
  return track.language === UNKNOWN_LANG ? "" : defaultSubTitle(track.language, { forced: track.forced, sdh: guessSubFile(track.path).sdh });
}

/** Applique un réglage ; un titre laissé automatique suit la langue et le drapeau. */
export function withSubPatch(track: ExternalSubtitleTrack, patch: Partial<ExternalSubtitleTrack>): ExternalSubtitleTrack {
  const next = { ...track, ...patch };
  const auto = !track.title?.trim() || track.title === autoSubTitle(track);
  if (patch.title === undefined ? auto : !patch.title.trim()) next.title = autoSubTitle(next);
  return next;
}

export function sideSubOf(found: SideFound): SideSub {
  const guess = guessSubFile(found.path);
  const track: ExternalSubtitleTrack = {
    path: found.path, language: guess.lang ?? UNKNOWN_LANG, codec: /\.(ass|ssa)$/i.test(found.path) ? "ass" : "subrip", offset_ms: 0,
    ...(guess.forced ? { forced: true } : {}),
  };
  return { ...found, draft: { ...track, title: autoSubTitle(track) } };
}

const samePath = (a: string, b: string): boolean => a.replace(/\//g, "\\").toLowerCase() === b.replace(/\//g, "\\").toLowerCase();

/** Ce qu'il faut d'une vidéo. */
export interface SubFileSource {
  file: Pick<AppFile, "path" | "filename" | "cleaned" | "external_subs">;
  side: readonly SideSub[];
  /** Pistes de la sortie. */
  after: readonly TrackView[];
  /** Sous-titres ajoutés que la sortie marquera « par défaut », dans l'ordre d'`external_subs`. */
  defaults: readonly boolean[];
}

export interface SubFileItem {
  video: string;
  name: string;
  track: ExternalSubtitleTrack;
  added: boolean;
  isDefault: boolean;
}

export interface SubFileRow {
  key: string;
  /** Trouvé à côté de la vidéo ; sinon ajouté à la main. */
  side: boolean;
  items: SubFileItem[];
  /** Ajouté partout où il a été trouvé / dans une partie seulement. */
  added: boolean;
  partly: boolean;
  /** Code de langue ; "" si elle diffère d'un fichier à l'autre. */
  lang: string;
  langLabel: string;
  format: "SRT" | "ASS";
  sdh: boolean;
  isDefault: boolean;
  isForced: boolean;
  /** Drapeau posé dans une partie des fichiers : texte de l'infobulle ; "" sinon. */
  defaultPartly: string;
  forcedPartly: string;
  /** Titre choisi à la main ; "" s'il est automatique. */
  title: string;
  titleDiffers: boolean;
  /** Titre qui sera écrit si le champ reste vide. */
  autoTitle: string;
  notes: { text: string; warn?: boolean }[];
}

const count = (n: number): string => `${n} fichier${n > 1 ? "s" : ""}`;
const common = <T>(values: readonly T[]): T | undefined => (values.every((v) => v === values[0]) ? values[0] : undefined);

function rowOf(key: string, side: boolean, items: SubFileItem[]): SubFileRow {
  const added = items.filter((i) => i.added).length;
  const lang = common(items.map((i) => i.track.language));
  const title = common(items.map((i) => (i.track.title === autoSubTitle(i.track) ? "" : (i.track.title ?? "").trim())));
  const partly = (get: (i: SubFileItem) => boolean) => {
    const n = items.filter(get).length;
    return n > 0 && n < items.length ? `dans ${count(n)} sur ${items.length}` : "";
  };
  const isDefault = (i: SubFileItem) => i.isDefault;
  const isForced = (i: SubFileItem) => i.track.forced === true;
  return {
    key, side, items,
    added: added === items.length, partly: added > 0 && added < items.length,
    lang: lang ?? "", langLabel: lang === undefined ? "Langues différentes" : lang === UNKNOWN_LANG || !lang ? "Langue inconnue" : langName(lang),
    format: items[0].track.codec === "ass" ? "ASS" : "SRT",
    sdh: guessSubFile(items[0].track.path).sdh,
    isDefault: items.every(isDefault), isForced: items.every(isForced),
    defaultPartly: partly(isDefault), forcedPartly: partly(isForced),
    title: title ?? "", titleDiffers: title === undefined, autoTitle: lang === undefined ? "" : autoSubTitle(items[0].track),
    notes: [],
  };
}

const itemOf = (s: SubFileSource, path: string, name: string, draft?: ExternalSubtitleTrack): SubFileItem => {
  const i = s.file.external_subs.findIndex((x) => samePath(x.path, path));
  const track = i < 0 ? draft! : s.file.external_subs[i];
  return { video: s.file.path, name, track, added: i >= 0, isDefault: i < 0 ? track.default === true : (s.defaults[i] ?? false) };
};

/** Choisi à la main, titre et décalage compris ; le nom du fichier d'abord. */
function fileNote(row: SubFileRow): string {
  const offset = formatOffsetLabel(row.items[0].track.offset_ms);
  return [row.title ? `« ${row.title} »` : "", row.items[0].name, offset ? `décalé de ${offset}` : ""].filter(Boolean).join(", ");
}

/** Sous-titres ajoutés à la main (recherche en ligne, « Ajouter… », calage) d'UNE vidéo : pas trouvés à côté d'elle. */
export function addedSubRows(s: SubFileSource): SubFileRow[] {
  return s.file.external_subs.filter((x) => !s.side.some((f) => samePath(f.path, x.path))).map((x) => {
    const row = rowOf(x.path, false, [itemOf(s, x.path, x.path.split(/[\\/]/).pop() || x.path)]);
    row.notes = [{ text: fileNote(row) }, ...(row.lang === UNKNOWN_LANG ? [{ text: "Choisissez sa langue", warn: true }] : [])];
    return row;
  });
}

/** Sous-titres trouvés à côté des vidéos, une ligne par sous-titre commun. */
export function sideSubRows(list: readonly SubFileSource[], name: FileNamer): SubFileRow[] {
  const by = new Map<string, SubFileItem[]>();
  const unsure = new Map<string, string>();
  for (const s of list) {
    const seen = new Map<string, number>();
    for (const f of s.side) {
      // La clé vient du nom du fichier, pas des réglages : corriger une langue ne déplace pas la ligne.
      const g = guessSubFile(f.path);
      const base = [g.lang ?? "", g.forced, g.sdh, f.draft.codec].join("|");
      const rank = seen.get(base) ?? 0;
      seen.set(base, rank + 1);
      const key = `${base}|${rank}`;
      by.set(key, [...(by.get(key) ?? []), itemOf(s, f.path, f.name, f.draft)]);
      if (f.link === "episode") unsure.set(key, "Même numéro d'épisode, titre différent : à vérifier");
      if (f.link === "alone") unsure.set(key, "Nom différent de la vidéo, seule dans son dossier : à vérifier");
    }
  }
  const many = list.length > 1;
  return [...by].map(([key, items]) => {
    const row = rowOf(key, true, items);
    const notes: SubFileRow["notes"] = [];
    const have = new Set(items.map((i) => i.video));
    const missing = list.filter((s) => !have.has(s.file.path)).map((s) => s.file);
    if (!many) notes.push({ text: fileNote(row) });
    else if (row.partly) notes.push({ text: `Ajouté à ${count(items.filter((i) => i.added).length)} sur ${items.length}` });
    else if (missing.length === 0) notes.push({ text: `${row.added ? "Ajouté aux" : "Trouvé pour les"} ${count(items.length)}` });
    else notes.push({ text: row.added ? `Ajouté à ${count(items.length)}, rien trouvé pour ${where(missing, name)}` : `Trouvé pour ${count(items.length)}, pas pour ${where(missing, name)}` });

    if (!row.added && !row.isForced && row.lang && row.lang !== UNKNOWN_LANG) {
      const already = list.filter((s) => have.has(s.file.path) && s.after.some((t) => t.kind === "subtitle" && t.included && !t.isForced && langCode(t.lang) === langCode(row.lang))).map((s) => s.file);
      const what = `des sous-titres en ${langName(row.lang).toLowerCase()}`;
      if (already.length > 0) notes.push({ text: !many ? `La vidéo a déjà ${what}` : already.length === items.length ? `Vos fichiers ont déjà ${what}` : `Il y a déjà ${what} dans ${where(already, name)}` });
    }
    const doubt = unsure.get(key);
    if (!row.added && doubt) notes.push({ text: doubt, warn: true });
    if ((row.added || row.partly) && items.some((i) => i.added && i.track.language === UNKNOWN_LANG)) notes.push({ text: "Choisissez sa langue", warn: true });
    row.notes = notes;
    return row;
  });
}

/** « 2 sous-titres à côté de la vidéo, pas encore ajoutés » ; "" s'il n'en reste pas. */
export function sideLeftText(rows: readonly SubFileRow[], videos: number): string {
  const n = rows.filter((r) => !r.added).length;
  return n ? `${n} sous-titre${n > 1 ? "s" : ""} à côté ${videos > 1 ? "des vidéos" : "de la vidéo"}, pas encore ajouté${n > 1 ? "s" : ""}` : "";
}

/** Message après l'ajout de vidéos ; "" si rien n'a été trouvé. `added` : vidéos ajoutées, `found` : sous-titres par vidéo servie. */
export function sideNotice(added: number, found: readonly number[]): string {
  if (found.length === 0) return "";
  const s = found.length === 1 && found[0] === 1 ? "" : "s";
  const at = found.length > 1 ? `de ${found.length} fichiers` : added > 1 ? "d'un fichier" : "de la vidéo";
  return `Sous-titre${s} trouvé${s} à côté ${at}`;
}
