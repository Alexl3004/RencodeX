<script lang="ts">
  // Compte à rebours de l'action de fin de file (veille, veille prolongée, arrêt), piloté par `endAction`.
  // Le focus démarre sur « Annuler » (choix sûr) ; Échap et la croix annulent aussi. Discord peut annuler de son côté :
  // la fenêtre se ferme alors d'elle-même. Un échec de l'action s'affiche dans la même fenêtre.
  import { Button, Modal } from "#components/base";
  import { Power, Clock } from "@lucide/svelte";
  import { endAction } from "#lib/stores/encoding/endAction.svelte";
  import { countdownCopy, endActionLabel } from "#lib/stores/encoding/endActionModel";

  const cd = $derived(endAction.countdown);
  const total = 60;
  const copy = $derived(cd ? countdownCopy(cd.action, endAction.remaining) : null);
  const left = $derived(cd ? Math.min(1, endAction.remaining / total) : 0);
  const failure = $derived(endAction.failure);
</script>

{#if cd && copy}
  <Modal title={copy.title} icon={Clock} tone="warn" size="sm" dim initialFocus="[data-end-cancel]" onclose={() => endAction.cancel()}>
    <p class="msg">{copy.body}</p>
    <div class="track" role="progressbar" aria-label="Temps restant" aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.ceil(endAction.remaining)}>
      <div class="fill" style:transform={`scaleX(${left})`}></div>
    </div>

    {#snippet footer()}
      <span></span>
      <div class="actions">
        <Button variant="ghost" data-end-cancel onclick={() => endAction.cancel()}>Annuler</Button>
        <Button variant={cd.action === "shutdown" ? "danger" : "warn"} onclick={() => endAction.runNow()}>{copy.now}</Button>
      </div>
    {/snippet}
  </Modal>
{:else if failure}
  <Modal title={`${endActionLabel(failure.action)} impossible`} icon={Power} tone="danger" size="sm" onclose={() => endAction.dismissFailure()}>
    <p class="msg">Windows a refusé l'action : {failure.detail}</p>

    {#snippet footer()}
      <span></span>
      <Button variant="secondary" onclick={() => endAction.dismissFailure()}>Fermer</Button>
    {/snippet}
  </Modal>
{/if}

<style>
  .actions { display: flex; align-items: center; gap: var(--sp-3); }
  .msg { margin: 0; font-size: var(--fs-body-lg); line-height: 1.5; color: var(--color-text); }
  /* Temps restant : piste neutre, remplissage d'accent qui se vide (transform seul, composité). */
  .track {
    margin-top: var(--sp-5);
    height: var(--sp-2);
    border-radius: var(--sp-1);
    background: var(--color-track);
    overflow: hidden;
  }
  .fill {
    height: 100%;
    /* Maquette L3-15 : le temps qui reste avant l'action se lit en couleur d'avertissement. */
    background: var(--color-warning);
    transform-origin: left center;
    transition: transform calc(250ms * var(--motion-scale, 1)) linear;
  }
</style>
