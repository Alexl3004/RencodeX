<script lang="ts">
  // Confirmation avant une détection TMDB lancée depuis l'inspecteur. Pilotée par `detectConfirm` (une seule instance,
  // montée dans la page). Rien n'est envoyé avant le clic sur le bouton principal ; Échap, la croix et « Annuler » ne
  // lancent rien.
  import { Button, Modal } from "#components/base";
  import { detectConfirm, detectConfirmCopy } from "#lib/stores/app/detectConfirm.svelte";
  import { RefreshCw } from "@lucide/svelte";

  const c = $derived(detectConfirm.current);
  const copy = $derived(c ? detectConfirmCopy(c.kind, c.count) : null);
  let dontAsk = $state(false);
  $effect(() => { if (c) dontAsk = false; });
</script>

{#if c && copy}
  <Modal title={copy.title} icon={RefreshCw} size="sm" dim initialFocus="[data-detect-confirm]" onclose={() => detectConfirm.answer(false)}>
    <p class="msg">{copy.body}</p>
    <label class="chk"><input type="checkbox" bind:checked={dontAsk} />Ne plus demander (réactivable dans Paramètres › Détection)</label>

    {#snippet footer()}
      <span></span>
      <div class="actions">
        <Button variant="ghost" onclick={() => detectConfirm.answer(false)}>Annuler</Button>
        <Button variant="primary" data-detect-confirm onclick={() => detectConfirm.answer(true, dontAsk)}>{copy.confirm}</Button>
      </div>
    {/snippet}
  </Modal>
{/if}

<style>
  .actions { display: flex; align-items: center; gap: var(--sp-3); }
  .msg { margin: 0; font-size: var(--fs-body-lg); line-height: 1.5; color: var(--color-text); }
  .chk { display: flex; align-items: center; gap: var(--sp-4); margin-top: var(--sp-5); font-size: var(--fs-body); color: var(--color-subtext); }
</style>
