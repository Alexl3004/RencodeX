<!-- AudioCodecTable.svelte — « Règles par codec source » : tableau dense, une ligne par codec (Codec | Action | Cible | Débit).
     Aucune logique de règle ici : les changements remontent par onaction / ontarget (AudioTab → encoder.setAudioCodecRule). -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { Segmented } from "#components/base";
  import type { AudioCodec, AudioCodecRules, ContainerFormat } from "#lib/stores/types";
  import { getRule, rowView, targetOptions, type CodecSrc, type RuleAction } from "#lib/stores/encoding/audioCodecTable";

  interface Props {
    sources: readonly CodecSrc[];
    /** Ids présents dans les fichiers (mis en avant par un point). */
    present?: ReadonlySet<string>;
    rules: AudioCodecRules;
    container: ContainerFormat;
    /** Débit hérité du groupe « Débit de réencodage » (kbps). */
    bitrate: number;
    onaction: (srcId: string, action: RuleAction) => void;
    ontarget: (srcId: string, target: AudioCodec) => void;
    /** Ligne de pied pleine largeur (bascule « autres codecs »). */
    foot?: Snippet;
  }

  let { sources, present = new Set(), rules, container, bitrate, onaction, ontarget, foot }: Props = $props();

  const ACTIONS = [
    { id: "copy", label: "Copier" },
    { id: "reencode", label: "Réencoder" },
  ] as const;

  let targets = $derived(targetOptions(container));
</script>

<div class="act-wrap">
  <table class="act" aria-label="Règles par codec source">
    <thead>
      <tr>
        <th scope="col">Codec</th>
        <th scope="col">Action</th>
        <th scope="col">Cible</th>
        <th scope="col" class="r">Débit</th>
      </tr>
    </thead>
    <tbody>
      {#each sources as src (src.id)}
        {@const v = rowView(getRule(rules, src.id), container, bitrate)}
        <tr data-codec={src.id}>
          <th scope="row" class="codec">
            {#if present.has(src.id)}<span class="dot" title="Présent dans vos fichiers" aria-label="Présent dans vos fichiers"></span>{/if}{src.label}
          </th>
          <td>
            <Segmented compact options={ACTIONS} value={getRule(rules, src.id).action} onchange={(a) => onaction(src.id, a)} label="Action pour {src.label}" />
          </td>
          <td class:off={v.targetDisabled}>
            <Segmented compact options={targets} value={v.target} onchange={(t) => ontarget(src.id, t)} label="Codec cible pour {src.label}" disabled={v.targetDisabled} />
          </td>
          <td class="r" class:muted={v.bitrate === null} title={v.bitrate === null ? "Piste copiée : pas de débit" : "Hérité du réglage « Débit de réencodage »"}>
            {v.bitrate === null ? "—" : `${v.bitrate} k`}
          </td>
        </tr>
      {/each}
      {#if foot}
        <tr class="foot"><td colspan="4">{@render foot()}</td></tr>
      {/if}
    </tbody>
  </table>
</div>

<style>
  .act-wrap { overflow-x: auto; }
  .act { width: 100%; border-collapse: collapse; font-size: var(--fs-xs); font-variant-numeric: tabular-nums; }
  .act thead tr { border-bottom: 1px solid var(--color-border); }
  .act th { height: 26px; padding: 0 var(--sp-5); font-weight: 500; text-align: left; white-space: nowrap; color: var(--color-subtext); }
  .act td, .act tbody th { height: 28px; padding: 0 var(--sp-5); white-space: nowrap; }
  .act tbody tr + tr { border-top: 1px solid var(--color-border); }
  .act tbody tr:not(.foot):hover { background: var(--color-layer-1); }
  .act .r { text-align: right; }
  .act .codec { font-size: var(--fs-sm); font-weight: 400; color: var(--color-text); }
  .act .muted { color: var(--color-subtext2); }
  .act td.off { opacity: .5; }
  .act .foot td { height: 28px; padding: 0 var(--sp-5); }
  .dot { display: inline-block; width: 5px; height: 5px; margin-right: var(--sp-3); border-radius: 50%; background: var(--color-accent); vertical-align: middle; }
</style>
