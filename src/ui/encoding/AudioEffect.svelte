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
  <ul class="fx" aria-label="Pistes gardées, par titre">
    {#each groups as g (g.key)}
      <li>
        <div title={g.files.map((f) => f.filename).join("\n")}>
          <span class="fx-name">{g.name}</span>
          <span class="fx-note">{g.count}</span>
          {#if g.ownPreset}<span class="fx-note">Suit son préréglage : {g.ownPreset}</span>{/if}
          {#if g.dropped > 0}<span class="fx-note">{g.dropped} piste{g.dropped > 1 ? "s" : ""} retirée{g.dropped > 1 ? "s" : ""}{g.files.length > 1 ? " par épisode" : ""}</span>{/if}
        </div>
        <div>
          {#each g.tracks as t, i (i)}
            <div class="fx-track"><span class={{ "fx-copy": t.copy }}>{t.from}{t.copy ? ", copiée" : ` → ${t.to}`}</span><span class="fx-note">{langOf(t.lang)}{#if t.title}, {t.title}{/if}</span></div>
          {:else}
            <span class="fx-copy">Aucune piste audio gardée</span>
          {/each}
        </div>
      </li>
    {/each}
  </ul>
{/if}

<style>
  .fx { flex: 1 1 0; min-height: calc(var(--ctl-h-lg) * 4); overflow-y: auto; list-style: none; margin: 0; padding: 0; font-size: var(--fs-sm); line-height: 1.42; color: var(--color-text); }
  .fx li { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--sp-5); padding: var(--sp-4) 0; border-top: 1px solid var(--color-border); overflow-wrap: anywhere; }
  .fx-track + .fx-track { margin-top: var(--sp-3); }
  .fx-name { font-weight: 600; }
  .fx-note { display: block; font-size: var(--fs-xs); color: var(--color-subtext); }
  .fx-copy { color: var(--color-subtext); }
</style>
