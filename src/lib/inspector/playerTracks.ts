// playerTracks.ts — pistes proposées par le lecteur de l'inspecteur (mini et agrandi), logique pure.
//
// - Audio : par RANG parmi les pistes audio (`-map 0:a:<rang>`, comme `videoStore`). Libellés depuis les flux du fichier
//   analysé (langue lisible), ou depuis la sonde de lecture quand on lit la sortie (ses flux ne sont pas dans `AppFile`).
// - Sous-titres : « Aucun », les sous-titres internes (par rang, `extract_embedded_subtitle`), puis les externes ajoutés.
//   Les sous-titres image (PGS, VobSub, DVB) ne s'affichent pas en surimpression : proposés mais désactivés.
// - Les listes suivent le fichier : une piste ajoutée apparaît, une piste retirée ramène sur un choix encore valide.

import type { AppFile, ExternalSubtitleTrack, StreamInfo } from "#lib/stores/types";
import type { AudioInfo } from "#lib/subtitles/playbackModel";

export interface TrackOption<V> {
  value: V;
  label: string;
  title?: string;
  disabled?: boolean;
}

/** Choix de sous-titre : aucun, interne (rang), externe (chemin). */
export type SubChoice = "none" | `int:${number}` | `ext:${string}`;

const IMAGE_SUB_CODECS = new Set(["hdmv_pgs_subtitle", "dvd_subtitle", "dvb_subtitle", "dvb_teletext", "xsub"]);

export const isImageSubtitle = (codec: string): boolean => IMAGE_SUB_CODECS.has(codec.toLowerCase());

function channelsLabel(n: number | null | undefined): string {
  if (!n) return "";
  if (n === 6) return " 5.1";
  if (n === 8) return " 7.1";
  if (n === 2) return " 2.0";
  if (n === 1) return " mono";
  return ` ${n} c`;
}

const codecLabel = (codec: string): string => codec.replace(/_subtitle$/, "").toUpperCase();

/** Titre de piste ajouté au libellé, sauf s'il ne fait que répéter la langue (« Français », « Anglais 5.1 »). */
function extraTitle(title: string | undefined, lang: string): string {
  const t = title?.trim();
  if (!t || t.toLowerCase().startsWith(lang.toLowerCase())) return "";
  return ` · ${t}`;
}

/** Pistes audio du fichier source (flux analysés). */
export function audioOptionsFromStreams(streams: readonly StreamInfo[], langName: (code: string) => string): TrackOption<number>[] {
  const opts = streams
    .filter((s) => s.codec_type === "audio")
    .map((s, rank) => {
      const label = `${langName(s.language || "und")}${extraTitle(s.title, langName(s.language || "und"))} · ${codecLabel(s.codec_name)}${channelsLabel(s.channels)}`;
      return { value: rank, label, title: label };
    });
  return distinctLabels(opts);
}

/** Deux pistes au même libellé (même langue, même codec) : on ajoute leur numéro pour les distinguer. */
function distinctLabels<V>(opts: TrackOption<V>[]): TrackOption<V>[] {
  const count = new Map<string, number>();
  for (const o of opts) count.set(o.label, (count.get(o.label) ?? 0) + 1);
  return opts.map((o, i) => ((count.get(o.label) ?? 0) > 1 ? { ...o, label: `${o.label} · piste ${i + 1}` } : o));
}

/** Pistes audio d'après la sonde de lecture (fichier de sortie). */
export function audioOptionsFromProbe(tracks: readonly AudioInfo[], langName: (code: string) => string): TrackOption<number>[] {
  return distinctLabels(tracks.map((t) => ({ value: t.index, label: `${langName(t.language || "und")} · ${codecLabel(t.codec)}${channelsLabel(t.channels)}` })));
}

/** Sous-titres : aucun, internes (rang), externes ajoutés. */
export function subtitleOptions(
  streams: readonly StreamInfo[],
  externals: readonly ExternalSubtitleTrack[],
  langName: (code: string) => string,
): TrackOption<SubChoice>[] {
  const out: TrackOption<SubChoice>[] = [{ value: "none", label: "Aucun sous-titre" }];
  streams
    .filter((s) => s.codec_type === "subtitle")
    .forEach((s, rank) => {
      const image = isImageSubtitle(s.codec_name);
      const label = `${langName(s.language || "und")}${extraTitle(s.title, langName(s.language || "und"))} · ${codecLabel(s.codec_name)}`;
      out.push({
        value: `int:${rank}`,
        label,
        disabled: image,
        title: image ? "Sous-titre image : il ne peut pas s'afficher dans le lecteur." : label,
      });
    });
  for (const x of externals) {
    const name = x.path.split(/[\\/]/).pop() ?? x.path;
    const label = `${langName(x.language || "und")} · ${x.title || name} · externe`;
    out.push({ value: `ext:${x.path}`, label, title: x.path });
  }
  return out;
}

/** Garde le choix s'il est encore proposé et activable, sinon le premier choix activable (ou `fallback`). */
export function keepChoice<V>(current: V, options: readonly TrackOption<V>[], fallback: V): V {
  if (options.some((o) => o.value === current && !o.disabled)) return current;
  return options.find((o) => !o.disabled)?.value ?? fallback;
}

/** Le lecteur peut-il montrer ce fichier (analysé, sans erreur) ? */
export function canPlay(file: Pick<AppFile, "status" | "duration_secs"> | null): boolean {
  return !!file && file.status !== "pending" && file.status !== "analysing" && file.status !== "error";
}

/** Millisecondes → « 17:42 », ou « 1:05:09 » au-delà d'une heure. */
export function playerTimecode(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}
