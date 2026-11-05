<script lang="ts">
  // Confirmation de « Vider la liste » / « Vider la session ». Pilotée par `clearConfirm` (une seule instance, montée dans la page).
  // Rien n'est retiré avant le clic sur le bouton rouge ; Échap, la croix et « Annuler » ne changent rien.
  import { Button, Modal } from "#components/base";
  import { clearConfirm, clearConfirmCopy } from "#lib/stores/app/clearConfirm.svelte";
  import { Trash2 } from "@lucide/svelte";

  const c = $derived(clearConfirm.current);
  const copy = $derived(c ? clearConfirmCopy(c.kind, c.count) : null);
</script>

{#if c && copy}
  <Modal title={copy.title} icon={Trash2} tone="danger" size="sm" dim onclose={() => clearConfirm.answer(false)}>
    <p class="msg">{copy.body}</p>

    {#snippet footer()}
      <span></span>
      <div class="actions-right">
        <Button variant="secondary" onclick={() => clearConfirm.answer(false)}>Annuler</Button>
        <Button variant="danger" onclick={() => clearConfirm.answer(true)}>{copy.confirm}</Button>
      </div>
    {/snippet}
  </Modal>
{/if}

<style>
  .actions-right { display: flex; align-items: center; gap: 6px; }
  .msg { margin: 0; font-size: var(--fs-sm); line-height: 1.5; color: var(--color-text); }
</style>
