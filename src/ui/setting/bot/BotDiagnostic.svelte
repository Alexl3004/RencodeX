<!--
  BotDiagnostic — tests Discord, une ligne par test : nom, résultat (icône + message du dernier test), « Tester ».
  « Tout tester » est dans l'en-tête de la liste. Les messages complets restent aussi dans le Journal.
-->
<script lang="ts">
  import { CircleCheck, CircleX, FlaskConical } from "@lucide/svelte";
  import BotCollapsible from "./BotCollapsible.svelte";
  import { Button, Field } from "#components/base";
  import type { BotDiagnostic } from "./botDiagnosticStore.svelte";

  let { diag }: { diag: BotDiagnostic } = $props();

  let open = $state(false);

  const tests = [
    { key: "token", label: "Token",           run: () => diag.token() },
    { key: "cmd",   label: "Salon commandes", run: () => diag.cmdChannel() },
    { key: "log",   label: "Salon logs",      run: () => diag.logChannel() },
    { key: "panel", label: "Panneau",         run: () => diag.panel() },
  ];
</script>

{#snippet result(key: string)}
  {#if diag.busyKey === key}
    <span class="res res--pending">Test en cours…</span>
  {:else if key in diag.results}
    {@const ok = diag.results[key]}
    {@const msg = diag.messages[key] || (ok ? "Réussi" : "Échec")}
    <span class="res" class:res--ko={!ok} title={msg}>
      {#if ok}<CircleCheck class="ico-sm res-ico res-ico--ok" aria-label="Réussi" />{:else}<CircleX class="ico-sm res-ico res-ico--ko" aria-label="Échec" />{/if}
      <span class="res-msg">{msg}</span>
    </span>
  {:else}
    <span class="res res--none">Pas encore testé</span>
  {/if}
{/snippet}

<BotCollapsible icon={FlaskConical} label="Diagnostic" bind:open>
  <div class="diag">
    <div class="diag-head">
      <span class="diag-note">Teste les valeurs saisies, même non sauvegardées. Les salons et le panneau reçoivent un vrai message.</span>
      <Button size="sm" onclick={() => diag.all()} disabled={diag.busy && !diag.testingAll} busy={diag.testingAll}
        title="Token, salons, panneau puis accès ; détails dans le Journal">
        Tout tester
      </Button>
    </div>

    <ul class="diag-rows" aria-label="Tests Discord">
      {#each tests as t (t.key)}
        <li class="diag-row">
          <span class="diag-name">{t.label}</span>
          {@render result(t.key)}
          <Button variant="ghost" size="sm" class="diag-run" onclick={t.run}
            disabled={diag.busy && diag.busyKey !== t.key} aria-label={`Tester : ${t.label}`}>
            Tester
          </Button>
        </li>
      {/each}
      <li class="diag-row diag-row--access">
        <span class="diag-name">Accès</span>
        <span class="diag-access">
          <Field
            size="sm"
            mono
            bind:value={diag.accessInput}
            placeholder="ID utilisateur (config sauvegardée)"
            class="min-w-0 flex-1"
            autocomplete="off"
            inputmode="numeric"
            maxlength={20}
            aria-label="ID utilisateur à tester"
            onkeydown={(e) => { if (e.key === "Enter") { e.preventDefault(); diag.access(); } }}
          />
          {#if "access" in diag.results || diag.busyKey === "access"}{@render result("access")}{/if}
        </span>
        <Button variant="ghost" size="sm" class="diag-run" onclick={() => diag.access()}
          disabled={diag.busyKey !== "access" && (diag.busy || !diag.accessInput.trim())} aria-label="Tester l'accès">
          Tester
        </Button>
      </li>
    </ul>
  </div>
</BotCollapsible>

<style>
  .diag { display: flex; flex-direction: column; }
  .diag-head { display: flex; align-items: center; gap: var(--sp-5); padding-bottom: var(--sp-4); }
  .diag-note { flex: 1; min-width: 0; font-size: var(--fs-xs); line-height: 1.5; color: var(--color-subtext); }
  /* Une ligne par test : nom (colonne fixe), résultat, « Tester » à droite ; filets fins. */
  .diag-rows { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--row-line); }
  .diag-row { display: flex; align-items: center; gap: var(--sp-5); min-height: var(--ctl-h-lg); border-bottom: 1px solid var(--row-line); }
  .diag-name { flex: none; width: calc(var(--ctl-h-md) * 4); font-size: var(--fs-sm); color: var(--color-text); }
  .diag-access { flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--sp-4); }
  .diag-access .res { flex: 0 1 auto; max-width: 45%; }
  .res { flex: 1; min-width: 0; display: inline-flex; align-items: center; gap: var(--sp-3); font-size: var(--fs-xs); color: var(--color-subtext); }
  .res-msg { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .res--ko .res-msg { color: var(--color-danger); }
  .res--none, .res--pending { color: var(--color-subtext2); }
  .res :global(.res-ico) { flex: none; }
  .res :global(.res-ico--ok) { color: var(--color-success); }
  .res :global(.res-ico--ko) { color: var(--color-danger); }
  .diag-row :global(.btn.diag-run) { flex: none; margin-left: auto; font-weight: 400; color: var(--color-subtext); }
  .diag-row :global(.btn.diag-run:hover:not(:disabled)) { color: var(--color-text); }
</style>
