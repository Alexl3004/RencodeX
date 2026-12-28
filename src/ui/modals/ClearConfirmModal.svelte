<script lang="ts">
  // Confirmation de « Vider la liste » / « Vider la session » / « Annuler l'encodage ». Pilotée par `clearConfirm` (une seule instance, montée dans la page).
  // Rien n'est retiré avant le clic sur le bouton rouge ; Échap, la croix et « Annuler » ne changent rien.
  import { Button, Modal } from "#components/base";
  import { clearConfirm, clearConfirmCopy } from "#lib/stores/app/clearConfirm.svelte";
  import { Ban, Trash2 } from "@lucide/svelte";

  const c = $derived(clearConfirm.current);
  const copy = $derived(c ? clearConfirmCopy(c.kind, c.count) : null);

  // Clavier : le focus démarre sur « Annuler » (choix sûr) ; ← → ↑ ↓ passent d'un bouton à l'autre, Début / Fin vont aux extrémités.
  // Entrée / espace activent le bouton focalisé (comportement natif). Tab reste piégé dans la fenêtre par <Modal>.
  let actionsEl = $state<HTMLElement | null>(null);
  function onKeydown(e: KeyboardEvent) {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    const edge = e.key === "Home" ? 0 : e.key === "End" ? -1 : null;
    if (!step && edge === null) return;
    const btns = [...(actionsEl?.querySelectorAll<HTMLButtonElement>("button:not([disabled])") ?? [])];
    if (btns.length === 0) return;
    e.preventDefault();
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    const next = edge !== null ? (edge === 0 ? 0 : btns.length - 1) : (i < 0 ? 0 : (i + step + btns.length) % btns.length);
    btns[next].focus();
  }
</script>

{#if c && copy}
  <Modal title={copy.title} icon={c.kind === "encoding" ? Ban : Trash2} tone="danger" size="sm" dim initialFocus="[data-clear-cancel]" onclose={() => clearConfirm.answer(false)}>
    <p class="msg">{copy.body}</p>
    {#if c.note}<p class="msg msg--note">{c.note}</p>{/if}

    {#snippet footer()}
      <span></span>
      <div class="actions-right" role="toolbar" tabindex="-1" aria-label={copy.title} bind:this={actionsEl} onkeydown={onKeydown}>
        <Button variant="ghost" data-clear-cancel onclick={() => clearConfirm.answer(false)}>{copy.keep}</Button>
        <Button variant="danger" onclick={() => clearConfirm.answer(true)}>{copy.confirm}</Button>
      </div>
    {/snippet}
  </Modal>
{/if}

<style>
  .actions-right { display: flex; align-items: center; gap: var(--sp-3); }
  .msg { margin: 0; font-size: var(--fs-body-lg); line-height: 1.5; color: var(--color-text); }
  .msg--note { margin-top: var(--sp-4); color: var(--color-subtext); }
</style>
