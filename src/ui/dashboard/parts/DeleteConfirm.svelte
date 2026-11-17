<!--
  DeleteConfirm.svelte — confirmation de suppression dans l'historique (sessions ou fichiers). Même grammaire que
  ClearConfirmModal : rien n'est supprimé avant le clic sur le bouton rouge ; Échap, la croix et « Annuler » ne changent rien.
  Le message dit ce qui part (nombre, période), que c'est définitif, et ce qui reste ; `items` en montre les premiers noms.
-->
<script lang="ts">
  import { Button, Modal } from "#components/base";
  import { Trash2 } from "@lucide/svelte";
  import type { DeleteCopy } from "#lib/stores/app/historyDelete";

  let { copy, items = [], busy = false, error = null, onconfirm, oncancel }: {
    copy: DeleteCopy;
    /** Libellés des lignes choisies (noms de fichiers, dates de sessions) : les premiers sont listés. */
    items?: string[];
    busy?: boolean;
    error?: string | null;
    onconfirm: () => void;
    oncancel: () => void;
  } = $props();

  const MAX = 5;
  const shown = $derived(items.slice(0, MAX));
  const more = $derived(Math.max(0, items.length - MAX));
</script>

<Modal title={copy.title} icon={Trash2} tone="danger" size="sm" dim {busy} initialFocus="[data-del-cancel]" onclose={oncancel}>
  <p class="msg">{copy.body}</p>
  {#if shown.length}
    <ul class="items">
      {#each shown as it, i (it + i)}<li title={it}>{it}</li>{/each}
      {#if more}<li class="more">et {more} autre{more > 1 ? "s" : ""}</li>{/if}
    </ul>
  {/if}
  <p class="keep">{copy.keep}</p>
  {#if error}<p class="err" role="alert">{error}</p>{/if}

  {#snippet footer()}
    <span></span>
    <div class="actions">
      <Button variant="secondary" data-del-cancel disabled={busy} onclick={oncancel}>Annuler</Button>
      <Button variant="danger" {busy} onclick={onconfirm}>{copy.confirm}</Button>
    </div>
  {/snippet}
</Modal>

<style>
  .actions { display: flex; align-items: center; gap: var(--sp-3); }
  .msg { margin: 0; font-size: var(--fs-sm); line-height: 1.5; color: var(--color-text); }
  .items {
    list-style: none; margin: var(--sp-4) 0 0; padding: var(--sp-2) 0; border-top: 1px solid var(--color-border); border-bottom: 1px solid var(--color-border);
    font-size: var(--fs-xs); color: var(--color-subtext);
  }
  .items li { padding: var(--sp-1) 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .items .more { color: var(--color-subtext2); }
  .keep { margin: var(--sp-4) 0 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext2); }
  .err { margin: var(--sp-4) 0 0; font-size: var(--fs-xs); color: var(--color-danger); }
</style>
