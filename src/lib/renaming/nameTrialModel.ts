// nameTrialModel.ts — règles pures du Banc d'essai (Nommage) : noms collés, langues supposées, mots retirés.
// L'état partagé avec le bandeau des pages Langues et Mots exclus est dans nameTrial.svelte.ts.

import type { CleanedName } from "#lib/stores/types";
import { VIDEO_EXTENSIONS } from "#lib/fileTable/videoFormats";

/** Au-delà, les noms suivants ne sont pas essayés (la page le dit). */
export const MAX_TRIAL_NAMES = 300;

/** Un nom par ligne ; un chemin complet est ramené à son nom, les doublons et lignes vides sont ignorés. */
export function parseTrialNames(text: string): string[] {
  const names = text.split(/\r?\n/).map((l) => l.trim().replace(/^"(.*)"$/, "$1").replace(/^.*[\\/]/, "").trim());
  return [...new Set(names.filter(Boolean))];
}

/** Langues supposées des pistes : un nom seul ne les dit pas. `auto` = celles du fichier s'il est dans la file. */
export type TrialLangs = "auto" | "ja-fr" | "ja" | "fr" | "en-fr" | "fr-ja" | "fr-en";

export const TRIAL_LANGS: readonly { id: TrialLangs; label: string; audio: string[]; subs: string[] }[] = [
  { id: "auto",  label: "Non précisées",                audio: [],             subs: [] },
  { id: "ja-fr", label: "Japonais, sous-titres français", audio: ["jpn"],        subs: ["fre"] },
  { id: "ja",    label: "Japonais, sans sous-titres",     audio: ["jpn"],        subs: [] },
  { id: "fr",    label: "Français",                       audio: ["fre"],        subs: [] },
  { id: "en-fr", label: "Anglais, sous-titres français",  audio: ["eng"],        subs: ["fre"] },
  { id: "fr-ja", label: "Français et japonais",           audio: ["fre", "jpn"], subs: ["fre"] },
  { id: "fr-en", label: "Français et anglais",            audio: ["fre", "eng"], subs: ["fre"] },
];

export const trialLangsOf = (id: TrialLangs) => TRIAL_LANGS.find((l) => l.id === id) ?? TRIAL_LANGS[0];

/** Noms fictifs proposés par le menu « Exemples ». */
export const TRIAL_EXAMPLES: readonly { label: string; text: string; langs: TrialLangs }[] = [
  { label: "Animé",              text: "[SubsPlease] Frieren - 12 (1080p) [ABC12345].mkv", langs: "ja-fr" },
  { label: "Série",              text: "Severance.S02E03.MULTi.2160p.ATVP.WEB-DL.DV.x265-GRP.mkv", langs: "fr-en" },
  { label: "Film",               text: "Inception.2010.IMAX.1080p.BluRay.x264-GRP.mkv", langs: "fr-en" },
  { label: "Un mot de trop",     text: "Frieren.Kazoku.S01E03.1080p.WEB.x265.mkv", langs: "auto" },
];

/** Champs lus par le nettoyage, dans l'ordre du nom. `tpl` : variable qui en donne l'écriture choisie. */
export const TRIAL_FIELDS: readonly { key: keyof CleanedName; label: string; missing: string; tpl?: string }[] = [
  { key: "title",          label: "Titre",             missing: "titre" },
  { key: "year",           label: "Année",             missing: "année" },
  { key: "season_episode", label: "Saison / épisode",  missing: "épisode",    tpl: "{se}" },
  { key: "edition",        label: "Édition",           missing: "édition" },
  { key: "resolution",     label: "Résolution",        missing: "résolution", tpl: "{resolution}" },
  { key: "provider",       label: "Plateforme",        missing: "plateforme", tpl: "{provider}" },
  { key: "source",         label: "Source",            missing: "source",     tpl: "{source}" },
  { key: "hdr",            label: "HDR",               missing: "HDR",        tpl: "{hdr}" },
];

export const missingFields = (c: CleanedName): string[] => TRIAL_FIELDS.filter((f) => !c[f.key]).map((f) => f.missing);

/** Rien ne dit s'il s'agit d'un film ou d'un épisode : le type est alors deviné. */
export const isDoubtful = (c: CleanedName): boolean => !c.title || (!c.year && !c.season_episode);

