<!-- AudioCodecTable.svelte — « Règles par codec source » : une ligne par codec, UN choix (Copier / → AAC / → AC3 / → OPUS),
     codecs des fichiers chargés en tête avec leur nombre de pistes. Cliquer le nom d'un codec le sélectionne (ses pistes
     ressortent dans « Effet sur vos fichiers »). Aucune logique de règle ici : les changements remontent par
     onaction / ontarget (AudioTab → encoder.setAudioCodecRule). -->
<script lang="ts">
  import { Button, Segmented, Select } from "#components/base";
  import type { AudioCodec, AudioCodecRules, ContainerFormat } from "#lib/stores/types";
  import { getRule, targetOptions, type CodecSrc, type RuleAction } from "#lib/stores/encoding/audioCodecTable";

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

  /* Maquette L4-04 : Copier / Réencoder, puis la cible (grisée quand la piste est copiée). */
  const ACTIONS = [{ id: "copy" as RuleAction, label: "Copier" }, { id: "reencode" as RuleAction, label: "Réencoder" }];
  let targets = $derived(targetOptions(container).map((t) => ({ value: t.id, label: t.label, disabled: t.disabled })));
  const tracks = (n: number) => `${n} piste${n > 1 ? "s" : ""}`;
</script>

<div class="ct" role="table" aria-label="Règles par codec source">
  <div class="ct-head" role="row">
    <span role="columnheader">Codec source · que faire de ses pistes</span>
    <span role="columnheader"></span>
    <span role="columnheader">Cible</span>
    <span role="columnheader">Dans vos fichiers</span>
  </div>
  {#each sources as src (src.id)}
    {@const n = counts.get(src.id)}
    {@const on = selected === src.id}
    {@const r = getRule(rules, src.id)}
    <div class="ct-row" role="row" class:ct-row--on={on} class:ct-row--absent={n === undefined}>
      <Button
        variant="ghost"
        class="ct-name"
        aria-pressed={on}
        title={on ? "Ne plus mettre ses pistes en évidence" : "Mettre ses pistes en évidence dans vos fichiers"}
        onclick={() => onselect?.(on ? null : src.id)}
      >
        <span class="ct-dot" aria-hidden="true"></span>{src.label}
      </Button>
      <Segmented options={ACTIONS} value={r.action === "copy" ? "copy" : "reencode"} onchange={(a) => onaction(src.id, a)} label="Pistes {src.label}" />
      <Select size="md" class="ct-target" aria-label="Cible des pistes {src.label}" disabled={r.action === "copy"}
        value={r.targetCodec} options={targets} onchange={(v) => ontarget(src.id, v as AudioCodec)} />
      <span class="ct-n">{n === undefined ? "—" : tracks(n)}</span>
    </div>
  {/each}
</div>

<style>
  /* Maquette L4-04 : tableau en carte, en-tête de colonnes, lignes de 40 px séparées par un filet. */
  .ct { background: var(--color-layer-1); border: 1px solid var(--color-border); border-radius: var(--r-card); overflow: hidden; }
  .ct-head, .ct-row {
    display: grid; grid-template-columns: minmax(calc(var(--ctl-h-md) * 4), 1fr) auto 6.5rem 7rem;
    align-items: center; gap: var(--sp-5); padding: 0 var(--sp-5) 0 var(--sp-3);
  }
  .ct-head { min-height: var(--ctl-h-lg); padding-left: var(--sp-5); font-size: var(--fs-xs); color: var(--color-subtext); border-bottom: 1px solid var(--color-border); }
  .ct-row { min-height: var(--ctl-h-lg); }
  .ct-row + .ct-row { border-top: 1px solid var(--row-line); }
  .ct-row:hover { background: var(--row-hover); }
  .ct-row--on, .ct-row--on:hover { background: var(--row-selected); box-shadow: var(--sh-row-bar); }
  .ct-row :global(.btn.ct-name) {
    justify-content: flex-start; gap: var(--sp-3); padding: 0 var(--sp-2); border: 0; background: transparent; box-shadow: none;
    font-size: var(--fs-body-lg); font-weight: 400; color: var(--color-text);
  }
  .ct-row:not(.ct-row--absent) :global(.btn.ct-name) { font-weight: 600; }
  .ct-dot { flex: none; width: 5px; height: 5px; border-radius: 50%; background: var(--color-accent); }
  .ct-row--absent .ct-dot { visibility: hidden; }
  .ct-row :global(.ct-target) { width: 100%; min-width: 0; }
  .ct-n { font-size: var(--fs-xs); color: var(--color-text); font-variant-numeric: tabular-nums; }
  .ct-row--absent .ct-n { color: var(--color-subtext2); }
</style>
