<script lang="ts">
  // ResetPanel.svelte — remise à zéro d'une ou plusieurs parties de l'application.
  import { RotateCcw, ChevronDown, ChevronRight, CheckCircle, XCircle } from "@lucide/svelte";
  import { encoder } from "$lib/stores/encoder.svelte";
  import { RESET_SECTIONS } from "$lib/stores/prefs/resetModel";
  import { resetSections } from "$lib/stores/prefs/resetApp";

  interface Props {
    /** Appelé après une remise à zéro réussie (ex. recharger l'écran Paramètres). */
    onDone?: () => void;
  }
  let { onDone }: Props = $props();

  const freshSelection = () => Object.fromEntries(RESET_SECTIONS.map((s) => [s.id, s.defaultChecked]));

  let open = $state(false);
  let selected = $state<Record<string, boolean>>(freshSelection());
  let confirm = $state(false);
  let busy = $state(false);
  let status = $state<{ ok: boolean; msg: string } | null>(null);
  let confirmTimer: ReturnType<typeof setTimeout> | undefined;

  const count = $derived(RESET_SECTIONS.filter((s) => selected[s.id]).length);
  const locked = $derived(encoder.encoding || encoder.extractingSubs || busy);

  function setAll(on: boolean) {
    for (const s of RESET_SECTIONS) selected[s.id] = on;
    confirm = false;
  }

  async function run() {
    if (count === 0 || locked) return;
    // Deux clics : le premier arme la confirmation (3 s), le second exécute.
    if (!confirm) {
      confirm = true;
      clearTimeout(confirmTimer);
      confirmTimer = setTimeout(() => (confirm = false), 3000);
      return;
    }
    clearTimeout(confirmTimer);
    confirm = false;
    busy = true;
    status = null;
    const ids = RESET_SECTIONS.filter((s) => selected[s.id]).map((s) => s.id);
    try {
      await resetSections(ids);
      encoder.log(`Remise à zéro : ${ids.join(", ")}`, "success");
      status = { ok: true, msg: `${count} partie${count > 1 ? "s" : ""} remise${count > 1 ? "s" : ""} à zéro.` };
      selected = freshSelection();
      onDone?.();
      setTimeout(() => window.dispatchEvent(new Event("resize")), 10);
    } catch (e) {
      status = { ok: false, msg: `Erreur : ${e}` };
      encoder.log(`Erreur remise à zéro : ${e}`, "error");
    } finally {
      busy = false;
    }
  }
</script>

<div class="reset-parts">
  <button
    type="button"
    class="btn btn-secondary reset-toggle"
    aria-expanded={open}
    aria-controls="reset-parts-body"
    onclick={() => (open = !open)}
  >
    {#if open}<ChevronDown class="w-3.5 h-3.5 shrink-0" />{:else}<ChevronRight class="w-3.5 h-3.5 shrink-0" />{/if}
    Réinitialiser une partie…
  </button>

  {#if open}
    <div id="reset-parts-body" class="reset-body">
      <p class="reset-intro">
        Cochez ce qui doit revenir aux valeurs d'origine. Le reste de la configuration n'est pas touché.
      </p>

      <div class="reset-bulk">
        <button type="button" class="link" onclick={() => setAll(true)}>Tout cocher</button>
        <button type="button" class="link" onclick={() => setAll(false)}>Tout décocher</button>
      </div>

      <ul class="reset-list">
        {#each RESET_SECTIONS as s (s.id)}
          <li class="reset-item">
            <label class="reset-check">
              <input type="checkbox" bind:checked={selected[s.id]} disabled={locked} onchange={() => (confirm = false)} />
              <span class="reset-name">{s.label}</span>
              <span class="reset-desc">{s.desc}</span>
            </label>
            {#if s.hint && selected[s.id]}
              <span class="reset-hint">{s.hint}</span>
            {/if}
          </li>
        {/each}
      </ul>

      <div class="reset-actions">
        <button
          type="button"
          class="btn justify-center gap-1.5 reset-run"
          class:btn-danger={confirm}
          onclick={run}
          disabled={count === 0 || locked}
        >
          <RotateCcw class="w-3.5 h-3.5 shrink-0" />
          {#if busy}
            Réinitialisation…
          {:else if confirm}
            Confirmer : remettre à zéro ({count}) ?
          {:else}
            Réinitialiser la sélection ({count})
          {/if}
        </button>

        {#if locked && !busy}
          <span class="reset-note">Indisponible pendant un encodage ou une extraction.</span>
        {/if}
        {#if status}
          <span class="reset-status" class:reset-status--ok={status.ok} class:reset-status--err={!status.ok} role="status">
            {#if status.ok}<CheckCircle class="w-3 h-3" />{:else}<XCircle class="w-3 h-3" />{/if}
            {status.msg}
          </span>
        {/if}
      </div>
    </div>
  {/if}
</div>

<style>
  .reset-parts { display: flex; flex-direction: column; gap: 8px; }
  .reset-toggle {
    width: 100%;
    justify-content: center;
    gap: 6px;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    font-weight: 500;
  }
  .reset-run { font-family: var(--font-ui), sans-serif; font-size: var(--fs-xs); font-weight: 500; }
  .reset-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 14px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-sm);
    background: var(--color-field, var(--color-surface));
  }
  .reset-intro {
    margin: 0;
    font-size: var(--fs-xs);
    color: var(--color-subtext);
    line-height: 1.4;
  }
  .reset-bulk { display: flex; gap: 12px; }
  .link {
    background: none; border: 0; padding: 0; cursor: pointer;
    color: var(--color-accent);
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-xs);
    text-decoration: underline;
  }
  .link:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; border-radius: 2px; }

  .reset-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
  .reset-item { display: flex; flex-direction: column; gap: 2px; padding: 5px 6px; border-radius: var(--radius-sm); }
  .reset-item:hover { background: color-mix(in srgb, var(--color-accent) 6%, transparent); }
  .reset-check {
    display: grid;
    grid-template-columns: auto minmax(150px, 230px) 1fr;
    align-items: start;
    gap: 10px;
    font-family: var(--font-ui), sans-serif;
    font-size: var(--fs-xs);
    color: var(--color-text);
    cursor: pointer;
  }
  .reset-check input { accent-color: var(--color-accent); margin-top: 2px; }
  .reset-name { font-weight: 500; }
  .reset-desc { color: var(--color-subtext); line-height: 1.4; }
  .reset-hint {
    margin-left: 26px;
    font-family: var(--font-mono), monospace;
    font-size: var(--fs-2xs);
    color: var(--color-warning);
    line-height: 1.4;
  }

  .reset-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; }
  .reset-note { font-size: var(--fs-2xs); color: var(--color-subtext2); }
  .reset-status {
    display: inline-flex; align-items: center; gap: 5px;
    font-family: var(--font-mono), monospace; font-size: var(--fs-xs);
  }
  .reset-status--ok { color: var(--color-success); }
  .reset-status--err { color: var(--color-danger); }

  @media (max-width: 640px) {
    .reset-check { grid-template-columns: auto 1fr; }
    .reset-desc { grid-column: 2; }
  }
</style>
