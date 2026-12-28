<!--
  AudioEffect — « Effet sur vos fichiers » (Règles audio) : chaque fichier prêt, ses pistes audio réellement gardées
  (langues cochées puis cases manuelles, comme l'encodage) et ce qui leur arrive : copiée, ou réencodée avec la cible
  et le débit. Lecture seule : les jobs viennent de `encoder.previewJobs` (mêmes règles que l'encodage, préréglage
  propre de chaque fichier compris). `selected` : codec source mis en évidence (et filtre des fichiers).
-->
<script module lang="ts">
  import { encoder } from "#lib/stores/encoder.svelte";
  import { CUSTOM_LABEL } from "#lib/stores/encoding/filePreset";
  import { includedIndexes } from "#lib/stores/encoding/trackEdits";
  import { DEFAULT_SRC, KNOWN_CODECS, TARGET_CODECS } from "#lib/stores/encoding/audioCodecTable";

  const KNOWN = new Map(KNOWN_CODECS.map((c) => [c.id, c.label]));
  const TARGET = new Map(TARGET_CODECS.map((t) => [t.id, t.label]));
  /** Règle du tableau qui pilote ce codec : lui-même s'il est listé, sinon « Autres codecs ». */
  const srcIdOf = (codec: string) => (KNOWN.has(codec.toLowerCase()) ? codec.toLowerCase() : DEFAULT_SRC.id);
  const channelsLabel = (n?: number) => (!n ? "" : n === 1 ? "mono" : n === 2 ? "2.0" : n === 6 ? "5.1" : n === 8 ? "7.1" : `${n} canaux`);

  export interface EffectTrack { index: number; lang: string; src: string; srcId: string; copy: boolean; out: string }
  export interface EffectFile { path: string; filename: string; tracks: EffectTrack[]; ownPreset: string | null; dropped: number }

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
        const name = KNOWN.get(s.codec_name.toLowerCase()) ?? s.codec_name.toUpperCase();
        return {
          index: s.index,
          lang: job.audio_overrides?.[s.index] ?? s.language ?? "und",
          src: [name, channelsLabel(s.channels), s.title].filter(Boolean).join(" · "),
          srcId: srcIdOf(s.codec_name),
          copy,
          out: copy ? "copiée" : `→ ${TARGET.get(rule.targetCodec) ?? rule.targetCodec} ${job.audio_bitrate} kbps`,
        };
      });
      const st = encoder.filePresetState(f);
      return [{ path: f.path, filename: f.filename, tracks, ownPreset: st.kind === "preset" ? st.preset.label : st.kind === "custom" ? CUSTOM_LABEL : null, dropped: audio.length - tracks.length }];
    });
  }
</script>

