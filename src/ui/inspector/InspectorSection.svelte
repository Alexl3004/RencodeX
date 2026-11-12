<!--
  InspectorSection — une section de l'inspecteur en accordéon (direction « Studio », voir #lib/inspector/inspectorSections).
  En-tête de 36 px : chevron, titre, résumé à droite (section repliée). Une seule section est ouverte à la fois : c'est
  le parent qui décide (`expanded`) et qui change l'onglet actif au clic (`onopen`). Ouverte, la section prend toute la
  hauteur restante et seul son contenu défile ; les en-têtes des sections suivantes restent visibles en bas.
  Accessibilité : motif « accordéon » (bouton aria-expanded + aria-controls, région nommée par l'en-tête).
-->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { ChevronDown, ChevronRight } from "@lucide/svelte";
  import { Button } from "#components/base";

  type Props = {
    id: string;
    label: string;
    summary?: string;
    expanded: boolean;
    disabled?: boolean;
    /** Infobulle de l'en-tête grisé (pourquoi la section est indisponible). */
    disabledTitle?: string;
    onopen: () => void;
    children?: Snippet;
  };
  let { id, label, summary = "", expanded, disabled = false, disabledTitle, onopen, children }: Props = $props();

  const headId = $derived(`insp-sec-head-${id}`);
  const regionId = $derived(`insp-sec-${id}`);
</script>

<section class="sec" class:sec--open={expanded} data-section={id}>
  <Button
    variant="ghost"
    class="sec-head"
    id={headId}
    aria-expanded={expanded}
    aria-controls={regionId}
    {disabled}
    title={disabled ? disabledTitle : undefined}
    onclick={() => { if (!expanded) onopen(); }}
  >
    <span class="sec-chevron" aria-hidden="true">{#if expanded}<ChevronDown class="ico" />{:else}<ChevronRight class="ico" />{/if}</span>
    <span class="sec-label">{label}</span>
    {#if summary && !expanded}<span class="sec-summary" title={summary}>{summary}</span>{/if}
  </Button>
  {#if expanded}
    <div class="sec-body" id={regionId} role="region" aria-labelledby={headId}>
      {@render children?.()}
    </div>
  {/if}
</section>

<style>
  .sec { display: flex; flex-direction: column; flex: 0 0 auto; min-height: 0; border-bottom: 1px solid var(--color-border); }
  .sec--open { flex: 1 1 0; }
  .sec :global(.btn.sec-head) {
    flex: none; display: flex; align-items: center; justify-content: flex-start; gap: var(--sp-3);
    width: 100%; height: 36px; min-height: 0; padding: 0 var(--sp-5) 0 var(--sp-3);
    border: 0; border-radius: 0; background-color: transparent;
    font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); text-align: left;
  }
  .sec--open :global(.btn.sec-head) { border-bottom: 1px solid var(--row-line); }
  .sec-chevron { display: inline-flex; flex: none; color: var(--color-subtext2); }
  .sec-label { flex: none; white-space: nowrap; }
  .sec-summary {
    flex: 1 1 0; min-width: 0; text-align: right;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--fs-xs); font-weight: 400; color: var(--color-subtext); font-variant-numeric: tabular-nums;
  }
  .sec-body { flex: 1 1 0; min-height: 0; overflow: auto; }
</style>
