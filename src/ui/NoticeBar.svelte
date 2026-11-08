<!--
  NoticeBar — retour d'action transitoire, posé au-dessus de la barre d'état (voir #lib/stores/app/notice).
  La région `status` reste toujours dans le DOM : les lecteurs d'écran annoncent le texte quand il apparaît.
  Hauteur nulle quand il n'y a rien à dire (pas de décalage de la mise en page).
-->
<script lang="ts">
  import { X } from "@lucide/svelte";
  import { Button } from "#components/base";
  import { notice } from "#lib/stores/app/notice.svelte";

  let n = $derived(notice.current);
</script>

<div class="notice-region" role="status" aria-live="polite">
  {#if n}
    <div class="notice">
      <span class="notice-text">{n.text}</span>
      {#if n.action}
        <Button size="sm" variant="secondary" onclick={() => notice.runAction()}>{n.action.label}</Button>
      {/if}
      <Button variant="ghost" size="sm" aria-label="Fermer le message" title="Fermer" onclick={() => notice.dismiss()}>
        <X class="ico-sm" aria-hidden="true" />
      </Button>
    </div>
  {/if}
</div>

<style>
  .notice-region { flex-shrink: 0; }
  .notice {
    display: flex;
    align-items: center;
    gap: var(--sp-3);
    box-sizing: border-box;
    padding: var(--sp-2) var(--sp-4);
    border-top: 1px solid var(--color-border);
    background: var(--color-layer-1);
    font-size: var(--fs-sm);
    color: var(--color-text);
  }
  .notice-text { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
