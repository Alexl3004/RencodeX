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
    size="md"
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
      <p class="warn"><TriangleAlert class="ico-sm shrink-0" /> {w}</p>
    {/each}
    <ul class="notes">
      {#each m.notes as n}<li>{n}</li>{/each}
    </ul>

    {#snippet footer()}
      <span></span>
      <div class="actions-right">
        <Button variant="secondary" onclick={() => transferConfirm.answer(false)}>{m.cancelLabel}</Button>
        <Button variant="primary" disabled={m.includedCount === 0} onclick={() => transferConfirm.answer(true)}>{m.confirmLabel}</Button>
      </div>
    {/snippet}
  </Modal>
{/if}

<style>
  .top { display: flex; align-items: center; justify-content: space-between; gap: var(--sp-4); margin-bottom: var(--sp-4); }
  .headline { margin: 0; font-size: var(--fs-sm); color: var(--color-text); font-weight: 600; }
  .bulk { display: flex; gap: var(--sp-1); flex-shrink: 0; }
  /* Éléments à transférer : liste groupée (couche 2), filets entre les lignes. */
  .rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; border: 1px solid var(--color-border); border-radius: var(--r-card); background: var(--color-layer-2); overflow: hidden; }
  .row { display: flex; align-items: flex-start; gap: var(--sp-4); padding: var(--sp-3) var(--sp-5); }
  .rows li + li { border-top: 1px solid var(--row-line); }
  .row--off .label, .row--off .summary, .row--off .hint { color: var(--color-subtext2); }
  .row input { margin-top: 3px; accent-color: var(--color-accent); flex-shrink: 0; }
  .body { display: flex; flex-direction: column; min-width: 0; }
  .label { font-size: var(--fs-sm); color: var(--color-text); }
  .summary { font-size: var(--fs-xs); color: var(--color-subtext); }
  .hint { font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Alerte : texte de couleur d'alerte, sans cadre ni fond teinté. */
  .warn { display: flex; gap: var(--sp-3); align-items: flex-start; margin: var(--sp-5) 0 0; font-size: var(--fs-xs); line-height: 1.4; color: var(--color-warning); }
  .notes { margin: var(--sp-5) 0 0; padding-left: var(--sp-6); font-size: var(--fs-xs); color: var(--color-subtext); display: flex; flex-direction: column; gap: var(--sp-1); }
  .actions-right { display: flex; align-items: center; gap: var(--sp-3); }
</style>
