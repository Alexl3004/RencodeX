<!-- AudioCodecTable.svelte — Règles audio : une ligne par format d'origine, UN choix (Copier, AAC, AC3, OPUS) et son résultat
     écrit à côté. Aucune logique de règle ici : les changements remontent par onaction / ontarget
     (AudioTab → encoder.setAudioCodecRule). -->
<script lang="ts">
  import { Segmented } from "#components/base";
  import ServiceRow from "#components/setting/service/ServiceRow.svelte";
  import type { AudioCodec, AudioCodecRules, ContainerFormat } from "#lib/stores/types";
  import { DEFAULT_SRC, TARGET_CODECS, getRule, rowView, targetOptions, type CodecSrc, type RuleAction } from "#lib/stores/encoding/audioCodecTable";

  interface Props {
    sources: readonly CodecSrc[];
    /** Formats des pistes du fichier pris en exemple. */
    present: ReadonlySet<string>;
    rules: AudioCodecRules;
    container: ContainerFormat;
    bitrate: number;
    onaction: (srcId: string, action: RuleAction) => void;
    ontarget: (srcId: string, target: AudioCodec) => void;
  }
  let { sources, present, rules, container, bitrate, onaction, ontarget }: Props = $props();

  type Choice = "copy" | AudioCodec;
  const options = $derived([{ id: "copy" as Choice, label: "Copier" }, ...targetOptions(container)]);
  const nameOf = (s: CodecSrc) => (s.id === DEFAULT_SRC.id ? "Tous les autres" : s.label);

  function result(src: CodecSrc): { text: string; warn: boolean } {
    const all = src.id === DEFAULT_SRC.id;
    const v = rowView(getRule(rules, src.id), container, bitrate);
    if (v.isCopy) return { text: all ? "Restent tels quels" : "Reste tel quel", warn: false };
    const target = TARGET_CODECS.find((t) => t.id === v.target)?.label ?? v.target;
    if (v.targetBlocked) return { text: `${target} impossible en MP4`, warn: true };
    return { text: `${all ? "Deviennent" : "Devient"} ${target} ${bitrate}`, warn: false };
  }
  const pick = (src: CodecSrc, c: Choice) => (c === "copy" ? onaction(src.id, "copy") : ontarget(src.id, c));
</script>

{#each sources as src (src.id)}
  {@const r = getRule(rules, src.id)}
  {@const res = result(src)}
  <ServiceRow label={nameOf(src)}>
    <!-- Sur la ligne, pas dessous : changer de fichier ne change pas la hauteur des lignes. -->
    {#if present.has(src.id)}<span class="ct-in">Dans le fichier choisi</span>{/if}
    <span class={["ct-res", res.warn && "ct-res--warn"]}>{res.text}</span>
    <Segmented {options} value={r.action === "copy" ? "copy" : r.targetCodec} onchange={(c) => pick(src, c)} label="Pistes {nameOf(src)}" />
  </ServiceRow>
{/each}

<style>
  .ct-res { text-align: right; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; color: var(--color-subtext); }
  .ct-in { font-size: var(--fs-xs); font-weight: 600; color: var(--color-text); }
  .ct-res--warn { color: var(--color-warning); }
</style>
