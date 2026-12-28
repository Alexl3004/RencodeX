// fileTracks.ts — pistes d'UN fichier : lecture (contexte et vues) et écriture dans `encoder`. Partagé par l'onglet
// Pistes de l'inspecteur et la revue avant encodage, pour que les deux montrent et écrivent la même chose. Les règles
// sont dans les modules purs (`pistesContext`, `tracksEdits`).

import { encoder } from "#lib/stores/encoder.svelte";
import { normalizeTrackEdits } from "#lib/stores/encoding/trackEdits";
import { langName } from "#lib/stores/naming";
import type { AppFile } from "#lib/stores/types";
import type { TrackFlag } from "./pisteCardModel";
import { buildTrackContext, derivePistesViews, planFlagEdit, type TrackEnv } from "./pistesContext";
import { setIncludedEdits } from "./tracksEdits";
import type { TrackView } from "./tracksModel";

export function trackEnvOf(f: AppFile): TrackEnv {
  const audio = encoder.trackSelFor(f, "audio");
  const subs = encoder.trackSelFor(f, "subs");
  return {
    edits: encoder.trackEdits[f.path],
    audioLangOv: encoder.audioOverrides[f.path],
    subLangOv: encoder.subOverrides[f.path],
    regionOv: encoder.regionOverrides[f.path],
    audioSel: audio.langs,
    subSel: subs.langs,
    audioUnmatched: audio.unmatched,
    subUnmatched: subs.unmatched,
    settings: encoder.fileSettings(f),
    subtitleCodecRules: encoder.subtitleCodecRules,
    langLabel: langName,
  };
}

/** Contexte et vues d'un fichier, à recalculer (`$derived`) à chaque changement. */
export function fileTracksOf(file: AppFile) {
  const ctx = buildTrackContext(file, trackEnvOf(file));
  return { file, ctx, views: derivePistesViews(ctx) };
}
export type FileTracks = ReturnType<typeof fileTracksOf>;

/** Garde ou retire une piste audio ou de sous-titres. Sans effet sur un fichier qui n'est plus modifiable. */
export function setTrackIncluded(e: FileTracks, t: TrackView, on: boolean): void {
  if (e.file.status !== "ready" || t.kind === "video") return;
  const s = e.file.streams.find((x) => x.index === t.index);
  if (!s) return;
  encoder.setFileTrackEdits(e.file.path, normalizeTrackEdits(setIncludedEdits(e.ctx, s, on), e.file.streams));
}

export function setTrackFlag(e: FileTracks, t: TrackView, flag: TrackFlag, value: boolean): void {
  if (e.file.status !== "ready") return;
  const s = e.file.streams.find((x) => x.index === t.index);
  const next = s ? planFlagEdit(e.ctx, e.views.model, s, flag, value) : null;
  if (next) encoder.setFileTrackEdits(e.file.path, normalizeTrackEdits(next, e.file.streams));
}
