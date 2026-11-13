// syncEntries.ts — pistes d'un fichier qu'on peut caler (audio, sous-titres internes, sous-titres externes), logique pure.
//
// Sert les points d'entrée du calage (menu du fichier, en-tête Pistes, fiche résumée). Aucune règle nouvelle :
//  - décalage interne lu dans les corrections de pistes (`trackDelayMs`), externe dans `offset_ms` ;
//  - calage possible seulement pour un fichier prêt (même règle que l'onglet Pistes, en lecture seule sinon).

import type { AppFile, FileTrackEdits } from "#lib/stores/types";
import { trackDelayMs } from "#lib/stores/encoding/trackEdits";
import { audioCodecName, subtitleCodecName } from "./infosModel";
import type { SyncRequest } from "#lib/stores/app/syncView.svelte";

export interface SyncEntry {
  /** Clé stable (liste Svelte). */
  key: string;
  kind: "audio" | "subtitle";
  /** « Audio 1 · Anglais · E-AC3 », « Sous-titre 2 · Français · SRT », « Externe · Français · film.fr.srt ». */
  label: string;
  /** Décalage en cours (ms, positif = plus tard) ; 0 = aucun. */
  delayMs: number;
  request: SyncRequest;
}

type SyncFile = Pick<AppFile, "path" | "streams" | "external_subs">;

const fileNameOf = (p: string) => p.split(/[\\/]/).pop() ?? p;

/** Pistes calables, dans l'ordre : audio, sous-titres internes, sous-titres externes. */
export function syncEntries(f: SyncFile, edits: FileTrackEdits | undefined, langLabel: (code: string) => string): SyncEntry[] {
  const out: SyncEntry[] = [];
  const lang = (code: string | undefined) => (code ? langLabel(code) : "Langue inconnue");
  let a = 0;
  let s = 0;
  for (const st of f.streams) {
    if (st.codec_type !== "audio" && st.codec_type !== "subtitle") continue;
    const kind = st.codec_type;
    const n = kind === "audio" ? ++a : ++s;
    const parts = [`${kind === "audio" ? "Audio" : "Sous-titre"} ${n}`, lang(st.language), kind === "audio" ? audioCodecName(st.codec_name) : subtitleCodecName(st.codec_name)];
    if (st.title?.trim()) parts.push(st.title.trim());
    out.push({
      key: `${kind}:${st.index}`,
      kind,
      label: parts.join(" · "),
      delayMs: trackDelayMs(edits?.edits[String(st.index)], kind),
      request: { kind, path: f.path, streamIndex: st.index },
    });
  }
  for (const x of f.external_subs ?? []) {
    out.push({
      key: `external:${x.path}`,
      kind: "subtitle",
      label: ["Externe", lang(x.language), fileNameOf(x.path)].join(" · "),
      delayMs: x.offset_ms ?? 0,
      request: { kind: "external", path: f.path, externalPath: x.path },
    });
  }
  return out;
}

/** Raison pour laquelle le calage est indisponible, `null` s'il est possible. */
export function syncUnavailableReason(f: Pick<AppFile, "status">, entries: readonly SyncEntry[]): string | null {
  if (f.status === "pending" || f.status === "analysing") return "Disponible après l'analyse";
  if (f.status !== "ready") return "Fichier en file, en cours ou terminé : pistes en lecture seule";
  if (entries.length === 0) return "Aucune piste audio ou sous-titre";
  return null;
}

/** Décalage court pour une liste : « +120 ms », « −1,5 s ». */
export function shortDelay(ms: number): string {
  const sign = ms > 0 ? "+" : "−";
  const abs = Math.abs(ms);
  return abs >= 1000 ? `${sign}${String(Math.round(abs / 100) / 10).replace(".", ",")} s` : `${sign}${abs} ms`;
}

/** Décalages en cours, pour la fiche : « Audio 1 +120 ms · Sous-titre 2 −1,5 s » ; « » si aucun. */
export function delaysSummary(entries: readonly SyncEntry[]): string {
  return entries
    .filter((e) => e.delayMs !== 0)
    .map((e) => `${e.label.split(" · ")[0]} ${shortDelay(e.delayMs)}`)
    .join(" · ");
}
