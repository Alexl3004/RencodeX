<script lang="ts">
  // Confirmation d'un export / import de configuration : liste les sections avec leur résumé, chacune activable ou
  // désactivable (case à cocher), puis les garanties. Rien n'est lu ni écrit avant le clic sur le bouton principal.
  // Pilotée par `transferConfirm` (configTransfer.svelte.ts) : une seule instance, montée dans la page.
  import { Button, Modal } from "#components/base";
  import { transferConfirm } from "#lib/stores/app/transferConfirm.svelte";
  import { Download, TriangleAlert, Upload } from "@lucide/svelte";

  const m = $derived(transferConfirm.model);
</script>

{#if m}
  <Modal
    title={m.title}
    icon={m.mode === "export" ? Upload : Download}
    width={520}
    height={520}
    resizable={{ minWidth: 380, minHeight: 300 }}
    dim
    onclose={() => transferConfirm.answer(false)}
  >
    <div class="top">
      <p class="headline">{m.headline}</p>
      <div class="bulk">
        <Button size="sm" variant="ghost" onclick={() => transferConfirm.setAll(true)}>Tout cocher</Button>
        <Button size="sm" variant="ghost" onclick={() => transferConfirm.setAll(false)}>Tout décocher</Button>
      </div>
    </div>

    <ul class="rows" aria-label="Sections">
      {#each m.rows as r (r.id)}
        <li>
          <label class="row" class:row--off={!r.included} class:row--na={!r.available}>
            <input
              type="checkbox"
              checked={r.included}
              disabled={!r.available}
              onchange={() => transferConfirm.toggle(r.id)}
            />
            <span class="body">
              <span class="label">{r.label}</span>
              <span class="summary">{r.summary}</span>
              {#if r.hint}<span class="hint">{r.hint}</span>{/if}
            </span>
          </label>
        </li>
      {/each}
    </ul>

    {#each m.warnings as w}
      <p class="warn"><TriangleAlert class="w-3 h-3 shrink-0" /> {w}</p>
    {/each}
    <ul class="notes">
      {#each m.notes as n}<li>{n}</li>{/each}
    </ul>

    {#snippet footer()}
      <span></span>
      <div class="actions-right">
        <Button size="sm" onclick={() => transferConfirm.answer(false)}>{m.cancelLabel}</Button>
        <Button size="sm" variant="primary" disabled={m.includedCount === 0} onclick={() => transferConfirm.answer(true)}>{m.confirmLabel}</Button>
      </div>
    {/snippet}
  </Modal>
{/if}

<style>
  .top { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
  .headline { margin: 0; font-size: var(--fs-sm); color: var(--color-text); font-weight: 600; }
  .bulk { display: flex; gap: 2px; flex-shrink: 0; }
  .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .row {
    display: flex; align-items: flex-start; gap: 8px; padding: 5px 8px; cursor: pointer;
    border-radius: var(--radius-sm); background: var(--color-surface); border: 1px solid var(--color-border);
  }
  .row--off { opacity: 0.55; background: transparent; }
  .row--na { cursor: default; }
  .row input { margin-top: 3px; accent-color: var(--color-accent); flex-shrink: 0; }
  .body { display: flex; flex-direction: column; min-width: 0; }
  .label { font-size: var(--fs-sm); color: var(--color-text); }
  .summary { font-size: var(--fs-xs); color: var(--color-subtext); }
  .hint { font-size: var(--fs-2xs); color: var(--color-subtext); opacity: 0.8; }
  .warn {
    display: flex; gap: 6px; align-items: flex-start; margin: 10px 0 0; padding: 6px 8px;
    border-radius: var(--radius-sm); font-size: var(--fs-xs); color: var(--color-warning);
    background: color-mix(in srgb, var(--color-warning) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-warning) 30%, transparent);
  }
  .notes { margin: 10px 0 0; padding-left: 16px; font-size: var(--fs-xs); color: var(--color-subtext); display: flex; flex-direction: column; gap: 2px; }
  .actions-right { display: flex; align-items: center; gap: 6px; }
</style>
