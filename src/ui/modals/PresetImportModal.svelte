<script lang="ts">
  // Confirmation d'un import de preset seul : le préréglage du fichier, le conflit de nom éventuel, le résultat de chaque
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
    size="md"
    height={m.diff ? 480 : 340}
    resizable={{ minWidth: 380, minHeight: 260 }}
    dim
    onclose={() => presetImportConfirm.answer(false)}
  >
    <div class="preset">
      <p class="name">{m.name}</p>
      <p class="summary">{m.summary}</p>
      {#if m.sourceLine}<p class="src">{m.sourceLine}</p>{/if}
    </div>

    {#if m.noConflictText}
      <p class="ok" role="status">{m.noConflictText}</p>
    {:else}
      <p class="warn"><TriangleAlert class="ico-sm shrink-0" /> {m.conflictText}</p>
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
              <span class="row-label">{c.label}</span>
              <span class="result" title={c.result}>{c.result}</span>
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
        <Button variant="secondary" onclick={() => presetImportConfirm.answer(false)}>{m.cancelLabel}</Button>
        <Button variant="primary" onclick={() => presetImportConfirm.answer(true)}>{m.confirmLabel}</Button>
      </div>
    {/snippet}
  </Modal>
{/if}

<style>
  .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
  /* En-tête : le préréglage du fichier, filet dessous (bord à bord). */
  .preset { margin: 0 calc(-1 * var(--sp-5)); padding: 0 var(--sp-5) var(--sp-4); border-bottom: 1px solid var(--color-border); }
  .name { margin: 0; font-size: var(--fs-sm); font-weight: 600; color: var(--color-text); overflow-wrap: anywhere; }
  .summary { margin: var(--sp-1) 0 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  .src { margin: var(--sp-1) 0 0; font-size: var(--fs-xs); color: var(--color-subtext2); }
  .ok { margin: var(--sp-4) 0 0; font-size: var(--fs-xs); color: var(--color-subtext); }
  /* Alerte : texte de couleur d'alerte, sans cadre ni fond teinté. */
  .warn { display: flex; gap: var(--sp-3); align-items: flex-start; margin: var(--sp-4) 0 var(--sp-3); font-size: var(--fs-xs); line-height: 1.4; color: var(--color-warning); }
  /* Choix : une ligne chacun (radio, libellé, conséquence à droite) ; la ligne retenue prend la couche de sélection. */
  .choices { list-style: none; padding: 0; margin: 0 calc(-1 * var(--sp-5)); display: flex; flex-direction: column; }
  .row { display: flex; align-items: center; gap: var(--sp-4); min-height: var(--ctl-h-md); padding: var(--sp-1) var(--sp-5); }
  .row:hover:not(.row--na) { background: var(--row-hover); }
  .row--on, .row--on:hover { background: var(--row-selected); }
  .row input { flex-shrink: 0; }
  .row-label { flex: none; font-size: var(--fs-sm); color: var(--color-text); }
  .result { flex: 1; min-width: 0; text-align: right; font-size: var(--fs-xs); color: var(--color-subtext); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .row--na .row-label, .row--na .result { color: var(--color-subtext2); }
  .diff-head { margin: var(--sp-5) 0 var(--sp-2); font-size: var(--fs-xs); color: var(--color-subtext); }
  .table-wrap { max-height: 170px; overflow: auto; margin: 0 calc(-1 * var(--sp-5)); border-block: 1px solid var(--color-border); }
  .diff { width: 100%; border-collapse: collapse; font-size: var(--fs-xs); }
  .diff th, .diff td { padding: var(--sp-2) var(--sp-4); text-align: left; border-top: 1px solid var(--row-line); overflow-wrap: anywhere; vertical-align: top; }
  .diff thead th { position: sticky; top: 0; border-top: none; background: var(--head-bg); color: var(--color-subtext); font-weight: 400; }
  .diff th:first-child, .diff td:first-child { padding-left: var(--sp-5); }
  .diff th:last-child, .diff td:last-child { padding-right: var(--sp-5); }
  .diff tbody tr:first-child th, .diff tbody tr:first-child td { border-top: none; }
  .diff tbody th { width: 28%; font-weight: 400; color: var(--color-subtext); }
  .diff td { color: var(--color-text); }
  .actions-right { display: flex; align-items: center; gap: var(--sp-3); }
</style>
