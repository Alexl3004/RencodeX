<!-- LibraryWizard.svelte — coque de l'assistant de configuration de la bibliothèque : barre de progression, question de l'étape
     (titre + une phrase d'aide) et pied « Précédent / Suivant / Terminer ».
     Présentationnelle : l'état et les règles vivent dans libraryWizardModel.ts, le contenu des étapes est fourni par
     LibraryTab via `body`. Même habillage que l'assistant de création de préréglage (PresetWizard). -->
<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { Button } from "#components/base";
  import { Check, ChevronLeft, ChevronRight } from "@lucide/svelte";
  import type { LibrarySortConfig } from "#lib/stores/types";
  import {
    LIBRARY_STEPS, LIBRARY_LAST, canGoPrev, canGoNext, canFinish, finishBlockedReason, finishLabel, isLastStep, stepProblem,
    type LibraryWizardState,
  } from "#lib/stores/app/libraryWizardModel";

  interface Props {
    wizard: LibraryWizardState;
    /** Brouillon en cours : sert aux règles de validité (« Suivant » grisé, message sous la question). */
    draft: LibrarySortConfig;
    onprev: () => void;
    onnext: () => void;
    /** Clic sur une étape déjà visitée de la barre de progression. */
    ongoto: (index: number) => void;
    onfinish: () => void;
    /** Présent seulement quand on peut revenir au résumé sans rien enregistrer. */
    oncancel?: () => void;
    /** Contenu de l'étape `index`. */
    body: Snippet<[number]>;
  }
  let { wizard, draft, onprev, onnext, ongoto, onfinish, oncancel, body }: Props = $props();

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
  let step = $derived(LIBRARY_STEPS[wizard.step]);
  let problem = $derived(stepProblem(wizard.step, draft));
  let finishBlocked = $derived(finishBlockedReason(wizard, draft));
</script>

<div class="wiz">
  <nav class="wiz-head" aria-label="Progression de la configuration">
    <span class="wiz-count">Étape {wizard.step + 1}/{LIBRARY_LAST + 1}</span>
    <ol class="wiz-steps">
      {#each LIBRARY_STEPS as s, i (s.id)}
        {@const current = i === wizard.step}
        {@const done = wizard.visited[i] && !current}
        <li class="wiz-li" class:wiz-li--current={current} class:wiz-li--done={done}>
          <Button
            variant="ghost"
            size="sm"
            class="wiz-step"
            aria-current={current ? "step" : undefined}
            disabled={!wizard.visited[i]}
            title={wizard.visited[i] ? s.title : `${s.title} — pas encore vue`}
            onclick={() => ongoto(i)}
          >
            <span class="wiz-dot" aria-hidden="true">
              {#if done}<Check class="ico" />{:else}{i + 1}{/if}
            </span>
            <span class="wiz-label">{s.label}</span>
            {#if done}<span class="sr-only">(vue)</span>{/if}
          </Button>
        </li>
      {/each}
    </ol>
  </nav>

  <div class="wiz-panel" bind:this={panel} tabindex="-1" role="group" aria-label="Étape {wizard.step + 1} sur {LIBRARY_LAST + 1} : {step.title}">
    <header class="wiz-q">
      <h3 class="wiz-title">{step.title}</h3>
      <p class="wiz-help">{step.help}</p>
    </header>
    {@render body(wizard.step)}
  </div>

  <div class="wiz-actions">
    <Button variant="secondary" disabled={!canGoPrev(wizard)} onclick={onprev}>
      <ChevronLeft class="ico" /> Précédent
    </Button>
    {#if oncancel}
      <Button variant="ghost" onclick={oncancel}>Annuler</Button>
    {/if}
    <div class="spacer"></div>
    {#if !last && problem}<span class="wiz-hint" role="status">{problem}</span>{/if}
    {#if last}
      <Button variant="primary" disabled={!canFinish(wizard, draft)} title={finishBlocked ?? undefined} onclick={onfinish}>
        <Check class="ico" /> {finishLabel(wizard)}
      </Button>
    {:else}
      <Button variant="primary" disabled={!canGoNext(wizard, draft)} onclick={onnext}>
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
  .wiz-q { padding: 0 var(--sp-1); }
  .wiz-title { margin: 0; font-size: var(--fs-lg, 1.05rem); font-weight: 600; color: var(--color-text); }
  .wiz-help { margin: 4px 0 0; font-size: var(--fs-sm, var(--fs-xs)); line-height: 1.5; color: var(--color-subtext); }
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

  /* Toujours visible en bas de la zone qui défile (une étape peut dépasser la hauteur de la fenêtre). */
  .wiz-actions {
    position: sticky; bottom: 0; z-index: 2; display: flex; align-items: center; flex-wrap: wrap; gap: 8px;
    padding: 8px 0; background: var(--color-surface); border-top: 1px solid var(--color-border);
  }
  .wiz-actions .spacer { flex: 1; }
  .wiz-hint { font-size: var(--fs-xs); color: var(--color-subtext); }
</style>
