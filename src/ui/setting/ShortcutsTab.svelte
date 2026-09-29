<!-- ShortcutsTab.svelte — édition des raccourcis. Lit/écrit directement le store. -->
<script lang="ts">
  import { RotateCcw, Pencil, Check, X } from "@lucide/svelte";
  import {
    shortcutsStore,
    bindingLabel,
    type ShortcutId,
    type Binding,
  } from "$lib/stores/shortcuts.store.svelte";
  import KeyCapture from "$components/KeyCapture.svelte";

  const groups = $derived(
    [...new Set(shortcutsStore.shortcuts.map((s) => s.group))].map((g) => ({
      label: g,
      shortcuts: shortcutsStore.shortcuts.filter((s) => s.group === g),
    })),
  );

  let editingId = $state<ShortcutId | null>(null);
  let pendingBind = $state<Binding | null>(null);
  const conflictWith = $derived(
    pendingBind && editingId ? (shortcutsStore.conflict(pendingBind, editingId) ?? null) : null,
  );

  function startEdit(id: ShortcutId) {
    editingId = id;
    pendingBind = null;
  }
  function cancelEdit() {
    editingId = null;
    pendingBind = null;
  }
  function confirmEdit() {
    if (!editingId || !pendingBind || conflictWith) return;
    shortcutsStore.set(editingId, pendingBind);
    cancelEdit();
  }
</script>

<section class="content-section">
  <header class="section-header">
    <div>
      <h2 class="section-title">Raccourcis clavier</h2>
      <p class="section-desc">
        Personnalisez les raccourcis. Les modifications sont appliquées
        immédiatement et enregistrées localement.
      </p>
    </div>
    <button
      type="button"
      class="btn font-mono text-[11px] gap-1.5 shrink-0"
      onclick={() => shortcutsStore.reset()}
    >
      <RotateCcw class="w-3.5 h-3.5 shrink-0" />
      RÉINITIALISER TOUT
    </button>
  </header>

  {#each groups as group (group.label)}
    <div>
      <span class="field-label">{group.label}</span>
      <div class="rows">
        {#each group.shortcuts as s (s.id)}
          <div class="row" class:row--editing={editingId === s.id}>
            <span class="row-desc">{s.description}</span>

            {#if editingId === s.id}
              {#if conflictWith}
                <span class="conflict">⚠ Conflit : {conflictWith.description}</span>
              {/if}
              <KeyCapture bind:value={pendingBind} />
              <button type="button" class="icon-btn-inline" onclick={confirmEdit}
                disabled={!pendingBind || !!conflictWith} title="Confirmer" aria-label="Confirmer">
                <Check class="w-3.5 h-3.5" />
              </button>
              <button type="button" class="icon-btn-inline" onclick={cancelEdit}
                title="Annuler" aria-label="Annuler">
                <X class="w-3.5 h-3.5" />
              </button>
            {:else}
              <span class="keys-wrap">
                {#each bindingLabel(s.binding) as key, i}
                  {#if i > 0}<span class="plus">+</span>{/if}
                  <kbd class="key">{key}</kbd>
                {/each}
              </span>
              <button type="button" class="icon-btn-inline" onclick={() => startEdit(s.id)}
                title="Modifier" aria-label="Modifier">
                <Pencil class="w-3.5 h-3.5" />
              </button>
              <button type="button" class="icon-btn-inline" onclick={() => shortcutsStore.reset(s.id)}
                title="Réinitialiser ce raccourci" aria-label="Réinitialiser ce raccourci">
                <RotateCcw class="w-3.5 h-3.5" />
              </button>
            {/if}
          </div>
        {/each}
      </div>
    </div>
  {/each}
</section>

<style>
  /* Repris de InterfaceTab.svelte pour rester cohérent */
  .content-section {
    padding: 28px 32px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }
  .section-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 4px;
    padding-bottom: 20px;
    border-bottom: 1px solid var(--color-border);
  }
  .section-title {
    font-size: 16px;
    font-weight: 600;
    color: var(--color-text);
    letter-spacing: -0.02em;
    margin: 0 0 6px;
  }
  .section-desc {
    font-size: 12px;
    color: var(--color-subtext);
    line-height: 1.6;
    max-width: 380px;
    margin: 0;
  }
  .field-label {
    display: block;
    font-family: var(--font-mono), monospace;
    font-size: 10px;
    color: var(--color-subtext);
    margin-bottom: 4px;
  }
  .icon-btn-inline {
    color: var(--color-subtext);
    background: transparent;
    border: none;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 4px;
    transition: color 0.1s;
  }
  .icon-btn-inline:hover:not(:disabled) {
    color: var(--color-text);
  }
  .icon-btn-inline:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  /* Liste de raccourcis : carte bordée, lignes séparées */
  .rows {
    margin-top: 6px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    overflow: hidden;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 12px;
    min-height: 40px;
    transition: background 0.12s;
  }
  .row + .row {
    border-top: 1px solid var(--color-border);
  }
  .row:hover {
    background: color-mix(in srgb, var(--color-muted) 25%, transparent);
  }
  .row--editing {
    background: color-mix(in srgb, var(--color-accent) 8%, transparent);
  }
  .row-desc {
    flex: 1;
    min-width: 0;
    font-size: 12px;
    color: var(--color-text);
  }
  .keys-wrap {
    display: flex;
    align-items: center;
    gap: 3px;
    flex-shrink: 0;
    margin-right: 4px;
  }
  .plus {
    font-size: 10px;
    color: var(--color-subtext2);
    margin: 0 1px;
  }
  .key {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 26px;
    height: 22px;
    padding: 0 6px;
    font-family: var(--font-mono), monospace;
    font-size: 10px;
    font-weight: 500;
    color: var(--color-text);
    background: var(--color-panel2);
    border: 1px solid var(--color-border2);
    border-bottom-width: 2px;
    border-radius: var(--radius-xs);
    white-space: nowrap;
  }
  .conflict {
    font-family: var(--font-mono), monospace;
    font-size: 10px;
    color: var(--color-warning);
    white-space: nowrap;
  }
</style>