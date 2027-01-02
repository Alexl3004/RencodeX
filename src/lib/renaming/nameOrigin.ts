// nameOrigin.ts — d'où vient chaque morceau du nom de sortie (Nommage) : passage du nom de départ où un bloc a été lu,
// et mots de ce nom qui n'ont pas été gardés. Pur et sans effet sur le nom produit.

import type { CleanedName } from "#lib/stores/types";

export interface Span { start: number; end: number }
export interface Segment { text: string; on: boolean }

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SEP = "[\\s._\\-:,'’]*";
const EDGE_L = "(?<![\\p{L}\\p{N}])";
const EDGE_R = "(?![\\p{L}\\p{N}])";
const WEB = "WEB(?:[-.\\s]?(?:DLRip|DL|Rip|HD))?";
/** Graphies des sources dont le libellé lu n'est pas écrit tel quel dans le nom. */
const SOURCE_FORMS: Readonly<Record<string, string>> = {
  dcp: "DCP(?:[-.\\s]?Rip)?", bluray: "Blu[-.\\s]?Ray|BDMV|BD\\d*", remux: "(?:(?:BD|UHD|DVD|WEB)[-.\\s]?)?Remux",
  hdtv: "HDTV(?:[-.\\s]?Rip)?", dvd: "DVD[59]?", screener: "(?:DVD|BD|WEB)[-.\\s]?SCR(?:EENER)?|Screener", telesync: "Telesync|HD[-.\\s]?TS",
  telecine: "Telecine|HD[-.\\s]?TC", camrip: "CAM[-.\\s]?Rip|HD[-.\\s]?CAM", laserdisc: "LaserDisc|LD[-.\\s]?Rip",
  "web-dl": WEB, webrip: WEB, web: WEB,
};

const words = (s: string): string[] => s.match(/[\p{L}\p{N}]+/gu) ?? [];
const sequence = (s: string): string => words(s).map(esc).join(SEP);

function patternOf(id: string, c: CleanedName): string {
  switch (id) {
    case "title": return sequence(c.title);
    case "year": return esc(c.year);
    case "edition": return sequence(c.edition);
    case "provider": return esc(c.provider);
    case "hdr": return c.hdr && "(?:(?:HDR10(?:\\+|Plus|P)?|HDR|DoVi|Dolby[.\\s]?Vision|DV|HLG|SDR)[.\\s]?)*(?:HDR10(?:\\+|Plus|P)?|HDR|DoVi|Dolby[.\\s]?Vision|DV|HLG|SDR)";
    case "source": return SOURCE_FORMS[c.source.toLowerCase()] ?? sequence(c.source);
    case "resolution": {
      const n = c.resolution.match(/\d+/)?.[0];
      return n ? `${n}[pi]?${n === "2160" ? "|4K|UHD" : n === "4320" ? "|8K" : ""}` : "";
    }
    case "se": {
      const [a, b] = (c.season_episode.match(/\d+/g) ?? []).map(Number);
      if (a === undefined) return "";
      if (b === undefined) return `(?:(?:E|EP|Episode)[\\s.]?)?0*${a}(?:v\\d)?`;
      return `S(?:aison\\s?|eason\\s?)?0*${a}[\\s._-]*(?:E|EP|Episode\\s?)?[\\s._-]*0*${b}(?:v\\d)?|0*${a}x0*${b}`;
    }
    default: return "";
  }
}

/** Passage du nom de départ où la valeur de ce bloc a été lue ; `null` si elle n'y est pas (ou vient d'ailleurs). */
export function originSpan(raw: string, id: string, c: CleanedName): Span | null {
  const p = patternOf(id, c);
  if (!p) return null;
  const all = [...raw.matchAll(new RegExp(`${EDGE_L}(?:${p})${EDGE_R}`, "giu"))];
  // Titre qui est aussi une année (« 1917.2019 ») : l'année est la dernière.
  const m = id === "title" ? all[0] : all.at(-1);
  return m ? { start: m.index, end: m.index + m[0].length } : null;
}

/** Nom découpé autour d'un passage, pour le mettre en avant. */
export function splitAt(raw: string, span: Span | null): Segment[] {
  if (!span) return [{ text: raw, on: false }];
  return [
    { text: raw.slice(0, span.start), on: false }, { text: raw.slice(span.start, span.end), on: true }, { text: raw.slice(span.end), on: false },
  ].filter((s) => s.text);
}

/** Nom découpé pour barrer les mots retirés. */
export function markWords(raw: string, removed: readonly string[]): Segment[] {
  const list = [...removed].filter(Boolean).sort((a, b) => b.length - a.length).map(esc);
  if (list.length === 0) return [{ text: raw, on: false }];
  const out: Segment[] = [];
  let at = 0;
  for (const m of raw.matchAll(new RegExp(`${EDGE_L}(?:${list.join("|")})${EDGE_R}`, "gu"))) {
    if (m.index > at) out.push({ text: raw.slice(at, m.index), on: false });
    out.push({ text: m[0], on: true });
    at = m.index + m[0].length;
  }
  if (at < raw.length) out.push({ text: raw.slice(at), on: false });
  return out;
}

export interface OriginInput {
  cleaned: CleanedName;
  /** HDR mesuré dans la vidéo ; vide = non mesuré. */
  measuredHdr?: string;
  /** Titre demandé à TMDB (réglage « Source du titre »). */
  tmdbTitle: boolean;
  /** Valeur écrite dans le nom. */
  written: string;
}

const flat = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const IN_NAME = "Nom du fichier";
const NOT_FOUND = "Rien trouvé dans le nom";

/** Où la valeur d'un bloc a été trouvée, en quelques mots. */
export function originLabel(id: string, o: OriginInput): string {
  const c = o.cleaned;
  switch (id) {
    case "title": return o.tmdbTitle && o.written && flat(o.written) !== flat(c.title) ? "Fiche TMDB" : c.title ? IN_NAME : NOT_FOUND;
    case "year": return o.written && !o.written.includes(c.year || "-") ? "Fiche TMDB" : c.year ? IN_NAME : NOT_FOUND;
    case "resolution": {
      const n = c.resolution.match(/\d+/)?.[0];
      return o.written && (!n || !o.written.includes(n)) ? "Taille mesurée de l'image" : n ? IN_NAME : NOT_FOUND;
    }
    case "se": return c.season_episode ? IN_NAME : NOT_FOUND;
    case "edition": return c.edition ? IN_NAME : NOT_FOUND;
    case "provider": return c.provider ? IN_NAME : NOT_FOUND;
    case "source": return c.source ? IN_NAME : NOT_FOUND;
    case "hdr": return o.measuredHdr ? "Analyse de la vidéo" : c.hdr ? IN_NAME : "Analyse de la vidéo";
    case "audio": return "Pistes audio et sous-titres";
    case "audioCodec": case "channels": return "Piste audio principale";
    case "codec": case "bitdepth": case "container": return "Réglages d'encodage du fichier";
    case "team": return "Votre réglage";
    case "tmdbid": return "Fiche TMDB";
    case "kind": return "Détection du type";
    default: return IN_NAME;
  }
}
