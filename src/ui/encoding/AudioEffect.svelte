<!--
  AudioEffect — « Effet sur vos fichiers » (Règles audio) : ce que deviennent les pistes audio réellement gardées
  (langues cochées puis cases manuelles, comme l'encodage). Les épisodes aux pistes identiques sont réunis. Lecture seule :
  les jobs viennent de `encoder.previewJobs` (mêmes règles que l'encodage, préréglage propre de chaque fichier compris).
-->
<script module lang="ts">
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
  export function audioEffectRows(): EffectFile[] {
    const ready = encoder.files.filter((f) => f.status === "ready");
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
</script>

<script lang="ts">
  import { EmptyState } from "#components/base";
  import { groupEffect } from "#lib/encoding/audioEffectModel";

  let { files }: { files: readonly EffectFile[] } = $props();

  const groups = $derived(groupEffect(files));
  const langOf = (code: string) => (code === "und" || !code ? "Langue inconnue" : langName(code));
</script>

{#if groups.length === 0}
  <EmptyState title="Aucun fichier prêt" description="Ajoutez des fichiers à la file : leurs pistes audio s'affichent ici avec ce que les règles en font." />
{:else}
  <table class="fx">
    <thead><tr><th class="fx-title">Titre</th><th>Langue</th><th>Aujourd'hui</th><th>Après l'encodage</th></tr></thead>
    {#each groups as g (g.key)}
      <tbody>
        {#each g.tracks.length > 0 ? g.tracks : [null] as t, i (i)}
          <tr>
            {#if i === 0}
              <td class="fx-title" rowspan={Math.max(1, g.tracks.length)} title={g.files.map((f) => f.filename).join("\n")}>
                <span class="fx-name">{g.name}</span>
                <span class="fx-note">{g.count}</span>
                {#if g.ownPreset}<span class="fx-note">Suit son préréglage : {g.ownPreset}</span>{/if}
                {#if g.dropped > 0}<span class="fx-note">{g.dropped} piste{g.dropped > 1 ? "s" : ""} retirée{g.dropped > 1 ? "s" : ""}{g.files.length > 1 ? " par épisode" : ""}</span>{/if}
              </td>
            {/if}
            {#if t}
              <td>{langOf(t.lang)}{#if t.title}<span class="fx-note">{t.title}</span>{/if}</td>
              <td>{t.from}</td>
              <td class={{ "fx-copy": t.copy }}>{t.copy ? "Copiée telle quelle" : t.to}</td>
            {:else}
              <td colspan="3" class="fx-copy">Aucune piste audio gardée</td>
            {/if}
          </tr>
        {/each}
      </tbody>
    {/each}
  </table>
{/if}

<style>
  .fx { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: var(--fs-sm); color: var(--color-text); }
  .fx th { padding: 0 var(--sp-5) var(--sp-3) 0; text-align: left; font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); }
  .fx .fx-title { width: 40%; }
  .fx td { height: var(--ctl-h-md); padding: var(--sp-3) var(--sp-5) var(--sp-3) 0; vertical-align: top; overflow-wrap: anywhere; }
  .fx tbody { border-top: 1px solid var(--color-border); }
  .fx-name { font-weight: 600; }
  .fx-note { display: block; font-size: var(--fs-xs); color: var(--color-subtext); }
  .fx .fx-copy { color: var(--color-subtext); }
</style>
