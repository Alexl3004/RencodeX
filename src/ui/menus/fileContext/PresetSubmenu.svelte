<script lang="ts">
  import { presetSummary } from "$lib/stores/encoding/filePreset";
  import { presetIconByKey } from "$lib/stores/encoding/presetIcons";
  import { CircleCheck } from "@lucide/svelte";
  import type { PresetState } from "./presetState.svelte";

  type Props = {
    state: PresetState;
    isBatchMode: boolean;
    onclose: () => void;
  };

  let { state: ps, isBatchMode, onclose }: Props = $props();
  // Alias courts pour garder le markup lisible
  let presetEligible = $derived(ps.presetEligible);
  let sharedPresetId = $derived(ps.sharedPresetId);
  let globalPresetLabel = $derived(ps.globalPresetLabel);
  let encodePresets = $derived(ps.encodePresets);
  const choosePreset = (id: string | null) => ps.choose(id, onclose);
</script>

      {#if isBatchMode}
  <div class="ctx-batch-notice">
    <span>⚠ S'appliquera aux {presetEligible.length} fichiers sélectionnés</span>
  </div>
{/if}

<!-- Réglages globaux : retire le préréglage propre au fichier -->
<button
  type="button"
  class="ctx-preset-row {sharedPresetId === null ? 'ctx-preset-row--on' : ''}"
  role="menuitemradio"
  aria-checked={sharedPresetId === null}
  tabindex="-1"
  onclick={() => choosePreset(null)}
>
  <span class="ctx-preset-check" aria-hidden="true">
    {#if sharedPresetId === null}<CircleCheck class="w-3 h-3" />{/if}
  </span>
  <span class="ctx-preset-icon" aria-hidden="true"></span>
  <span class="ctx-preset-name">Réglages globaux</span>
  <span class="ctx-preset-meta">{globalPresetLabel}</span>
</button>

{#each encodePresets as p (p.id)}
  <button
    type="button"
    class="ctx-preset-row {sharedPresetId === p.id ? 'ctx-preset-row--on' : ''}"
    role="menuitemradio"
    aria-checked={sharedPresetId === p.id}
    tabindex="-1"
    title={p.description ?? ""}
    onclick={() => choosePreset(p.id)}
  >
    <span class="ctx-preset-check" aria-hidden="true">
      {#if sharedPresetId === p.id}<CircleCheck class="w-3 h-3" />{/if}
    </span>
    <span class="ctx-preset-icon" aria-hidden="true">
      {#if presetIconByKey(p.icon)}
        {@const PIcon = presetIconByKey(p.icon)!.component}
        <PIcon class="w-3 h-3" />
      {/if}
    </span>
    <span class="ctx-preset-name">{p.label}</span>
    <span class="ctx-preset-meta">{presetSummary(p)}</span>
  </button>
{/each}

