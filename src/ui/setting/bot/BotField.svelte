<!-- BotField.svelte — un champ d'une étape : libellé au-dessus, saisie et « Tester » dessous, et UNE ligne dessous : résultat du test, sinon mise en garde, sinon aide. Rien ne se décale quand elle change. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { Button } from "#components/base";
  import TestResult from "./TestResult.svelte";
  import type { BotDiagnostic } from "./botDiagnosticStore.svelte";

  let { id, label, hint, testKey, diag, canTest, ontest, aside, warn = null, children }: {
    id: string; label: string; hint: string;
    testKey: string; diag: BotDiagnostic; canTest: boolean; ontest: () => void;
    /** Précision à côté du libellé (nom du salon). */
    aside?: string | null;
    /** Mise en garde sur la valeur saisie : remplace l'aide. */
    warn?: string | null;
    children: Snippet;
  } = $props();
</script>

<div class="bf">
  <label class="bf-label" for={id}>{label}{#if aside}<span class="bf-aside">{aside}</span>{/if}</label>
  <div class="bf-main">
    <div class="bf-line">
      {@render children()}
      <Button variant="secondary" onclick={ontest} busy={diag.busyKey === testKey} disabled={!canTest || (diag.busy && diag.busyKey !== testKey)}
        aria-label="Tester : {label}">Tester</Button>
    </div>
    <TestResult {diag} key={testKey}>{#if warn}<span class="bf-warn">{warn}</span>{:else}{hint}{/if}</TestResult>
  </div>
</div>

<style>
  .bf { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-3); padding: var(--sp-5) 0; border-top: 1px solid var(--color-border); }
  .bf-label { font-size: var(--fs-body-lg); line-height: 1.42; color: var(--color-text); }
  .bf-aside { margin-left: var(--sp-4); font-size: var(--fs-xs); color: var(--color-subtext); }
  .bf-warn { color: var(--color-warning); }
  .bf-main { min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--sp-2); }
  .bf-line { display: flex; align-items: center; gap: var(--sp-4); }
  .bf-line :global(.ctl-input) { flex: 1 1 0; min-width: 0; }
</style>
