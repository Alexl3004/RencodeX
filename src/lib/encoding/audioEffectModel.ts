// audioEffectModel.ts — Règles audio, logique pure : ce que deviennent les pistes des fichiers prêts, une saison d'un coup.
//
// Les fichiers du même titre dont les pistes gardées sont identiques, et finissent pareil, tiennent en un seul groupe.

import { fileNamer } from "#lib/inspector/trackGroupsModel";
import { lineTitle } from "#lib/inspector/trackLinesModel";
import type { AppFile } from "#lib/stores/types";

export interface EffectTrack {
  lang: string;
  /** « FLAC 2.0 ». */
  from: string;
  /** Titre de la piste s'il dit autre chose que la langue et le format ; "" sinon. */
  title: string;
  srcId: string;
  copy: boolean;
  /** « AAC 192 kb/s » ; "" si la piste est copiée. */
  to: string;
}

export interface EffectFile extends Pick<AppFile, "path" | "filename" | "cleaned"> {
  tracks: EffectTrack[];
  /** Préréglage propre au fichier : ses règles audio passent avant celles de la page. */
  ownPreset: string | null;
  /** Pistes écartées par les langues ou décochées. */
  dropped: number;
}

export interface EffectGroup {
  key: string;
  name: string;
  /** « 12 épisodes », « 2 épisodes : E05, E09 », « 1 film ». */
  count: string;
  files: EffectFile[];
  tracks: EffectTrack[];
  ownPreset: string | null;
  dropped: number;
}

const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;

/** Ce que le titre d'une piste ajoute à sa langue et à son format : « VFF E-AC3 5.1 » → « VFF », « Français 5.1 » → "". */
export function trackNote(title: string, lang: string, langLabel: string): string {
  const note = (t: string) => lineTitle({ title: t, titleEdited: false, lang, langLabel, region: "", isForced: false });
  const version = /\b(VFF|VFQ|VFB|VFI|VF2?|TRUEFRENCH)\b/i.exec(title);
  return version && note(title.replace(version[0], " ")) === "" ? version[0].toUpperCase() : note(title);
}

/** « 12 épisodes et 1 film » : épisode s'il a un numéro, film s'il a une année, fichier sinon. */
export function countFiles(files: readonly Pick<AppFile, "cleaned">[]): string {
  const kinds = { épisode: 0, film: 0, fichier: 0 };
  for (const f of files) kinds[f.cleaned?.season_episode ? "épisode" : f.cleaned?.year ? "film" : "fichier"]++;
  const parts = Object.entries(kinds).filter(([, n]) => n > 0).map(([w, n]) => plural(n, w));
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} et ${parts[parts.length - 1]}` : (parts[0] ?? "");
}

const titleOf = (f: EffectFile) => f.cleaned?.title?.trim() || f.filename;
const signature = (f: EffectFile) =>
  JSON.stringify([f.ownPreset, f.dropped, f.tracks.map((t) => [t.lang, t.from, t.copy, t.to])]);

/** Groupes dans l'ordre de la liste ; ceux d'un même titre se suivent. */
export function groupEffect(files: readonly EffectFile[]): EffectGroup[] {
  const byTitle = new Map<string, EffectFile[]>();
  for (const f of files) {
    const k = titleOf(f).toLowerCase();
    byTitle.set(k, [...(byTitle.get(k) ?? []), f]);
  }
  return [...byTitle].flatMap(([title, all]) => {
    const parts = new Map<string, EffectFile[]>();
    for (const f of all) parts.set(signature(f), [...(parts.get(signature(f)) ?? []), f]);
    const name = fileNamer(all);
    return [...parts].map(([sig, list]) => {
      const first = list[0];
      const split = parts.size > 1;
      // Épisodes en double ou sans numéro : un fichier seul est désigné par son nom.
      const eps = split || list.length === 1 ? (name(list) ?? (split && list.length === 1 ? first.filename : null)) : null;
      return {
        key: `${title}#${sig}`,
        name: titleOf(first),
        count: countFiles(list) + (eps ? ` : ${eps}` : ""),
        files: list,
        // Un titre de piste propre à un épisode ne vaut pas pour le groupe.
        tracks: first.tracks.map((t, i) => (list.every((f) => f.tracks[i].title === t.title) ? t : { ...t, title: "" })),
        ownPreset: first.ownPreset,
        dropped: first.dropped,
      };
    });
  });
}

/** Par codec d'origine : pistes gardées et fichiers qui en ont (« 12 pistes, dans 12 épisodes »). */
export function codecUse(files: readonly EffectFile[]): Map<string, { tracks: number; text: string }> {
  const seen = new Map<string, { tracks: number; files: Set<EffectFile> }>();
  for (const f of files) for (const t of f.tracks) {
    const s = seen.get(t.srcId) ?? { tracks: 0, files: new Set<EffectFile>() };
    s.tracks++;
    s.files.add(f);
    seen.set(t.srcId, s);
  }
  return new Map([...seen].map(([id, s]) => [id, { tracks: s.tracks, text: `${plural(s.tracks, "piste")}, dans ${countFiles([...s.files])}` }]));
}
