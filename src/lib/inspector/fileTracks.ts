// fileTracks.ts — pistes d'UN fichier : lecture (contexte et vues) et écriture dans `encoder`. Partagé par l'onglet
// Pistes de l'inspecteur et la revue avant encodage, pour que les deux montrent et écrivent la même chose. Les règles
// sont dans les modules purs (`pistesContext`, `tracksEdits`).

import { encoder } from "#lib/stores/encoder.svelte";
import { tracksEditable } from "#lib/stores/encoding/fileEvents";
import { normalizeTrackEdits, setVideoLanguage, setVideoTitle } from "#lib/stores/encoding/trackEdits";
import { filesStore } from "#lib/stores/files/files.store.svelte";
import { langName } from "#lib/stores/naming";
import type { AppFile } from "#lib/stores/types";
import type { TrackFlag } from "./pisteCardModel";
import { buildTrackContext, derivePistesViews, planFlagEdit, type TrackEnv } from "./pistesContext";
import { planSetLang, setIncludedEdits, setTitleEdits } from "./tracksEdits";
import { trackAutoTitle, type TrackView } from "./tracksModel";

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
  if (!tracksEditable(e.file) || t.kind === "video") return;
  const s = e.file.streams.find((x) => x.index === t.index);
  if (!s) return;
  encoder.setFileTrackEdits(e.file.path, normalizeTrackEdits(setIncludedEdits(e.ctx, s, on), e.file.streams));
}

export function setTrackFlag(e: FileTracks, t: TrackView, flag: TrackFlag, value: boolean): void {
  if (!tracksEditable(e.file)) return;
  const s = e.file.streams.find((x) => x.index === t.index);
  const next = s ? planFlagEdit(e.ctx, e.views.model, s, flag, value) : null;
  if (!next) return;
  encoder.setFileTrackEdits(e.file.path, normalizeTrackEdits(next, e.file.streams));
  if (flag === "default" && value && t.kind === "subtitle") filesStore.clearExternalSubDefaults(e.file.path);
}

/** Corrige la langue d'une piste (vidéo comprise). */
export function setTrackLang(e: FileTracks, t: TrackView, lang: string): void {
  const s = tracksEditable(e.file) ? e.file.streams.find((x) => x.index === t.index) : undefined;
  if (!s) return;
  const { path, streams } = e.file;
  if (s.codec_type === "video") {
    encoder.setFileTrackEdits(path, normalizeTrackEdits(setVideoLanguage(e.ctx.edits, s, lang), streams));
    return;
  }
  const plan = planSetLang(e.ctx, s, lang, t.included);
  if (!plan) return;
  for (const c of plan.langChanges) {
    if (c.kind === "audio") encoder.setAudioOverride(path, c.index, c.lang);
    else encoder.setSubOverride(path, c.index, c.lang);
  }
  if (plan.changed) encoder.setFileTrackEdits(path, normalizeTrackEdits(plan.edits, streams));
}

/** Région d'une piste audio ou de sous-titres : `null` = revenir à la région détectée ; "" = imposer « aucune région ». */
export function setTrackRegion(e: FileTracks, t: TrackView, region: string | null): void {
  if (!tracksEditable(e.file) || t.kind === "video") return;
  if (region === null) encoder.clearRegionOverride(e.file.path, t.index);
  else encoder.setRegionOverride(e.file.path, t.index, region);
}

export function setTrackTitle(e: FileTracks, t: TrackView, title: string): void {
  const s = tracksEditable(e.file) ? e.file.streams.find((x) => x.index === t.index) : undefined;
  if (!s) return;
  const next = s.codec_type === "video" ? setVideoTitle(e.ctx.edits, s, title.trim(), trackAutoTitle(s, e.ctx)) : setTitleEdits(e.ctx, s, title);
  encoder.setFileTrackEdits(e.file.path, normalizeTrackEdits(next, e.file.streams));
}

/**
 * Même réglage sur la piste `index` de plusieurs fichiers aux pistes identiques (onglet Pistes, groupe). Chaque fichier garde ses
 * propres règles ; les écritures d'un même clic ne font qu'une entrée d'historique (`recordHistory`).
 */
export function forEachTrack(entries: readonly FileTracks[], index: number, fn: (e: FileTracks, t: TrackView) => void): void {
  for (const e of entries) {
    const t = e.views.after.find((x) => x.index === index);
    if (t) fn(e, t);
  }
}
