<script lang="ts">
  // Confirmation d'un import de preset seul : le preset du fichier, le conflit de nom éventuel, le résultat de chaque
  // choix et, pour « Remplacer », les réglages qui changent. Rien n'est écrit avant le clic sur le bouton principal.
  // Pilotée par `presetImportConfirm` (presetTransfer.svelte.ts) : une seule instance, montée dans la page.
  import { Button, Modal } from "#components/base";
  import { presetImportConfirm } from "#lib/stores/app/presetImportConfirm.svelte";
  import { Download, TriangleAlert } from "@lucide/svelte";

  const m = $derived(presetImportConfirm.model);
</script>

{#if m}
  <Modal
    title={m.title}
    icon={Download}
    width={500}
    height={m.diff ? 480 : 340}
    resizable={{ minWidth: 380, minHeight: 260 }}
    dim
    onclose={() => presetImportConfirm.answer(false)}
  >
    <p class="name">{m.name}</p>
    <p class="summary">{m.summary}</p>
    {#if m.sourceLine}<p class="src">{m.sourceLine}</p>{/if}

    {#if m.noConflictText}
      <p class="ok" role="status">{m.noConflictText}</p>
    {:else}
      <p class="warn"><TriangleAlert class="w-3 h-3 shrink-0" /> {m.conflictText}</p>
      <ul class="choices" role="radiogroup" aria-label="Que faire du conflit de nom">
        {#each m.choices as c (c.id)}
          <li>
            <label class="row" class:row--on={c.checked} class:row--na={c.disabled}>
              <input
                type="radio"
                name="preset-import-strategy"
                checked={c.checked}
                disabled={c.disabled}
                onchange={() => presetImportConfirm.select(c.id)}
              />
              <span class="body">
                <span class="label">{c.label}</span>
                <span class="result">{c.result}</span>
              </span>
            </label>
          </li>
        {/each}
      </ul>

      {#if m.diff}
        <p class="diff-head" role="status">
          {m.diff.rows.length === 0
            ? "Aucun réglage ne change : seul le nom ou l'icône peut différer."
            : `${m.diff.rows.length} réglage${m.diff.rows.length > 1 ? "s" : ""} ${m.diff.rows.length > 1 ? "changent" : "change"} dans « ${m.diff.targetLabel} » :`}
        </p>
        {#if m.diff.rows.length > 0}
          <div class="table-wrap">
            <table class="diff">
              <caption class="sr-only">Réglages qui changent si « {m.diff.targetLabel} » est remplacé.</caption>
              <thead>
                <tr><th scope="col">Réglage</th><th scope="col">Actuel</th><th scope="col">Importé</th></tr>
              </thead>
              <tbody>
                {#each m.diff.rows as r (r.id)}
                  <tr><th scope="row">{r.label}</th><td>{r.a}</td><td>{r.b}</td></tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
      {/if}
    {/if}

    {#snippet footer()}
      <span></span>
      <div class="actions-right">
        <Button size="sm" onclick={() => presetImportConfirm.answer(false)}>{m.cancelLabel}</Button>
        <Button size="sm" variant="primary" onclick={() => presetImportConfirm.answer(true)}>{m.confirmLabel}</Button>
      </div>
    {/snippet}
  </Modal>
{/if}

<style>
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  .name { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); overflow-wrap: anywhere; }
  .summary { margin: 2px 0 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .src { margin: 2px 0 0; font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .ok { margin: 12px 0 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .warn {
    display: flex; gap: 6px; align-items: flex-start; margin: 12px 0 8px; padding: 6px 8px;
    border-radius: var(--radius-sm); font-size: var(--fs-xs); color: var(--color-warning);
    background: color-mix(in srgb, var(--color-warning) 10%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-warning) 30%, transparent);
  }
  .choices { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .row {
    display: flex; align-items: flex-start; gap: 8px; padding: 5px 8px;
    border-radius: var(--radius-sm); background: var(--color-surface); border: 1px solid var(--color-border);
  }
  .row--on { border-color: var(--color-accent); }
  .row--na { opacity: 0.5; }
  .row input { margin-top: 3px; accent-color: var(--color-accent); flex-shrink: 0; }
  .body { display: flex; flex-direction: column; min-width: 0; }
  .label { font-size: var(--fs-sm); color: var(--color-text); }
  .result { font-size: var(--fs-xs); color: var(--color-subtext); overflow-wrap: anywhere; }
  .diff-head { margin: 10px 0 4px; font-size: var(--fs-xs); color: var(--color-subtext); }
  .table-wrap { max-height: 170px; overflow: auto; border: 1px solid var(--color-border); border-radius: var(--r-card); }
  .diff { width: 100%; border-collapse: collapse; font-size: var(--fs-xs); }
  .diff th, .diff td { padding: 4px 8px; text-align: left; border-top: 1px solid var(--color-border); overflow-wrap: anywhere; vertical-align: top; }
  .diff thead th { position: sticky; top: 0; border-top: none; background: var(--color-layer-2); color: var(--color-subtext); font-weight: 600; }
  .diff tbody tr:first-child th, .diff tbody tr:first-child td { border-top: none; }
  .diff tbody th { width: 28%; font-weight: 500; color: var(--color-subtext); }
  .diff td { color: var(--color-text); }
  .actions-right { display: flex; align-items: center; gap: 6px; }
</style>
