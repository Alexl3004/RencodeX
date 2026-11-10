<!-- PresetWizard.svelte — coque de l'assistant de création : barre de progression + pied « Précédent / Suivant / Créer ».
     Présentationnelle : l'état et les règles vivent dans presetWizardModel.ts, le contenu des étapes (les groupes de
     l'éditeur) est fourni par PresetsTab via `body`. Aucun bouton « Annuler » : fermer la fenêtre abandonne (garde dans PresetsTab). -->
<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { Button } from "#components/base";
  import { Check, ChevronLeft, ChevronRight, Plus } from "@lucide/svelte";
  import {
    WIZARD_STEPS, WIZARD_LAST, canGoPrev, canGoNext, canCreate, createBlockedReason, isLastStep,
    type WizardContext, type WizardState,
  } from "#lib/stores/app/presetWizardModel";

  interface Props {
    wizard: WizardState;
    ctx: WizardContext;
    onprev: () => void;
    onnext: () => void;
    /** Clic sur une étape déjà visitée de la barre de progression. */
    ongoto: (index: number) => void;
    oncreate: () => void;
    /** Contenu de l'étape `index`. */
    body: Snippet<[number]>;
  }
  let { wizard, ctx, onprev, onnext, ongoto, oncreate, body }: Props = $props();

  let panel = $state<HTMLDivElement | null>(null);
  let shown = -1; // -1 : premier rendu (pas de vol de focus)
  // Changement d'étape : le focus passe au panneau (lecteurs d'écran : « Étape n sur 6 »), jamais au premier rendu.
  $effect(() => {
    const s = wizard.step;
    const first = shown === -1;
    if (s === shown) return;
    shown = s;
    if (first) return;
    void tick().then(() => panel?.focus({ preventScroll: true }));
  });

  let last = $derived(isLastStep(wizard));
  let blocked = $derived(createBlockedReason(wizard, ctx));
  let step = $derived(WIZARD_STEPS[wizard.step]);
</script>

<div class="wiz">
  <nav class="wiz-head" aria-label="Progression de la création">
    <span class="wiz-count">Étape {wizard.step + 1}/{WIZARD_LAST + 1}</span>
    <ol class="wiz-steps">
      {#each WIZARD_STEPS as s, i (s.id)}
        {@const current = i === wizard.step}
        {@const done = wizard.visited[i] && !current}
        <li class="wiz-li" class:wiz-li--current={current} class:wiz-li--done={done}>
          <Button
            variant="ghost"
            size="sm"
            class="wiz-step"
            aria-current={current ? "step" : undefined}
            disabled={!wizard.visited[i]}
            title={wizard.visited[i] ? s.title : `${s.title} — pas encore visitée`}
            onclick={() => ongoto(i)}
          >
            <span class="wiz-dot" aria-hidden="true">
              {#if done}<Check class="ico" />{:else}{i + 1}{/if}
            </span>
            <span class="wiz-label">{s.label}</span>
            {#if done}<span class="sr-only">(visitée)</span>{/if}
          </Button>
        </li>
      {/each}
    </ol>
  </nav>

  <div class="wiz-panel" bind:this={panel} tabindex="-1" role="group" aria-label="Étape {wizard.step + 1} sur {WIZARD_LAST + 1} : {step.title}">
    {@render body(wizard.step)}
  </div>

  <div class="wiz-actions">
    <Button variant="secondary" disabled={!canGoPrev(wizard)} onclick={onprev}>
      <ChevronLeft class="ico" /> Précédent
    </Button>
    <div class="spacer"></div>
    {#if last}
      <Button variant="primary" disabled={!canCreate(wizard, ctx)} title={blocked ?? undefined} onclick={oncreate}>
        <Plus class="ico" /> Créer le préréglage
      </Button>
    {:else}
      <Button variant="primary" disabled={!canGoNext(wizard, ctx)} onclick={onnext}>
        Suivant <ChevronRight class="ico" />
      </Button>
    {/if}
  </div>
</div>

<style>
  .wiz { display: flex; flex-direction: column; gap: var(--win-gap, 24px); }
  .wiz-head { display: flex; align-items: center; gap: var(--sp-5, 10px); min-width: 0; }
  .wiz-count { flex: none; font-size: var(--fs-xs); font-weight: 600; color: var(--color-subtext); white-space: nowrap; }
  .wiz-steps { display: flex; flex: 1 1 0; min-width: 0; gap: 4px; margin: 0; padding: 0; list-style: none; }
  .wiz-li { flex: 1 1 0; min-width: 0; }
  .wiz-li :global(.wiz-step) {
    display: flex; align-items: center; gap: 6px; width: 100%; min-width: 0; padding: 4px 6px;
    background: transparent; border: none; border-bottom: 2px solid var(--color-border2); border-radius: 0;
    font-family: inherit; font-size: var(--fs-xs); color: var(--color-subtext2); text-align: left;
  }
  .wiz-li :global(.wiz-step:disabled) { cursor: default; opacity: 0.7; }
  .wiz-li :global(.wiz-step:not(:disabled):hover) { color: var(--color-text); }
  .wiz-li--done :global(.wiz-step) { color: var(--color-subtext); border-bottom-color: var(--color-success); }
  .wiz-li--current :global(.wiz-step) { color: var(--color-text); font-weight: 600; border-bottom-color: var(--color-accent); opacity: 1; }
  .wiz-dot {
    display: inline-flex; flex: none; align-items: center; justify-content: center; width: 18px; height: 18px;
    border: 1px solid var(--color-border2); border-radius: 50%; font-size: 10px; line-height: 1;
  }
  .wiz-li--done .wiz-dot { color: var(--color-success); border-color: var(--color-success); }
  .wiz-li--current .wiz-dot { color: var(--color-text); border-color: var(--color-accent); background: var(--color-muted); }
  .wiz-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* Fenêtre étroite : seule l'étape courante garde son libellé (les pastilles numérotées restent cliquables). */
  @media (max-width: 760px) {
    .wiz-li:not(.wiz-li--current) .wiz-label { display: none; }
    .wiz-li--current { flex: 3 1 0; }
  }
  .wiz-panel { display: flex; flex-direction: column; gap: var(--win-gap, 24px); outline: none; }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  /* Toujours visible en bas de la zone qui défile (fenêtre 960×600 : une étape peut dépasser la hauteur). */
  .wiz-actions {
    position: sticky; bottom: 0; z-index: 2; display: flex; align-items: center; flex-wrap: wrap; gap: 8px;
    padding: 8px 0; background: var(--color-surface); border-top: 1px solid var(--color-border);
  }
  .wiz-actions .spacer { flex: 1; }
</style>
