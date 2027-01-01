// audioEffect.ts — Règles audio : ce que deviennent les pistes réellement gardées des fichiers prêts (langues cochées puis cases
// manuelles, comme l'encodage). Lecture seule : les jobs viennent de `encoder.previewJobs` (préréglage propre compris).
import { encoder } from "#lib/stores/encoder.svelte";
import { trackNote, type EffectFile } from "#lib/encoding/audioEffectModel";
import { CUSTOM_LABEL } from "#lib/stores/encoding/filePreset";
import { includedIndexes } from "#lib/stores/encoding/trackEdits";
import { DEFAULT_SRC, KNOWN_CODECS, TARGET_CODECS } from "#lib/stores/encoding/audioCodecTable";
import { langName } from "#lib/stores/naming";

const KNOWN = new Map(KNOWN_CODECS.map((c) => [c.id, c.label]));
const TARGET = new Map(TARGET_CODECS.map((t) => [t.id, t.label]));
/** Règle du tableau qui pilote ce codec : lui-même s'il est listé, sinon « Tous les autres ». */
const srcIdOf = (codec: string) => (KNOWN.has(codec.toLowerCase()) ? codec.toLowerCase() : DEFAULT_SRC.id);
const channelsLabel = (n?: number) => (!n ? "" : n === 1 ? "mono" : n === 2 ? "2.0" : n === 6 ? "5.1" : n === 8 ? "7.1" : `${n} canaux`);

/**
 * Fichiers prêts et leurs pistes audio gardées, avec ce qui leur arrive. À appeler dans un `$derived` (lit les stores).
 * Mêmes jobs que l'encodage (`previewJobs`) : langues, cases manuelles et préréglage propre de chaque fichier compris.
 */
export function audioEffectRows(paths?: readonly string[]): EffectFile[] {
  const ready = encoder.files.filter((f) => f.status === "ready" && (!paths || paths.includes(f.path)));
  if (ready.length === 0) return [];
  const jobs = new Map(encoder.previewJobs(ready.map((f) => f.path)).map((j) => [j.input_path, j]));
  return ready.flatMap((f) => {
    const job = jobs.get(f.path);
    if (!job) return [];
    const edits = { edits: job.track_edits ?? {}, audio_order: job.audio_order ?? [], sub_order: job.sub_order ?? [] };
    const kept = includedIndexes(job.streams, "audio", new Set(job.audio_langs ?? []), job.audio_overrides, edits);
    const audio = job.streams.filter((s) => s.codec_type === "audio");
    const tracks = audio.filter((s) => kept.has(s.index)).map((s) => {
      const rule = job.stream_audio_rules[String(s.index)];
      const copy = !rule || rule.action === "copy";
      const lang = job.audio_overrides?.[s.index] ?? s.language ?? "und";
      const name = KNOWN.get(s.codec_name.toLowerCase()) ?? s.codec_name.toUpperCase();
      return {
        lang,
        from: [name, channelsLabel(s.channels)].filter(Boolean).join(" "),
        title: trackNote(s.title ?? "", lang, langName(lang)),
        srcId: srcIdOf(s.codec_name),
        copy,
        to: copy ? "" : `${TARGET.get(rule.targetCodec) ?? rule.targetCodec} ${job.audio_bitrate} kb/s`,
      };
    });
    const st = encoder.filePresetState(f);
    return [{ path: f.path, filename: f.filename, cleaned: f.cleaned, tracks, ownPreset: st.kind === "preset" ? st.preset.label : st.kind === "custom" ? CUSTOM_LABEL : null, dropped: audio.length - tracks.length }];
  });
}
