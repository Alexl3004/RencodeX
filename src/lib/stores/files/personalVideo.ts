// personalVideo.ts — type « Vidéo personnelle » (vacances, téléphone, caméra), choisi par fichier ou reconnu au nom.
//
// Ce n'est pas un `MediaKind` : les règles de préréglage, d'audio et de rangement ne connaissent que film / série / animé.
// Une vidéo personnelle garde son nom d'origine, n'est pas cherchée sur TMDB et n'est pas rangée avec les films.
// Reconnaissance prudente : au moindre signe d'une vraie œuvre (tags de version, épisode, fiche TMDB), on ne dit rien.
// Pur, sauf le choix « Vidéos personnelles » de l'assistant (`personalDefault`).

import type { AppFile } from "../types";
import { personalDefault } from "./personalDefault.svelte";
import { PROFILE_LABELS, detectProfileKey, isProfileKey, PROFILE_KEYS, type ProfileKey } from "../encoding/contentProfiles";

export const PERSONAL = "personal";
export const PERSONAL_LABEL = "Vidéo personnelle";
export const AUTO_TYPE = "auto";
/** Valeur du sélecteur « Type ». */
export type MediaTypeId = ProfileKey | typeof PERSONAL;

const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Noms donnés par les téléphones, caméras et messageries : « 20180117_212240 », « VID_2024… », « GOPR0123 ». */
const DEVICE_NAME = /^(?:(?:vid|img|mvi|mov|pxl|dscn?|dscf|gopr|gh|gx|dji|wp|video)[ _-]?\d{3,}|\d{8}[ _-]\d{6}|\d{4}-\d{2}-\d{2}[ _.-]\d{2}|whatsapp video)/;
const FAMILY_NAME = /^(?:(?:nos|mes|les|notre|mon)[ _.-]+)?(?:vacances|anniversaire|mariage|bapteme|noel|week-?end|voyage|kermesse|naissance)(?![a-z])/;
const RELEASE_TAG = /(?:^|[ _.\-[(])(?:\d{3,4}[pi]|[48]k|[xh]\.?26[45]|hevc|avc|blu-?ray|b[dr]rip|web(?:-?dl|rip)?|hdtv|(?:dvd|uhd|web-?dl|hdtv|tv|sat|vod|cam|vhs|ld)-?rip|(?:bd|uhd|dvd|web)?-?remux|pdtv|bdmv|hdcam|hdts|telesync|(?:dvd|bd|web)scr|dcp(?:-?rip)?|multi|vostfr|vf[fqi]?|truefrench|s\d{1,2}e\d{1,3})(?=$|[ _.\-\])])/;
const CAMERA_EXT = /\.(?:mp4|mov|m4v|avi|3gp|mts|m2ts|mpg|mpeg|wmv)$/;

type PersonalInput = Pick<AppFile, "filename"> & Partial<Pick<AppFile, "personal" | "content_kind_override" | "animation_override" | "remote_kind">>;

/** Reconnue au nom seul (sans le choix de l'utilisateur). */
export function looksPersonal(f: PersonalInput): boolean {
  const name = fold(f.filename ?? "");
  const confidence = f.remote_kind?.confidence;
  if (confidence === "exact" || confidence === "close" || RELEASE_TAG.test(name)) return false;
  return DEVICE_NAME.test(name) || (CAMERA_EXT.test(name) && (personalDefault.on || FAMILY_NAME.test(name)));
}

/** Vidéo personnelle : choix de l'utilisateur, sinon reconnue au nom si aucun autre type n'a été imposé. */
export function isPersonal(f: PersonalInput): boolean {
  if (typeof f.personal === "boolean") return f.personal;
  if (f.content_kind_override || typeof f.animation_override === "boolean") return false;
  return looksPersonal(f);
}

/** Le type a-t-il été choisi à la main ? */
export const isTypeForced = (f: AppFile): boolean =>
  typeof f.personal === "boolean" || !!f.content_kind_override || typeof f.animation_override === "boolean";

export const mediaTypeOf = (f: AppFile): MediaTypeId => (isPersonal(f) ? PERSONAL : detectProfileKey(f));
/** Type que donne la détection, sans le choix de l'utilisateur. */
export const autoMediaTypeOf = (f: AppFile): MediaTypeId =>
  mediaTypeOf({ ...f, personal: null, content_kind_override: null, animation_override: null });

export const isMediaTypeId = (v: unknown): v is MediaTypeId => v === PERSONAL || isProfileKey(v);
export const mediaTypeName = (t: MediaTypeId): string => (t === PERSONAL ? PERSONAL_LABEL : PROFILE_LABELS[t]);
export const mediaTypeLabel = (f: AppFile): string => mediaTypeName(mediaTypeOf(f));

/** Options des sélecteurs « Type ». */
export const mediaTypeOptions = (): { value: MediaTypeId; label: string }[] =>
  [...PROFILE_KEYS, PERSONAL].map((value) => ({ value: value as MediaTypeId, label: mediaTypeName(value as MediaTypeId) }));

/** Force « personnelle » (true), l'écarte (false) ou revient à la reconnaissance automatique (null). */
export function assignPersonal(files: AppFile[], paths: readonly string[], value: boolean | null, can: (f: AppFile) => boolean): { files: AppFile[]; changed: number } {
  const wanted = new Set(paths);
  let changed = 0;
  const out = files.map((f) => {
    if (!wanted.has(f.path) || !can(f) || (f.personal ?? null) === value) return f;
    changed++;
    const { personal: _p, ...base } = f;
    return (value === null ? base : { ...base, personal: value }) as AppFile;
  });
  return { files: out, changed };
}

const H264 = /(?:^|[^a-z0-9])(?:[xh][ .]?264|avc)(?=$|[^a-z0-9])/i;
const H265 = /(?:^|[^a-z0-9])(?:[xh][ .]?265|hevc)(?=$|[^a-z0-9])/i;

/** Le nom de sortie annonce un autre codec que celui de l'encodage (nom d'origine gardé) : phrase d'alerte, sinon `null`. */
export function wrongCodecInName(name: string, codec: string | undefined, videoMode: string): string | null {
  if (videoMode === "copy") return null;
  const toH264 = codec === "h264";
  const says264 = H264.test(name), says265 = H265.test(name);
  if (toH264 ? !(says265 && !says264) : !(says264 && !says265)) return null;
  return `Le nom annonce ${toH264 ? "H.265" : "H.264"}, mais la vidéo sera en ${toH264 ? "H.264" : "H.265"}`;
}
