<script lang="ts">
  import { MEDIA_KIND_LABELS, MEDIA_KINDS } from "$lib/stores/encoding/defaultAudio";
  import { CircleCheck } from "@lucide/svelte";
  import type { KindState } from "./kindState.svelte";

  type Props = {
    state: KindState;
    isBatchMode: boolean;
    onclose: () => void;
  };

  let { state: ks, isBatchMode, onclose }: Props = $props();
  // Alias courts pour garder le markup lisible
  let kindEligible = $derived(ks.kindEligible);
  let allAutoKind = $derived(ks.allAutoKind);
  let sharedForcedKind = $derived(ks.sharedForcedKind);
  let autoKindText = $derived(ks.autoKindText);
  let allAutoAnim = $derived(ks.allAutoAnim);
  let sharedForcedAnim = $derived(ks.sharedForcedAnim);
  let autoAnimText = $derived(ks.autoAnimText);
  const chooseKind = (k: Parameters<KindState["chooseKind"]>[0]) => ks.chooseKind(k, onclose);
  const chooseAnimation = (v: boolean | null) => ks.chooseAnimation(v, onclose);
</script>

{#if isBatchMode}
  <div class="ctx-batch-notice">
    <span>⚠ S'appliquera aux {kindEligible.length} fichiers sélectionnés</span>
  </div>
{/if}

<!-- Détection automatique : retire la correction manuelle -->
<button
  type="button"
  class="ctx-preset-row {allAutoKind ? 'ctx-preset-row--on' : ''}"
  role="menuitemradio"
  aria-checked={allAutoKind}
  tabindex="-1"
  title="Laisse l'application deviner le type d'après les pistes, le nom et la durée"
  onclick={() => chooseKind(null)}
>
  <span class="ctx-preset-check" aria-hidden="true">
    {#if allAutoKind}<CircleCheck class="w-3 h-3" />{/if}
  </span>
  <span class="ctx-preset-name">Détection automatique</span>
  <span class="ctx-preset-meta">{autoKindText}</span>
</button>

{#each MEDIA_KINDS as k (k)}
  <button
    type="button"
    class="ctx-preset-row {sharedForcedKind === k ? 'ctx-preset-row--on' : ''}"
    role="menuitemradio"
    aria-checked={sharedForcedKind === k}
    tabindex="-1"
    onclick={() => chooseKind(k)}
  >
    <span class="ctx-preset-check" aria-hidden="true">
      {#if sharedForcedKind === k}<CircleCheck class="w-3 h-3" />{/if}
    </span>
    <span class="ctx-preset-name">{MEDIA_KIND_LABELS[k]}</span>
  </button>
{/each}

<!-- Animation (hors animé japonais) : choisit le profil « film / série d'animation » -->
<div class="ctx-sep"></div>
<span class="ctx-lang-label" title="Animation occidentale ou autre : sert au profil de préréglage, pas au nommage">
  Animation (hors animé)
</span>

<button
  type="button"
  class="ctx-preset-row {allAutoAnim ? 'ctx-preset-row--on' : ''}"
  role="menuitemradio"
  aria-checked={allAutoAnim}
  tabindex="-1"
  title="Détecte l'animation d'après le nom du fichier et ses dossiers"
  onclick={() => chooseAnimation(null)}
>
  <span class="ctx-preset-check" aria-hidden="true">
    {#if allAutoAnim}<CircleCheck class="w-3 h-3" />{/if}
  </span>
  <span class="ctx-preset-name">Détection automatique</span>
  <span class="ctx-preset-meta">{autoAnimText}</span>
</button>
<div class="ctx-preset-pair">
  {#each [true, false] as v (v)}
    <button
      type="button"
      class="ctx-preset-row {sharedForcedAnim === v ? 'ctx-preset-row--on' : ''}"
      role="menuitemradio"
      aria-checked={sharedForcedAnim === v}
      tabindex="-1"
      onclick={() => chooseAnimation(v)}
    >
      <span class="ctx-preset-check" aria-hidden="true">
        {#if sharedForcedAnim === v}<CircleCheck class="w-3 h-3" />{/if}
      </span>
      <span class="ctx-preset-name">{v ? "Animation" : "Prise de vue réelle"}</span>
    </button>
  {/each}
</div>