/** Mots du titre à proposer à l'exclusion, sans la ponctuation qui les entoure. */
export function titleWords(title: string): { text: string; word: string }[] {
  return title.split(/\s+/).filter(Boolean).map((text) => ({
    text,
    word: text.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""),
  }));
}

const norm = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}+]/gu, "");
const digits = (s: string): number[] => (s.match(/\d+/g) ?? []).map(Number);

/** Extension vidéo retirée (« 5.1-GRP » n'en est pas une). */
export function stemOf(name: string): string {
  const m = /\.([a-z0-9]{2,5})$/i.exec(name);
  return m && VIDEO_EXTENSIONS.includes(m[1].toLowerCase()) ? name.slice(0, m.index) : name;
}

/** Points d'un nom sans espace changés en espaces, sauf dans « 5.1 » et « H.265 ». */
const undot = (stem: string): string => stem.split(".").reduce((out, part) =>
  out + (/(^|\D)[1-7]$/.test(out) && /^[01](\D|$)/.test(part) || /(^|[^a-z0-9])[hx]$/i.test(out) && /^26[45]/.test(part) ? "." : " ") + part);

/** Découpe un nom en mots ; les points ne séparent que les noms écrits avec des points. */
function tokensOf(stem: string): string[] {
  const spaced = (/\s/.test(stem) ? stem : undot(stem))
    .replace(/_/g, " ")
    .replace(/([\])}])(?=\S)/g, "$1 ")
    .replace(/(\S)(?=[[({])/g, "$1 ");
  return spaced.split(/\s+/).filter((t) => /[\p{L}\p{N}]/u.test(t));
}

/**
 * Mots du nom de départ qu'on ne retrouve dans aucun champ : ceux que le nettoyage a écartés. C'est une DÉDUCTION (le
 * nettoyage ne dit pas ce qu'il retire), sans effet sur le nom produit.
 */
export function removedWords(raw: string, c: CleanedName): string[] {
  const title = new Set([...titleWords(c.title).map((w) => norm(w.word)), ...c.title.split(/[\s\-:.]+/).map(norm)]);
  const edition = new Set(c.edition.split(/\s+/).map(norm));
  const known = new Set([c.year, c.source, c.provider, c.resolution].map(norm).filter(Boolean));
  const se = new Set(digits(c.season_episode));
  const res = digits(c.resolution)[0];

  const read = (token: string): boolean => {
    const t = norm(token);
    if (!t) return true;
    if (title.has(t) || edition.has(t) || known.has(t)) return true;
    if (se.size > 0 && /^(s\d+|(e|ep)?\d+(v\d)?|(s\d+)?((e|ep)\d+)+|\d+x\d+)$/.test(t) && digits(t.replace(/v\d$/, "")).every((n) => se.has(n))) return true;
    if (res && (digits(t)[0] === res && /^\d+[pi]?$/.test(t) || (res === 2160 && /^(4k|uhd)$/.test(t)))) return true;
    if (c.source && /^(web|webdl|webrip|webdlrip|webcap|bluray|bdrip|brrip|bd|bd\d+|bdmv|uhdrip|hdtv|hdtvrip|uhdtv|pdtv|tvrip|satrip|vodrip|dvd[59]?|dvdrip|hddvd|(?:dvd|bd|web)scr|screener|telesync|hdts|telecine|hdtc|camrip|hdcam|laserdisc|ldrip|vhsrip|(?:bd|uhd|dvd|web)?remux|dcp|dcprip)$/.test(t)) return true;
    return !!c.hdr && /^(hdr|hdr10\+?|dv|dovi|hlg)$/.test(t);
  };

  const out: string[] = [];
  for (const token of tokensOf(stemOf(raw))) {
    if (read(token)) continue;
    // « BluRay-YIFY » : seule la partie non reconnue est montrée.
    const parts = token.split("-").filter(Boolean);
    const lost = parts.filter((p) => !read(p));
    if (parts.length > 1 && lost.length < parts.length) out.push(...lost.map((p) => p.replace(/^[[({]+|[\])}]+$/g, "")).filter(Boolean));
    else out.push(token.replace(/^-+|-+$/g, ""));
  }
  return [...new Set(out)];
}