<script lang="ts">
  import { Button, EmptyState } from "#components/base";

  let { files = [], selected = null, onclear }: { files?: EffectFile[]; selected?: string | null; onclear?: () => void } = $props();

  let shown = $derived(selected ? files.filter((f) => f.tracks.some((t) => t.srcId === selected)) : files);
  let all = $derived(files.flatMap((f) => f.tracks));
  let reencoded = $derived(all.filter((t) => !t.copy).length);
  const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? "s" : ""}`;
  /* Maquette L4-04 : synthèse Copiées / Réencodées / Retirées. */
  const uniq = (xs: string[]) => [...new Set(xs)].join(", ");
  const codecOf = (t: EffectTrack) => t.src.split(" · ")[0];
  let copiedTracks = $derived(all.filter((t) => t.copy));
  let reTracks = $derived(all.filter((t) => !t.copy));
  let dropped = $derived(files.reduce((n, f) => n + f.dropped, 0));
</script>

<section class="fx" aria-label="Effet sur vos fichiers">
  <header class="fx-head">
    <h3>Effet sur vos fichiers</h3>
    <p>
      {#if files.length === 0}Ce que deviennent les pistes audio des fichiers prêts.
      {:else}{plural(files.length, "fichier")} prêt{files.length > 1 ? "s" : ""} · {plural(all.length, "piste")} audio gardée{all.length > 1 ? "s" : ""}{selected ? ` · ${shown.length} fichier${shown.length > 1 ? "s" : ""} avec ce codec` : ""}{/if}
    </p>
  </header>
  {#if files.length > 0}
    <dl class="fx-sum">
      <dt>Copiées</dt><dd>{copiedTracks.length === 0 ? "aucune" : `${plural(copiedTracks.length, "piste")} · ${uniq(copiedTracks.map(codecOf))}`}</dd>
      <dt>Réencodées</dt><dd class:fx-re={reencoded > 0}>{reencoded === 0 ? "aucune" : `${plural(reencoded, "piste")} · ${uniq(reTracks.map((t) => `${codecOf(t)} ${t.out}`))}`}</dd>
      <dt>Retirées</dt><dd>{dropped === 0 ? "aucune" : plural(dropped, "piste")}</dd>
    </dl>
    {#if selected}<Button variant="ghost" size="sm" class="fx-clear" onclick={() => onclear?.()}>Ne plus mettre en évidence</Button>
    {:else}<p class="fx-hint">Cliquer un codec à gauche met ses pistes en évidence dans vos fichiers.</p>{/if}
    <h4 class="fx-detail">Détail par fichier</h4>
  {/if}

  {#if files.length === 0}
    <EmptyState title="Aucun fichier prêt" description="Ajoutez des fichiers à la file : leurs pistes audio s'affichent ici avec ce que les règles en font." />
  {:else}
    <ul class="fx-list">
      {#each shown as f (f.path)}
        <li class="fx-file">
          <span class="fx-name" title={f.filename}>{f.filename}</span>
          {#if f.ownPreset}<span class="fx-own">Suit les règles audio de son préréglage : {f.ownPreset}</span>{/if}
          {#each f.tracks as t (t.index)}
            <span class="fx-track" class:fx-track--on={selected !== null && t.srcId === selected} class:fx-track--dim={selected !== null && t.srcId !== selected}>
              <span class="fx-lang">{t.lang}</span>
              <span class="fx-src">{t.src}</span>
              <span class="fx-out" class:fx-out--re={!t.copy}>{t.out}</span>
            </span>
          {:else}
            <span class="fx-own">Aucune piste audio gardée.</span>
          {/each}
          {#if f.dropped > 0}<span class="fx-drop">{plural(f.dropped, "piste")} écartée{f.dropped > 1 ? "s" : ""} par vos choix de langues</span>{/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .fx { flex: 0 1 auto; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: var(--sp-4); }
  .fx-head { flex: none; }
  .fx-head h3 { margin: 0; font-family: var(--font-display); font-size: var(--fs-body-lg); font-weight: 600; color: var(--color-text); }
  .fx-head p { margin: 2px 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .fx-sum { flex: none; display: grid; grid-template-columns: 6.5rem minmax(0, 1fr); gap: var(--sp-3) var(--sp-4); margin: 0; padding-bottom: var(--sp-4); border-bottom: 1px solid var(--color-border); font-size: var(--fs-body-lg); }
  .fx-sum dt { color: var(--color-subtext); }
  .fx-sum dd { margin: 0; min-width: 0; color: var(--color-text); }
  .fx-sum dd.fx-re { color: var(--color-warning); }
  .fx-hint { flex: none; margin: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  .fx :global(.btn.fx-clear) { align-self: flex-start; }
  .fx-detail { flex: none; margin: var(--sp-2) 0 0; font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); }
  .fx-list { flex: 0 1 auto; min-height: 0; overflow-y: auto; list-style: none; margin: 0; padding: 0; }
  .fx-file { display: flex; flex-direction: column; gap: var(--sp-2); padding: var(--sp-4) 0; border-bottom: 1px solid var(--row-line); }
  .fx-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--fs-sm); color: var(--color-text); }
  .fx-own, .fx-drop { font-size: var(--fs-xs); color: var(--color-subtext2); }
  .fx-own { color: var(--color-subtext); }
  .fx-track {
    display: grid; grid-template-columns: calc(var(--ctl-h-md) * 1.25) minmax(0, 1fr) auto; gap: var(--sp-4);
    padding: 1px var(--sp-2); border-radius: var(--r-ctl); font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .fx-track--on { background: var(--row-selected); box-shadow: var(--sh-row-bar); color: var(--color-text); }
  .fx-track--dim { opacity: 0.55; }
  .fx-lang { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .fx-src { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fx-out { white-space: nowrap; }
  .fx-out--re { color: var(--color-text); font-weight: 600; }
</style>
