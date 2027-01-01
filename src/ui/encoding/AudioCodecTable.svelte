<!-- AudioCodecTable.svelte — « Règles » : une ligne par format d'origine, UN choix (Copier, AAC, AC3, OPUS) et son résultat
     écrit à côté. Les formats présents dans les fichiers d'abord, les autres en gris dessous. Aucune logique de règle
     ici : les changements remontent par onaction / ontarget (AudioTab → encoder.setAudioCodecRule). -->
<script lang="ts">
  import { Segmented } from "#components/base";
  import type { AudioCodec, AudioCodecRules, ContainerFormat } from "#lib/stores/types";
  import { DEFAULT_SRC, TARGET_CODECS, getRule, rowView, targetOptions, type CodecSrc, type RuleAction } from "#lib/stores/encoding/audioCodecTable";

  interface Props {
    sources: readonly CodecSrc[];
    /** Par format présent dans les fichiers : « 12 pistes, dans 12 épisodes ». */
    use: ReadonlyMap<string, { text: string }>;
    rules: AudioCodecRules;
    container: ContainerFormat;
    bitrate: number;
    onaction: (srcId: string, action: RuleAction) => void;
    ontarget: (srcId: string, target: AudioCodec) => void;
  }
  let { sources, use, rules, container, bitrate, onaction, ontarget }: Props = $props();

  type Choice = "copy" | AudioCodec;
  const options = $derived([{ id: "copy" as Choice, label: "Copier" }, ...targetOptions(container)]);
  const present = $derived(sources.filter((s) => use.has(s.id)));
  const absent = $derived(sources.filter((s) => !use.has(s.id)));
  const nameOf = (s: CodecSrc) => (s.id === DEFAULT_SRC.id ? "Tous les autres" : s.label);

  function result(src: CodecSrc): { text: string; warn: boolean } {
    const v = rowView(getRule(rules, src.id), container, bitrate);
    if (v.isCopy) return { text: src.id === DEFAULT_SRC.id ? "Restent tels quels" : `Reste en ${src.label}`, warn: false };
    const target = TARGET_CODECS.find((t) => t.id === v.target)?.label ?? v.target;
    if (v.targetBlocked) return { text: `${target} impossible en MP4`, warn: true };
    return { text: `${src.id === DEFAULT_SRC.id ? "Deviennent" : "Devient"} ${target} ${bitrate} kb/s`, warn: false };
  }
  const pick = (src: CodecSrc, c: Choice) => (c === "copy" ? onaction(src.id, "copy") : ontarget(src.id, c));
</script>

{#snippet row(src: CodecSrc)}
  {@const r = getRule(rules, src.id)}
  {@const res = result(src)}
  <div class={["ct-row", !use.has(src.id) && "ct-row--absent"]} role="row">
    <span class="ct-name" role="cell">{nameOf(src)}</span>
    <span class="ct-use" role="cell" title={use.get(src.id)?.text}>{use.get(src.id)?.text ?? "Aucune piste"}</span>
    <span role="cell"><Segmented fill {options} value={r.action === "copy" ? "copy" : r.targetCodec} onchange={(c) => pick(src, c)} label="Pistes {nameOf(src)}" /></span>
    <span class={["ct-res", res.warn && "ct-res--warn"]} role="cell">{res.text}</span>
  </div>
{/snippet}

<div class="ct" role="table" aria-label="Règles par format d'origine">
  <div class="ct-row ct-head" role="row">
    <span role="columnheader">Format d'origine</span>
    <span class="ct-use" role="columnheader">Dans vos fichiers</span>
    <span role="columnheader">Que faire</span>
    <span role="columnheader">Résultat</span>
  </div>
  {#each present as src (src.id)}{@render row(src)}{/each}
  {#if present.length > 0 && absent.length > 0}<p class="ct-sep">Absents de vos fichiers</p>{/if}
  {#each absent as src (src.id)}{@render row(src)}{/each}
</div>

<style>
  .ct { margin-top: var(--sp-5); }
  .ct-row {
    display: grid; grid-template-columns: minmax(0, 4fr) minmax(0, 5fr) minmax(0, 6fr) minmax(0, 4fr);
    align-items: center; gap: var(--sp-6); min-height: var(--ctl-h-lg); font-size: var(--fs-sm); color: var(--color-text);
  }
  .ct-row + .ct-row, .ct-sep + .ct-row { border-top: 1px solid var(--row-line); }
  .ct-head { min-height: var(--ctl-h-sm); padding-bottom: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); }
  .ct-name { font-weight: 600; }
  .ct-name, .ct-use, .ct-res { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ct-row--absent .ct-name { font-weight: 400; }
  .ct-row--absent :is(.ct-name, .ct-use, .ct-res) { color: var(--color-subtext); }
  .ct-row .ct-res--warn { color: var(--color-warning); }
  .ct-sep { margin: 0; padding: var(--sp-5) 0 var(--sp-3); border-top: 1px solid var(--row-line); font-size: var(--fs-xs); color: var(--color-subtext); }
  @container win (max-width: 1100px) {
    .ct-row { grid-template-columns: minmax(0, 3fr) minmax(0, 8fr) minmax(0, 5fr); gap: var(--sp-4); }
    .ct-use { display: none; }
  }
</style>
