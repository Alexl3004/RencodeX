<!-- AudioCodecTable.svelte — « Règles par codec source » : une ligne par codec, UN choix (Copier / → AAC / → AC3 / → OPUS),
     codecs des fichiers chargés en tête avec leur nombre de pistes. Cliquer le nom d'un codec le sélectionne (ses pistes
     ressortent dans « Effet sur vos fichiers »). Aucune logique de règle ici : les changements remontent par
     onaction / ontarget (AudioTab → encoder.setAudioCodecRule). -->
<script lang="ts">
  import { Button, Segmented } from "#components/base";
  import type { AudioCodec, AudioCodecRules, ContainerFormat } from "#lib/stores/types";
  import { TARGET_CODECS, getRule, isTargetAvailable, type CodecSrc, type RuleAction } from "#lib/stores/encoding/audioCodecTable";

  interface Props {
    sources: readonly CodecSrc[];
    /** Nombre de pistes gardées par codec source (fichiers chargés) ; absent = codec absent des fichiers. */
    counts?: ReadonlyMap<string, number>;
    rules: AudioCodecRules;
    container: ContainerFormat;
    /** Codec sélectionné (mis en évidence dans l'effet sur les fichiers), ou null. */
    selected?: string | null;
    onselect?: (srcId: string | null) => void;
    onaction: (srcId: string, action: RuleAction) => void;
    ontarget: (srcId: string, target: AudioCodec) => void;
  }
  let { sources, counts = new Map(), rules, container, selected = null, onselect, onaction, ontarget }: Props = $props();

  type Choice = "copy" | AudioCodec;
  let choices = $derived([
    { id: "copy" as Choice, label: "Copier" },
    ...TARGET_CODECS.map((t) => ({ id: t.id as Choice, label: `→ ${t.label}`, disabled: !isTargetAvailable(t.id, container) })),
  ]);
  const choiceOf = (srcId: string): Choice => {
    const r = getRule(rules, srcId);
    return r.action === "copy" ? "copy" : r.targetCodec;
  };
  function choose(srcId: string, c: Choice) {
    if (c === "copy") onaction(srcId, "copy");
    else ontarget(srcId, c);
  }
  const tracks = (n: number) => `${n} piste${n > 1 ? "s" : ""}`;
</script>

<ul class="ct" aria-label="Règles par codec source">
  {#each sources as src (src.id)}
    {@const n = counts.get(src.id)}
    {@const on = selected === src.id}
    <li class="ct-row" class:ct-row--on={on} class:ct-row--absent={n === undefined}>
      <Button
        variant="ghost"
        class="ct-name"
        aria-pressed={on}
        title={on ? "Ne plus mettre ses pistes en évidence" : "Mettre ses pistes en évidence dans vos fichiers"}
        onclick={() => onselect?.(on ? null : src.id)}
      >
        <span class="ct-dot" aria-hidden="true"></span>{src.label}
      </Button>
      <Segmented compact options={choices} value={choiceOf(src.id)} onchange={(c) => choose(src.id, c)} label="Pistes {src.label}" />
      <span class="ct-n">{n === undefined ? "" : tracks(n)}</span>
    </li>
  {/each}
</ul>

<style>
  .ct { list-style: none; margin: 0; padding: 0; }
  .ct-row {
    display: grid; grid-template-columns: minmax(calc(var(--ctl-h-md) * 4), 1fr) auto minmax(calc(var(--ctl-h-md) * 2), 1fr);
    align-items: center; gap: var(--sp-5); min-height: var(--ctl-h-lg); padding: 0 var(--sp-3) 0 0;
    border-bottom: 1px solid var(--row-line);
  }
  .ct-row:hover { background: var(--row-hover); }
  .ct-row--on, .ct-row--on:hover { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .ct-row :global(.btn.ct-name) {
    justify-content: flex-start; gap: var(--sp-3); padding: 0 var(--sp-3); border: 0; background: transparent; box-shadow: none;
    font-size: var(--fs-sm); font-weight: 400; color: var(--color-text);
  }
  .ct-row--absent :global(.btn.ct-name) { color: var(--color-subtext); }
  .ct-dot { flex: none; width: 5px; height: 5px; border-radius: 50%; background: var(--color-accent); }
  .ct-row--absent .ct-dot { visibility: hidden; }
  .ct-n { text-align: right; font-size: var(--fs-xs); color: var(--color-subtext2); font-variant-numeric: tabular-nums; }
</style>
